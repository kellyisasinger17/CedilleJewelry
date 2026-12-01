import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

test("recovery uses the production callback and requires enrolled TOTP and matching passwords", {
  skip: !process.env.HAPPY_DOM_MODULE && "Set HAPPY_DOM_MODULE to run the DOM fixture",
}, async () => {
  const { Window } = await import(process.env.HAPPY_DOM_MODULE);
  const origin = "https://cedilleandco.com";
  const path = "/admin/reset-password";
  const html = await readFile(new URL("../admin-shell.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../js/admin.js", import.meta.url), "utf8");
  const calls = [];
  let verified = false;
  const auth = {
    getSession: async () => ({ data: { session: { access_token: "fixture" } } }),
    resetPasswordForEmail: async (email, options) => { calls.push(["email", email, options.redirectTo]); return {}; },
    exchangeCodeForSession: async (code) => { calls.push(["exchange", code]); return { data: { redirectType: "recovery" } }; },
    verifyOtp: async ({ token_hash, type }) => {
      calls.push(["verify-email", token_hash, type]);
      return token_hash === "valid-fixture-token" ? { data: { session: {} } } : { error: {} };
    },
    updateUser: async ({ password }) => { calls.push(["updated", password]); return {}; },
    signOut: async () => ({}),
    mfa: {
      listFactors: async () => ({ data: { totp: [{ id: "enrolled-factor" }] } }),
      challengeAndVerify: async ({ factorId }) => { calls.push(["totp", factorId]); verified = true; return {}; },
      getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: verified ? "aal2" : "aal1" } }),
    },
  };
  async function page(callback, run) {
    const window = new Window({ url: origin + path + callback });
    try {
      window.document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1];
      const get = (name) => window.document.getElementById("admin-" + name);
      const location = new URL(window.location.href);
      location.replace = (target) => calls.push(["navigate", target]);
      window.supabase = { createClient: (_url, _key, options) => {
        assert.equal(options.auth.storageKey, "cedille-admin-recovery");
        assert.equal(options.auth.flowType, "pkce");
        return { auth };
      } };
      runInNewContext(js, {
        window, document: window.document, location, history: window.history, URL, URLSearchParams,
        localStorage: window.localStorage, sessionStorage: window.sessionStorage, FormData: window.FormData,
        fetch: async (_url, options) => Response.json(options?.headers
          ? { member: true, password_session: false, role: null } : { url: "https://fixture.supabase.co", key: "public" }),
      });
      const settle = () => new Promise(setImmediate);
      const submit = async (name, fields) => {
        const form = get(name);
        for (const [key, value] of Object.entries(fields)) form.elements[key].value = value;
        form.dispatchEvent(new window.Event("submit", { cancelable: true }));
        await settle();
      };
      await settle();
      await run(get, submit);
    } finally { await window.happyDOM.close(); }
  }
  await page("", async (get, submit) => {
    assert.equal(get("reset").hidden, false);
    await submit("reset", { email: "owner@example.com" });
    assert.deepEqual(calls.at(-1), ["email", "owner@example.com", origin + path]);
  });
  await page("#error_code=otp_expired", async (get) => {
    assert.match(get("error").textContent, /expired/);
    assert.equal(get("password").hidden, true);
  });
  await page("?code=fixture", async (get, submit) => {
    assert.equal(get("code").hidden, false);
    assert.equal(get("enrollment").hidden, true);
    assert.equal(get("password").hidden, true);
    await submit("password", { password: "fixture password", confirmation: "fixture password" });
    assert.equal(calls.some(([action]) => action === "updated"), false);
    await submit("code", { code: "123456" });
    assert.deepEqual(calls.at(-1), ["totp", "enrolled-factor"]);
    assert.equal(get("password").hidden, false);
    get("password-visibility").click();
    assert.equal(get("password").elements.confirmation.type, "text");
    get("password-visibility").click();
    assert.equal(get("password").elements.confirmation.type, "password");
    await submit("password", { password: "fixture password", confirmation: "mismatch" });
    assert.match(get("error").textContent, /do not match/);
    await submit("password", { password: "fixture password", confirmation: "fixture password" });
    assert.deepEqual(calls.at(-2), ["updated", "fixture password"]);
    assert.deepEqual(calls.at(-1), ["navigate", "/admin/login?reset=success"]);
  });
  verified = false;
  await page("#type=recovery&token_hash=valid-fixture-token", async (get, submit) => {
    assert.equal(calls.some(([action]) => action === "verify-email"), false);
    assert.equal(get("recovery-link").hidden, false);
    await submit("recovery-link", {});
    assert.deepEqual(calls.at(-1), ["verify-email", "valid-fixture-token", "recovery"]);
    assert.equal(get("code").hidden, false);
    assert.equal(get("password").hidden, true);
  });
  await page("#type=recovery&token_hash=expired-fixture-token", async (get, submit) => {
    await submit("recovery-link", {});
    assert.match(get("error").textContent, /expired, or already used/);
    assert.equal(get("reset").hidden, false);
  });
});
