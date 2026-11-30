(() => {
  "use strict";
  const get = (name) => document.getElementById("admin-" + name);
  const show = (name, visible = true) => { get(name).hidden = !visible; };
  const status = (message = "") => { get("status").textContent = message; };
  const error = (message = "") => { get("error").textContent = message; };
  const endpoint = "/.netlify/functions/admin-access";
  const route = location.pathname.replace(/\/$/, "");
  const recovery = route === "/admin/reset-password";
  let client;
  let factorId;
  let recovering = false;

  function screen(title, ...visible) {
    get("title").textContent = title;
    for (const name of ["login", "mfa", "reset", "password", "overview", "sidebar"]) {
      show(name, visible.includes(name));
    }
    status();
  }

  async function access() {
    const { data: { session } } = await client.auth.getSession();
    if (!session) return null;
    const response = await fetch(endpoint, { headers: { authorization: "Bearer " + session.access_token } });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error("The administration service is temporarily unavailable.");
    return response.json();
  }

  async function factors() {
    const { data, error: failure } = await client.auth.mfa.listFactors();
    if (failure) throw new Error("Authenticator settings could not be loaded.");
    return data;
  }

  async function enter() {
    const auth = await access();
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
    const code = new URL(location.href).searchParams.get("code");
    if (!code) { screen("Reset your password", "reset"); return; }
    history.replaceState(null, "", route);
    const { data, error: failure } = await client.auth.exchangeCodeForSession(code);
    if (failure || data.redirectType !== "recovery") throw new Error("This reset link is invalid or has expired. Request another link.");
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
      error();
      try { await run(); }
      catch (failure) { error(failure.message); }
      finally { button.disabled = false; }
    });
  }

  action(get("login"), "submit", async () => {
    const { email, password } = Object.fromEntries(new FormData(get("login")));
    get("login").reset();
    const { error: failure } = await client.auth.signInWithPassword({ email, password });
    if (failure) throw new Error("Sign-in failed. Check your email and password, then try again.");
    try {
      if (!(await access())?.password_session) throw new Error("This account does not have administrator access.");
    } catch (failure) {
      await client.auth.signOut({ scope: "local" });
      throw failure;
    }
    await enter();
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
    const { error: failure } = await client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/admin/reset-password" });
    if (failure) throw new Error("A reset link could not be requested. Try again later.");
    get("reset").reset();
    status("If the account is eligible, you’ll receive a reset link by email.");
  });

  action(get("password"), "submit", async () => {
    if (!recovering || !(await access())?.member) throw new Error("Request a new reset link to continue.");
    const password = get("password").elements.password.value;
    get("password").reset();
    const { error: failure } = await client.auth.updateUser({ password });
    if (failure) throw new Error("The password could not be updated. Check the password requirements.");
    await client.auth.signOut();
    location.replace("/admin/login");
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
      auth: { storage, storageKey: "cedille-admin", flowType: "pkce", detectSessionInUrl: false },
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
      client.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT" && route !== "/admin/login") location.replace("/admin/login");
      });
    }
  }

  initialize().catch((failure) => { status(); error(failure.message); });
})();
