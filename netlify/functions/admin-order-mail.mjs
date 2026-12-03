import { adminRpc } from "../lib/admin.mjs";
import { isProduction, json } from "../lib/store.mjs";
import { buildTemplateRequest, getPublishedTemplate, inspectPreview, sampleFields, sendTemplate, templateSettings, templateReference } from "../lib/resend-templates.mjs";

export const config = { rateLimit: { action: "rate_limit", windowLimit: 10, windowSize: 60, aggregateBy: ["ip"] } };

export default async (request, context) => {
  if (!isProduction(context)) return json({}, 404);
  if (request.method !== "POST") return json({}, 405);
  const access = await adminRpc(request, "store_admin_access");
  if (!access.ok) return json({}, access.status);
  if ((await access.json()).role !== "owner") return json({}, 403);
  let input;
  try { input = await request.json(); } catch { return json({}, 400); }
  if (input?.action === "preview" && Object.hasOwn(templateSettings, input.type)) {
    try {
      const template = await getPublishedTemplate(input.type);
      let variables = {};
      try { variables = buildTemplateRequest(input.type, sampleFields, sampleFields.customer_email).template.variables; }
      catch { /* Show the actual schema even before configuring the map. */ }
      return json(inspectPreview(template, variables));
    } catch (failure) {
      const code = /^[a-z0-9_]+$/.test(failure.message ?? "") ? failure.message : "template_unavailable";
      return json({ error: "Published template could not be read (" + code + ")." }, 502);
    }
  }
  if (input?.action === "test") {
    const to = process.env.ORDER_EMAIL_TEST_TO;
    if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(to ?? "") || !Object.hasOwn(templateSettings, input.type)
      || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.attempt ?? "")) return json({}, 400);
    try {
      const body = buildTemplateRequest(input.type, { ...sampleFields, customer_email: to }, to, true);
      return json({ accepted: Boolean(await sendTemplate(body, "admin-test-" + input.attempt)) });
    } catch { return json({ error: "Check the published template, variable map, test recipient, and sender." }, 502); }
  }
  if (input?.action === "list" || input?.action === "retry") {
    const result = await adminRpc(request, "store_manage_order_mail", {
      p_action: input.action, p_id: typeof input.id === "string" ? input.id.slice(0, 250) : null,
    });
    if (!result.ok) return json({ error: "Email history or retry is unavailable." }, result.status);
    const data = await result.json();
    return input.action === "retry" ? json(data) : json({
      history: data,
      templates: Object.fromEntries(Object.keys(templateSettings).map((type) => [type, templateReference(type)])),
      sample: sampleFields,
    });
  }
  return json({}, 400);
};
