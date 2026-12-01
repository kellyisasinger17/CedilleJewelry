import { createHmac, timingSafeEqual } from "node:crypto";
import { database, isProduction, json, stripe } from "../lib/store.mjs";

function verified(raw, header, secret) {
  const fields = (header ?? "").split(",").map((field) => field.trim().split("="));
  const timestamp = fields.find(([key]) => key === "t")?.[1];
  if (!/^\d+$/.test(timestamp ?? "") || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
    return false;
  }
  const digest = createHmac("sha256", secret).update(timestamp + ".").update(raw).digest();
  return fields.some(([key, value]) =>
    key === "v1" && /^[0-9a-f]{64}$/.test(value ?? "") && timingSafeEqual(Buffer.from(value, "hex"), digest));
}

export default async (request, context) => {
  if (request.method !== "POST") return json({}, 405);
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!isProduction(context) || !secret) return json({}, 503);
  const raw = Buffer.from(await request.arrayBuffer());
  if (!verified(raw, request.headers.get("stripe-signature"), secret)) return json({}, 400);
  let event;
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch {
    return json({}, 400);
  }
  if (event?.livemode !== true || !event.id || !event.data?.object) return json({}, 400);
  const object = event.data.object;
  let orderId = object.metadata?.store_order_id;
  let kind;
  let data = object;
  try {
    switch (event.type) {
      case "checkout.session.completed":
        if (object.payment_status !== "paid") return json({}, 409);
        kind = "paid";
        data = {
          id: object.id, currency: object.currency, amount_total: object.amount_total,
          payment_intent: object.payment_intent,
          tax_amount: object.automatic_tax?.enabled ? object.total_details?.amount_tax : null,
          discount_amount: object.total_details?.amount_discount ?? 0,
          shipping_amount: object.total_details?.amount_shipping ?? 0,
          delivery: {
            shipping: object.collected_information?.shipping_details ?? object.shipping_details,
            email: object.customer_details?.email,
            name: object.collected_information?.individual_name ?? object.customer_details?.name
              ?? object.collected_information?.shipping_details?.name,
          },
        };
        break;
      case "checkout.session.expired":
        if (object.status !== "expired" || object.payment_status !== "unpaid") return json({}, 400);
        kind = "expired";
        break;
      case "refund.created":
      case "refund.updated":
      case "refund.failed": {
        if (!/^pi_[a-zA-Z0-9]+$/.test(object.payment_intent ?? "")) return json({});
        const payment = await stripe("payment_intents/" + object.payment_intent);
        orderId = payment.metadata?.store_order_id;
        kind = "refund";
        break;
      }
      default:
        return json({});
    }
    if (!orderId) return json({});
    await database("rpc/store_record_event", {
      p_event: event.id, p_id: orderId, p_kind: kind, p_data: data, p_created: event.created,
    });
    return json({});
  } catch {
    console.error("Store webhook processing failed");
    return json({}, 503);
  }
};
