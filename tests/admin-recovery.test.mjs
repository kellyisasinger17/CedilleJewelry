import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

test("recovery uses the production callback and requires a verified reset link and matching passwords", {
  skip: !process.env.HAPPY_DOM_MODULE && "Set HAPPY_DOM_MODULE to run the DOM fixture",
}, async () => {
  const { Window } = await import(process.env.HAPPY_DOM_MODULE);
  const origin = "https://cedilleandco.com";
  const path = "/admin/reset-password";
  const html = await readFile(new URL("../admin-shell.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../js/admin.js", import.meta.url), "utf8");
  const calls = [];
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
    await submit("password", { password: "fixture password", confirmation: "fixture password" });
    assert.equal(calls.some(([action]) => action === "updated"), false);
    await submit("reset", { email: "owner@example.com" });
    assert.deepEqual(calls.at(-1), ["email", "owner@example.com", origin + path]);
  });
  await page("#error_code=otp_expired", async (get) => {
    assert.match(get("error").textContent, /expired/);
    assert.equal(get("password").hidden, true);
  });
  await page("?code=fixture", async (get, submit) => {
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
  await page("#type=recovery&token_hash=valid-fixture-token", async (get, submit) => {
    assert.equal(calls.some(([action]) => action === "verify-email"), false);
    assert.equal(get("recovery-link").hidden, false);
    await submit("recovery-link", {});
    assert.deepEqual(calls.at(-1), ["verify-email", "valid-fixture-token", "recovery"]);
    assert.equal(get("password").hidden, false);
  });
  await page("#type=recovery&token_hash=expired-fixture-token", async (get, submit) => {
    await submit("recovery-link", {});
    assert.match(get("error").textContent, /expired, or already used/);
    assert.equal(get("reset").hidden, false);
  });
});

test("password-only login restores an Owner session and supports logout", {
  skip: !process.env.HAPPY_DOM_MODULE && "Set HAPPY_DOM_MODULE to run the DOM fixture",
}, async () => {
  const { Window } = await import(process.env.HAPPY_DOM_MODULE);
  const html = await readFile(new URL("../admin-shell.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../js/admin.js", import.meta.url), "utf8");
  let authenticated = false;
  let authorized = true;
  const auth = {
    getSession: async () => ({ data: { session: authenticated ? { access_token: "fixture" } : null } }),
    signInWithPassword: async () => { authenticated = true; return {}; },
    signOut: async () => { authenticated = false; return {}; },
    onAuthStateChange: () => {},
  };
  async function open(path, verify) {
    const window = new Window({ url: "https://cedilleandco.com" + path });
    try {
      const document = window.document;
      document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1];
      const navigations = [];
      const location = new URL(window.location.href);
      location.replace = (target) => navigations.push(target);
      window.supabase = { createClient: () => ({ auth }) };
      window.startProductAdmin = async (_client, role) => assert.equal(role, "owner");
      runInNewContext(js, {
        window, document, location, URL, URLSearchParams, FormData: window.FormData,
        localStorage: window.localStorage, sessionStorage: window.sessionStorage,
        fetch: async (_url, options) => options?.headers
          ? authorized ? Response.json({ member: true, password_session: true, role: "owner" }) : Response.json({}, { status: 403 })
          : Response.json({ url: "https://fixture.supabase.co", key: "public" }),
      });
      const settle = () => new Promise(setImmediate);
      await settle();
      await verify(document, navigations, settle, window);
    } finally { await window.happyDOM.close(); }
  }
  await open("/admin", async (doc, paths) => {
    assert.deepEqual(paths, ["/admin/login"]);
    assert.equal(doc.getElementById("admin-overview").hidden, true);
  });
  const signIn = async (doc, _paths, settle, window) => {
    const form = doc.getElementById("admin-login");
    form.elements.email.value = "owner@example.com";
    form.elements.password.value = "fixture password";
    form.dispatchEvent(new window.Event("submit", { cancelable: true }));
    await settle();
  };
  authorized = false;
  await open("/admin/login", async (doc, paths, settle, window) => {
    await signIn(doc, paths, settle, window);
    assert.deepEqual(paths, []);
    assert.match(doc.getElementById("admin-error").textContent, /does not have active administrator access/);
  });
  authorized = true;
  await open("/admin/login", async (doc, paths, settle, window) => {
    await signIn(doc, paths, settle, window);
    assert.deepEqual(paths, ["/admin"]);
  });
  await open("/admin", async (doc, paths, settle) => {
    assert.match(doc.getElementById("admin-role").textContent, /Owner/);
    assert.equal(doc.getElementById("admin-overview").hidden, false);
    doc.getElementById("admin-logout").click();
    await settle();
    assert.deepEqual(paths, ["/admin/login"]);
    assert.equal(authenticated, false);
  });
});
