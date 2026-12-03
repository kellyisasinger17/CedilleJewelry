import { database, isProduction, json } from "../lib/store.mjs";
import { buildTemplateRequest, sendTemplate } from "../lib/resend-templates.mjs";

export const config = { schedule: "*/5 * * * *" };

export default async (_request, context) => {
  const key = process.env.RERESEND_API_KEY;
  const from = process.env.ORDER_EMAIL_FROM;
  if (!isProduction(context) || process.env.ORDER_EMAIL_ENABLED !== "true" || !key || !from) return json({});
  try {
    const batch = await database("rpc/store_claim_order_mail", {});
    await Promise.all(batch.map(async ({ id, payload, attempts, provider_request }) => {
      try {
        const type = id.startsWith("refund-") ? "refund" : id.split("-")[0];
        const body = provider_request ?? await database("rpc/store_prepare_mail", {
          p_id: id, p_attempt: attempts, p_request: buildTemplateRequest(type, payload.fields, payload.email),
        });
        if (!body) return;
        const messageId = await sendTemplate(body, id);
        await database("rpc/store_record_mail_result", { p_id: id, p_attempt: attempts, p_message_id: messageId, p_failure: null });
      } catch (failure) {
        const code = /^[a-z0-9_]{1,70}$/.test(failure.message ?? "") ? failure.message : "delivery_unconfirmed";
        await database("rpc/store_record_mail_result", { p_id: id, p_attempt: attempts, p_message_id: null, p_failure: code })
          .catch(() => {});
        console.error("Order email delivery deferred", id);
      }
    }));
    return json({});
  } catch {
    console.error("Order email batch unavailable");
    return json({}, 503);
  }
};
