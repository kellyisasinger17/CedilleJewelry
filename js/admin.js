(() => {
  "use strict";
  const get = (name) => document.getElementById("admin-" + name);
  const show = (name, visible = true) => { get(name).hidden = !visible; };
  const status = (message = "") => { get("status").textContent = message; };
  const error = (message = "") => { get("error").textContent = message; };
  const endpoint = "/.netlify/functions/admin-access";
  const recoveryUrl = "https://cedilleandco.com/admin/reset-password";
  const route = location.pathname.replace(/\/$/, "");
  const recovery = route === "/admin/reset-password";
  let client;
  let factorId;
  let recovering = false;
  let recoveryHash;
  const invalidRecovery = "This reset link is invalid, expired, or already used. Request a new link from this page.";

  function screen(title, ...visible) {
    get("title").textContent = title;
    for (const name of ["login", "mfa", "reset", "recovery-link", "password", "overview", "sidebar"]) {
      show(name, visible.includes(name));
    }
    status();
  }

  async function access() {
    const { data: { session } } = await client.auth.getSession();
    if (!session) return null;
    const response = await fetch(endpoint, { headers: { authorization: "Bearer " + session.access_token } });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) {
      const { code } = await response.json().catch(() => ({}));
      if (code === "admin_schema_unavailable") throw new Error("The administrator database setup is incomplete.");
      throw new Error("The administration service is temporarily unavailable.");
    }
    return response.json();
  }

  async function factors() {
    const { data, error: failure } = await client.auth.mfa.listFactors();
    if (failure) throw new Error("Authenticator settings could not be loaded.");
    return data;
  }

  async function enter(knownAccess) {
    const auth = knownAccess ?? await access();
    if (!auth?.password_session) {
      await client.auth.signOut({ scope: "local" });
      if (route !== "/admin/login") location.replace("/admin/login");
      else screen("Administrator sign-in", "login");
      return;
    }
    show("logout");
    if (auth.role) {
      if (route !== "/admin") { location.replace("/admin"); return; }
      get("role").textContent = auth.role === "owner" ? "Signed in as Owner." : "Signed in as Administrator.";
      screen("Products", "overview", "sidebar");
      await window.startProductAdmin(client, auth.role);
      return;
    }
    factorId = (await factors()).totp[0]?.id;
    const step = factorId ? "/admin/mfa/verify" : "/admin/mfa/setup";
    if (route !== step) { location.replace(step); return; }
    screen(factorId ? "Verify your authenticator" : "Set up your authenticator", "mfa");
    show("enrollment", !factorId);
    show("code", !!factorId);
  }

  async function beginRecovery() {
    const url = new URL(location.href);
    const fragment = new URLSearchParams(url.hash.slice(1));
    if (url.searchParams.has("error") || url.searchParams.has("error_code") ||
        fragment.has("error") || fragment.has("error_code") || fragment.has("access_token")) {
      history.replaceState(null, "", route);
      throw new Error(invalidRecovery);
    }
    if (fragment.has("token_hash")) {
      history.replaceState(null, "", route);
      const hash = fragment.get("token_hash");
      if (fragment.get("type") !== "recovery" || !hash || !/^[\w-]{16,256}$/.test(hash)) {
        throw new Error(invalidRecovery);
      }
      recoveryHash = hash;
      screen("Reset your password", "recovery-link");
      return;
    }
    const code = url.searchParams.get("code");
    if (!code) { screen("Reset your password", "reset"); return; }
    history.replaceState(null, "", route);
    const { data, error: failure } = await client.auth.exchangeCodeForSession(code);
    if (failure || data.redirectType !== "recovery") throw new Error(invalidRecovery);
    await challengeRecovery();
  }

  async function challengeRecovery() {
    const auth = await access();
    if (!auth?.member) throw new Error("This account does not have administrator access.");
    factorId = (await factors()).totp[0]?.id;
    if (!factorId) throw new Error("Contact the Owner for account recovery.");
    recovering = true;
    show("logout");
    screen("Verify your authenticator to reset your password", "mfa");
    show("code");
  }

  function action(element, eventName, run) {
    element.addEventListener(eventName, async (event) => {
      event.preventDefault();
      if (!client) return;
      const button = event.submitter || element;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      error();
      try { await run(); }
      catch (failure) { error(failure.message); }
      finally {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    });
  }

  action(get("login"), "submit", async () => {
    const { email, password } = Object.fromEntries(new FormData(get("login")));
    get("login").reset();
    const { error: failure } = await client.auth.signInWithPassword({ email, password });
    if (failure?.code === "email_not_confirmed") throw new Error("Confirm your email address before signing in.");
    if (failure?.code === "over_request_rate_limit" || failure?.status === 429) throw new Error("Too many sign-in attempts. Wait a moment and try again.");
    if (failure?.code === "invalid_credentials") throw new Error("Sign-in failed. Check your email and password, then try again.");
    if (failure) throw new Error("Supabase sign-in is temporarily unavailable. Try again shortly.");
    let auth;
    try {
      auth = await access();
      if (!auth?.password_session) throw new Error("Sign-in succeeded, but this account does not have active administrator access.");
    } catch (failure) {
      await client.auth.signOut({ scope: "local" });
      throw failure;
    }
    await enter(auth);
  });

  action(get("generate"), "click", async () => {
    const auth = await access();
    const enrolled = await factors();
    if (!auth?.password_session || enrolled.totp.length) { await enter(); return; }
    for (const pending of enrolled.all.filter((factor) => factor.factor_type === "totp" && factor.status === "unverified")) {
      const { error: failure } = await client.auth.mfa.unenroll({ factorId: pending.id });
      if (failure) throw new Error("Previous enrollment could not be cleared.");
    }
    const { data, error: failure } = await client.auth.mfa.enroll({
      factorType: "totp", friendlyName: "Cédille & Co. Administration",
    });
    const prefix = "data:image/svg+xml;utf-8,";
    if (failure || !data?.totp?.qr_code.startsWith(prefix)) throw new Error("Authenticator enrollment failed.");
    factorId = data.id;
    get("qr").src = "data:image/svg+xml," + encodeURIComponent(data.totp.qr_code.slice(prefix.length));
    get("setup-key").textContent = data.totp.secret;
    show("generate", false);
    show("qr");
    show("manual");
    show("code");
    get("code").elements.code.focus();
  });

  action(get("code"), "submit", async () => {
    const { code } = Object.fromEntries(new FormData(get("code")));
    get("code").reset();
    const { error: failure } = await client.auth.mfa.challengeAndVerify({ factorId, code });
    if (failure) throw new Error("The code could not be verified. Try the next six-digit code.");
    get("qr").removeAttribute("src");
    get("setup-key").textContent = "";
    if (recovering) {
      const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel();
      if (!(await access())?.member || assurance.data?.currentLevel !== "aal2") {
        throw new Error("An authorized MFA session is required.");
      }
      screen("Choose a new password", "password");
      return;
    }
    if (!(await access())?.role) throw new Error("The verified session could not be authorized.");
    await enter();
  });

  action(get("reset"), "submit", async () => {
    const email = get("reset").elements.email.value;
    if (location.origin !== new URL(recoveryUrl).origin) {
      location.replace(recoveryUrl);
      return;
    }
    const { error: failure } = await client.auth.resetPasswordForEmail(email, { redirectTo: recoveryUrl });
    if (failure) throw new Error("A reset link could not be requested. Try again later.");
    get("reset").reset();
    status("If the account is eligible, you’ll receive a reset link by email.");
  });

  action(get("recovery-link"), "submit", async () => {
    if (!recoveryHash) return;
    const token_hash = recoveryHash;
    recoveryHash = undefined;
    try {
      const { data, error: failure } = await client.auth.verifyOtp({ token_hash, type: "recovery" });
      if (failure || !data?.session) throw new Error(invalidRecovery);
      await challengeRecovery();
    } catch (failure) {
      await client.auth.signOut({ scope: "local" });
      screen("Reset your password", "reset");
      throw failure;
    }
  });

  get("password-visibility").addEventListener("click", () => {
    const button = get("password-visibility");
    const visible = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(visible));
    for (const name of ["password", "confirmation"]) {
      get("password").elements[name].type = visible ? "text" : "password";
    }
  });

  action(get("password"), "submit", async () => {
    const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!recovering || assurance.data?.currentLevel !== "aal2" || !(await access())?.member) {
      throw new Error("Request a new reset link and verify your authenticator to continue.");
    }
    const { password, confirmation } = Object.fromEntries(new FormData(get("password")));
    if (password !== confirmation) throw new Error("The passwords do not match.");
    get("password").reset();
    const { error: failure } = await client.auth.updateUser({ password });
    if (failure) throw new Error("The password could not be updated. Check the password requirements.");
    await client.auth.signOut({ scope: "global" });
    sessionStorage.removeItem("cedille-admin");
    sessionStorage.removeItem("cedille-admin-recovery");
    location.replace("/admin/login?reset=success");
  });

  action(get("logout"), "click", async () => {
    const { error: failure } = await client.auth.signOut({ scope: "local" });
    if (failure) throw new Error("Sign-out could not be completed. Close this tab and try again.");
    location.replace("/admin/login");
  });

  async function initialize() {
    const response = await fetch(endpoint);
    if (!response.ok) throw new Error("Administration is unavailable on this deployment.");
    const { url, key } = await response.json();
    const storageFor = (name) => name.endsWith("-code-verifier") ? localStorage : sessionStorage;
    const storage = {
      getItem: (name) => storageFor(name).getItem(name),
      setItem: (name, value) => storageFor(name).setItem(name, value),
      removeItem: (name) => storageFor(name).removeItem(name),
    };
    client = window.supabase.createClient(url, key, {
      auth: { storage, storageKey: recovery ? "cedille-admin-recovery" : "cedille-admin", flowType: "pkce", detectSessionInUrl: false },
    });
    if (recovery) {
      try { await beginRecovery(); }
      catch (failure) {
        await client.auth.signOut({ scope: "local" });
        screen("Reset your password", "reset");
        throw failure;
      }
    } else {
      await enter();
      if (route === "/admin/login" && new URL(location.href).searchParams.get("reset") === "success") {
        history.replaceState(null, "", route);
        status("Password updated. Sign in with your new password and authenticator.");
      }
      client.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT" && route !== "/admin/login") location.replace("/admin/login");
      });
    }
  }

  initialize().catch((failure) => { status(); error(failure.message); });
})();
