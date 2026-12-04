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
  let recovering = false;
  let recoveryHash;
  const invalidRecovery = "This reset link is invalid, expired, or already used. Request a new link from this page.";

  function screen(title, ...visible) {
    get("title").textContent = title;
    for (const name of ["login", "reset", "recovery-link", "password", "overview", "orders", "email", "valuation", "finance", "expenses", "production", "sidebar"]) {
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

  async function enter(knownAccess) {
    const auth = knownAccess ?? await access();
    if (!auth?.role) {
      await client.auth.signOut({ scope: "local" });
      if (route !== "/admin/login") location.replace("/admin/login");
      else screen("Administrator sign-in", "login");
      return;
    }
    show("logout");
    if (route !== "/admin") { location.replace("/admin"); return; }
    get("role").textContent = auth.role === "owner" ? "Signed in as Owner." : "Signed in as Administrator.";
    show("role");
    const section = new URL(location.href).searchParams.get("section");
    show("nav-email", auth.role === "owner");
    show("nav-valuation", auth.role === "owner");
    const financialSections = { finance: "Financial Overview", sales: "Sales Reports", expenses: "Expenses" };
    for (const name of Object.keys(financialSections)) show("nav-" + name, auth.role === "owner");
    if (Object.hasOwn(financialSections, section) && auth.role === "owner") {
      get("nav-products").removeAttribute("aria-current");
      get("nav-" + section).setAttribute("aria-current", "page");
      screen(financialSections[section], section === "expenses" ? "expenses" : "finance", "sidebar");
      await window.startFinanceAdmin(client, section);
      return;
    }
    show("nav-production", auth.role === "owner");
    if (section === "production" && auth.role === "owner") {
      get("nav-products").removeAttribute("aria-current");
      get("nav-production").setAttribute("aria-current", "page");
      screen("Production Operations", "production", "sidebar");
      await window.startProductionAdmin(client);
      return;
    }
    if (section === "valuation" && auth.role === "owner") {
      get("nav-products").removeAttribute("aria-current");
      get("nav-valuation").setAttribute("aria-current", "page");
      screen("Inventory Valuation", "valuation", "sidebar");
      await window.startInventoryValuation(client);
      return;
    }
    if (section === "email" && auth.role === "owner") {
      get("nav-products").removeAttribute("aria-current");
      get("nav-email").setAttribute("aria-current", "page");
      screen("Email templates", "email", "sidebar");
      await window.startOrderMailAdmin(client);
      return;
    }
    if (section === "orders") {
      get("nav-products").removeAttribute("aria-current");
      get("nav-orders").setAttribute("aria-current", "page");
      screen("Orders", "orders", "sidebar");
      await window.startOrderAdmin(client);
      return;
    }
    screen("Products", "overview", "sidebar");
    await window.startProductAdmin(client, auth.role);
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
    await openRecoveryForm();
  }

  async function openRecoveryForm() {
    const auth = await access();
    if (!auth?.member || auth.password_session || auth.role) {
      throw new Error("This reset session is unavailable for this administrator.");
    }
    recovering = true;
    show("logout");
    screen("Choose a new password", "password");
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
      if (!auth.role) throw new Error("Password-only authorization is unavailable. Verify the production database migration.");
    } catch (failure) {
      await client.auth.signOut({ scope: "local" });
      throw failure;
    }
    await enter(auth);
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
      await openRecoveryForm();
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
    const auth = recovering ? await access() : null;
    if (!auth?.member || auth.password_session || auth.role) {
      throw new Error("Request a new reset link to continue.");
    }
    const { password, confirmation } = Object.fromEntries(new FormData(get("password")));
    if (password !== confirmation) throw new Error("The passwords do not match.");
    get("password").reset();
    const { error: failure } = await client.auth.updateUser({ password });
    if (failure?.code === "insufficient_aal") {
      throw new Error("Supabase still has an authenticator registered for this account. Ask the project administrator to remove the old factor.");
    }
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
        status("Password updated. Sign in with your new password.");
      }
      client.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT" && route !== "/admin/login") location.replace("/admin/login");
      });
    }
  }

  initialize().catch((failure) => { status(); error(failure.message); });
})();
