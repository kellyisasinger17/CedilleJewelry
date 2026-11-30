import { randomUUID } from "node:crypto";
import { checkoutEnabled, checkoutOrigin, database, isProduction, json, stripe } from "../lib/store.mjs";

export const config = { rateLimit: { action: "rate_limit", windowLimit: 5, windowSize: 60, aggregateBy: ["ip"] } };

export default async (request, context) => {
  if (request.method !== "POST") return json({}, 405);
  if (!isProduction(context) || !checkoutEnabled()) return json({ error: "Checkout is closed." }, 503);
  const origin = checkoutOrigin();
  if (request.headers.get("origin") !== origin) return json({}, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return json({}, 415);

  let input;
  try {
    input = JSON.parse(await request.text());
  } catch {
    return json({}, 400);
  }
  const { sku, quantity, expected } = input ?? {};
  if (typeof sku !== "string" || !/^[a-z0-9-]{1,40}$/.test(sku)
      || !Number.isInteger(quantity) || quantity < 1 || quantity > 5
      || !Number.isInteger(expected) || expected < 50 || expected > 1000000) return json({}, 400);

  const id = randomUUID();
  try {
    const order = await database("rpc/store_reserve", {
      p_id: id, p_sku: sku, p_quantity: quantity, p_expected: expected,
    });
    if (!order?.id) return json({ error: "Price or availability changed. Refresh to try again." }, 409);
    const session = await stripe("checkout/sessions", new URLSearchParams({
      mode: "payment",
      "payment_method_types[0]": "card",
      "shipping_address_collection[allowed_countries][0]": "US",
      "metadata[store_order_id]": id,
      "payment_intent_data[metadata][store_order_id]": id,
      client_reference_id: id,
      expires_at: String(Math.floor(Date.now() / 1000) + 1860),
      success_url: origin + "/thanks.html?checkout=returned",
      cancel_url: origin + (["majora", "wisteria", "olea", "fortuna", "peridotstuds"].includes(sku) ? "/" + sku + ".html" : "/shop.html"),
      "line_items[0][quantity]": String(order.quantity),
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(order.unit_amount),
      "line_items[0][price_data][product_data][name]": order.product_name,
    }), id);
    if (session.livemode !== true || !session.id || new URL(session.url).origin !== "https://checkout.stripe.com") {
      throw new Error("Unexpected Stripe session");
    }
    await database("rpc/store_attach", { p_id: id, p_session: session.id });
    return json({ url: session.url });
  } catch {
    console.error("Store checkout failed", id);
    return json({ error: "Checkout is temporarily unavailable." }, 503);
  }
};
