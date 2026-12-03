import { adminRpc } from "../lib/admin.mjs";
import { checkoutConfigured, checkoutOrigin, isProduction, json } from "../lib/store.mjs";
import { openBag } from "./store-checkout.mjs";

export const config = { rateLimit: { action: "rate_limit", windowLimit: 5, windowSize: 60, aggregateBy: ["ip"] } };

export default async (request, context) => {
  if (request.method !== "POST") return json({}, 405);
  if (!isProduction(context)) return json({}, 404);
  const origin = checkoutOrigin();
  if (!origin || request.headers.get("origin") !== origin) return json({}, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return json({}, 415);
  const access = await adminRpc(request, "store_admin_access");
  if (!access.ok) return json({}, access.status);
  if ((await access.json()).role !== "owner") return json({}, 403);
  const sku = process.env.OWNER_CHECKOUT_SKU;
  const expected = Number(process.env.OWNER_CHECKOUT_PRICE_CENTS);
  const attempt = process.env.OWNER_CHECKOUT_ATTEMPT;
  if (process.env.OWNER_CHECKOUT_ENABLED !== "true" || !checkoutConfigured() || !sku || !attempt
    || !Number.isSafeInteger(expected) || expected < 50 || expected > 1000000) {
    return json({ error: "Controlled checkout is not configured." }, 503);
  }
  let input;
  try { input = await request.json(); }
  catch { return json({}, 400); }
  if (input?.sku !== sku || input?.expected !== expected) {
    return json({ error: "Only the approved SKU and price are eligible for controlled checkout." }, 409);
  }
  // The operator provides one UUID per approval; repeated requests reuse it.
  return openBag({ attempt, items: [{ sku, quantity: 1, expected }] }, origin);
};
