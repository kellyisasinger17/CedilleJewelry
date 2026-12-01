import { randomUUID } from "node:crypto";
import { checkoutEnabled, checkoutOrigin, database, isProduction, json, stripe } from "../lib/store.mjs";
import { photoSource } from "../lib/product-images.mjs";

export const config = { rateLimit: { action: "rate_limit", windowLimit: 5, windowSize: 60, aggregateBy: ["ip"] } };

const validItem = ({ sku, quantity, expected } = {}) =>
  typeof sku === "string" && /^[a-z0-9-]{1,40}$/.test(sku)
  && Number.isInteger(quantity) && quantity >= 1 && quantity <= 5
  && Number.isInteger(expected) && expected >= 50 && expected <= 1000000;

async function openBag(input, origin) {
  const { attempt, items } = input;
  if (typeof attempt !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(attempt)
    || !Array.isArray(items) || items.length < 1 || items.length > 10
    || items.some((item) => !item || !validItem(item))
    || new Set(items.map((item) => item.sku)).size !== items.length) return json({}, 400);
  const normalized = items.map(({ sku, quantity, expected }) => ({ sku, quantity, expected }))
    .sort((a, b) => a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0);
  let order;
  try {
    order = await database("rpc/store_reserve_bag", { p_id: attempt, p_items: normalized });
  } catch (failure) {
    if (failure.code === "P0002" || failure.code === "22023") {
      return json({ error: "Price, stock, or your previous checkout changed. Refresh the bag before starting again.", refresh: true }, 409);
    }
    console.error("Bag reservation failed", attempt);
    return json({ error: "Checkout is temporarily unavailable." }, 503);
  }
  const fields = new URLSearchParams({
    mode: "payment", "payment_method_types[0]": "card", billing_address_collection: "auto",
    "name_collection[individual][enabled]": "true",
    "shipping_address_collection[allowed_countries][0]": "US",
    "metadata[store_order_id]": attempt, "payment_intent_data[metadata][store_order_id]": attempt,
    client_reference_id: attempt, expires_at: String(Math.floor(Date.parse(order.created_at) / 1000) + 1980),
    success_url: origin + "/thanks.html?checkout=returned",
    cancel_url: origin + "/bag.html?checkout=canceled",
  });
  for (const [index, line] of order.bag_items.entries()) {
    const prefix = "line_items[" + index + "]";
    fields.set(prefix + "[quantity]", String(line.quantity));
    fields.set(prefix + "[price_data][currency]", "usd");
    fields.set(prefix + "[price_data][unit_amount]", String(line.unit_amount));
    const product = prefix + "[price_data][product_data]";
    fields.set(product + "[name]", line.name);
    fields.set(product + "[metadata][sku]", line.sku);
    if (line.description) fields.set(product + "[description]", line.description);
    const image = photoSource(line.image ?? "");
    if (image) fields.set(product + "[images][0]", origin + image);
  }
  let session;
  try {
    session = order.stripe_session
      ? await stripe("checkout/sessions/" + encodeURIComponent(order.stripe_session))
      : await stripe("checkout/sessions", fields, attempt);
  } catch (failure) {
    // Only a request validation failure on the original creation window is
    // safe to release automatically. Ambiguous responses remain reserved.
    if (!order.stripe_session && Date.now() - Date.parse(order.created_at) < 60000
      && failure.status === 400 && failure.type === "invalid_request_error"
      && /^(line_items|shipping_address_collection|expires_at)/.test(failure.parameter ?? "")) {
      try {
        await database("rpc/store_release_unattached", { p_id: attempt });
        return json({ error: "Checkout could not be started. Refresh your bag to try again.", refresh: true }, 409);
      } catch { console.error("Bag release failed", attempt); }
    }
    console.error("Stripe bag session request failed", attempt);
    return json({ error: "Checkout is temporarily unavailable. Retry this same bag shortly." }, 503);
  }
  try {
    if (session.livemode !== true || !session.id || session.status !== "open"
      || new URL(session.url).origin !== "https://checkout.stripe.com") {
      return json({ error: "This Checkout Session is no longer available.", refresh: true }, 409);
    }
    await database("rpc/store_attach", { p_id: attempt, p_session: session.id });
    return json({ url: session.url });
  } catch {
    console.error("Bag session attachment failed", attempt);
    return json({ error: "Checkout is temporarily unavailable. Retry this same bag shortly." }, 503);
  }
}

export default async (request, context) => {
  if (request.method !== "POST") return json({}, 405);
  if (!isProduction(context) || !checkoutEnabled()) return json({ error: "Checkout is closed." }, 503);
  const origin = checkoutOrigin();
  if (request.headers.get("origin") !== origin) return json({}, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return json({}, 415);

  let input;
  try {
    const body = await request.text();
    if (body.length > 10000) return json({}, 413);
    input = JSON.parse(body);
  } catch {
    return json({}, 400);
  }
  if (input && Object.hasOwn(input, "items")) return openBag(input, origin);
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
