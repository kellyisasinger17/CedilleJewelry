export const stripeVersion = "2026-11-18.endive";
export const isProduction = (context) =>
  context?.deploy?.context === "production" && context.deploy.published === true;

export function json(body, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export function checkoutOrigin() {
  try {
    const site = new URL(process.env.SITE_URL);
    if (site.protocol === "https:" && !site.username && !site.password) return site.origin;
  } catch {
    return null;
  }
}

export function checkoutEnabled() {
  return process.env.CHECKOUT_ENABLED === "true" && checkoutConfigured();
}

export function checkoutConfigured() {
  return !!checkoutOrigin()
    && /^([sr]k)_live_/.test(process.env.STRIPE_SECRET_KEY ?? "")
    && !!process.env.STRIPE_WEBHOOK_SECRET && !!process.env.SUPABASE_URL && !!process.env.SUPABASE_SECRET_KEY;
}

export async function database(path, body) {
  const url = new URL(process.env.SUPABASE_URL);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co") ||
      url.username || url.password || url.port) throw new Error("Invalid database URL");
  const key = process.env.SUPABASE_SECRET_KEY;
  const headers = { apikey: key, "content-type": "application/json" };
  if (key?.startsWith("eyJ")) headers.authorization = "Bearer " + key;
  const response = await fetch(new URL("/rest/v1/" + path, url), {
    headers, method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    redirect: "error", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw Object.assign(new Error("Database request failed"), { code: detail.code });
  }
  const payload = await response.text();
  return payload ? JSON.parse(payload) : null;
}

export async function stripe(path, body, idempotencyKey) {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!/^([sr]k)_live_/.test(key)) throw new Error("Live Stripe credentials required");
  const headers = { authorization: "Bearer " + key, "stripe-version": stripeVersion };
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  const response = await fetch("https://api.stripe.com/v1/" + path, {
    headers, method: body ? "POST" : "GET", body,
    redirect: "error", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw Object.assign(new Error("Stripe request failed"), {
      status: response.status, type: detail.error?.type, parameter: detail.error?.param,
    });
  }
  return response.json();
}
