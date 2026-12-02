import { database, isProduction, json } from "../lib/store.mjs";
import { renderOrderEmail } from "../lib/order-email-template.mjs";

export const config = { schedule: "*/5 * * * *" };

export default async (_request, context) => {
  const key = process.env.RERESEND_API_KEY;
  const from = process.env.ORDER_EMAIL_FROM;
  if (!isProduction(context) || process.env.ORDER_EMAIL_ENABLED !== "true" || !key || !from) return json({});
  try {
    const batch = await database("rpc/store_claim_order_mail", {});
    await Promise.all(batch.map(async ({ id, payload, attempts }) => {
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
          headers: { authorization: "Bearer " + key, "content-type": "application/json", "idempotency-key": id },
          body: JSON.stringify({
            from, to: [payload.email], subject: "Cédille & Co. | " + payload.subject, text: payload.text,
            ...(payload.template_version === 1 ? { html: renderOrderEmail(payload) } : {}),
          }),
        });
        if (!response.ok) throw new Error("Send failed");
        await database("rpc/store_mark_order_mail", { p_id: id, p_attempt: attempts });
      } catch {
        console.error("Order email delivery deferred", id);
      }
    }));
    return json({});
  } catch {
    console.error("Order email batch unavailable");
    return json({}, 503);
  }
};
