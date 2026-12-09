import { checkoutOrigin, photoSource } from "./services.mjs";

export const templateSettings = {
  paid: "RESEND_ORDER_TEMPLATE_ID", shipped: "RESEND_SHIPPING_TEMPLATE_ID",
  refund: "RESEND_REFUND_TEMPLATE_ID", canceled: "RESEND_CANCELLATION_TEMPLATE_ID",
};
const aliases = {
  paid: "order-confirmation", shipped: "shipping", refund: "refund",
  canceled: "order-cancellation-confirmation",
};
export const templateReference = (type) => process.env[templateSettings[type]] || aliases[type];
export const sampleFields = {
  order_number: "PREVIEW-001", order_date: "2026-12-03", customer_name: "Sample Customer",
  customer_email: "delivered@resend.dev", carrier: "USPS", tracking_number: "SAMPLE-123",
  tracking_url: "https://tools.usps.com/go/TrackConfirmAction?tLabels=SAMPLE-123",
  cancellation_reason: "Requested by the customer", items: "1 × Sample earrings\n1 × Sample pendant",
  total_paid_cents: 12000, refund_cents: 4000, currency: "USD",
  production_lead_time: "", stripe_session_id: "", payment_intent: "",
};

export function buildTemplateRequest(type, fields, to, test = false) {
  const id = templateReference(type);
  const from = process.env.ORDER_EMAIL_FROM;
  const mapping = JSON.parse(process.env.ORDER_EMAIL_TEMPLATE_MAP ?? "{}")[type];
  if (!id || !from || !mapping || Array.isArray(mapping) || typeof mapping !== "object") {
    throw new Error("template_configuration_missing");
  }
  const values = { ...fields };
  const image = photoSource(typeof fields.first_product_image === "string" ? fields.first_product_image : "");
  if (image && checkoutOrigin()) values.first_product_image = checkoutOrigin() + image;
  else delete values.first_product_image;
  const variables = Object.fromEntries(Object.entries(mapping).map(([name, field]) => {
    if (!/^[A-Za-z0-9_]{1,50}$/.test(name) || !Object.hasOwn(sampleFields, field) && field !== "first_product_image") {
      throw new Error("template_mapping_invalid");
    }
    const value = values[field];
    if (value == null || typeof value !== "string" && typeof value !== "number") throw new Error("template_value_missing");
    if (typeof value === "string" && value.length > 2000) throw new Error("template_value_too_long");
    return [name, typeof value === "string" ? value.replace(/[<>"']/g, "") : value];
  }));
  return { from, to: [to], template: { id, variables }, ...(test ? { subject: "[TEST] Cédille & Co. template preview" } : {}) };
}

export async function getPublishedTemplate(type) {
  const key = process.env.RESEND_TEMPLATE_READ_API_KEY || process.env.RERESEND_API_KEY;
  if (!key) throw new Error("template_read_key_missing");
  const reference = templateReference(type);
  const read = (path) => fetch("https://api.resend.com/" + path, {
    headers: { authorization: "Bearer " + key }, redirect: "error", signal: AbortSignal.timeout(6000),
  });
  let response = await read("templates/" + encodeURIComponent(reference));
  if (response.status === 404) {
    // Resolve only exact matches and refuse ambiguous display names.
    const matches = [];
    let cursor;
    for (let page = 0; page < 10; page++) {
      const query = new URLSearchParams({ limit: "100" });
      if (cursor) query.set("after", cursor);
      const list = await read("templates?" + query);
      if (!list.ok) throw new Error("template_list_http_" + list.status);
      const result = await list.json();
      matches.push(...result.data.filter((entry) => entry.name === reference || entry.alias === reference));
      if (!result.has_more) break;
      cursor = result.data.at(-1)?.id;
      if (!cursor || page === 9) throw new Error("template_lookup_incomplete");
    }
    if (matches.length !== 1) throw new Error("template_lookup_not_unique");
    response = await read("templates/" + encodeURIComponent(matches[0].id));
  }
  if (!response.ok) throw new Error("template_get_http_" + response.status);
  const template = await response.json();
  if (template.status !== "published" || !template.id || !Array.isArray(template.variables)) {
    throw new Error("template_not_published");
  }
  return template;
}

export function inspectPreview(template, variables) {
  const schema = template.variables.map(({ key, type, fallback_value }) => ({
    key, type, hasFallback: fallback_value != null,
    mapped: Object.hasOwn(variables, key) && typeof variables[key] === type,
  }));
  const values = new Map(template.variables.map(({ key, type, fallback_value }) => [
    key, typeof variables[key] === type ? variables[key] : fallback_value ?? "[" + key + "]",
  ]));
  const escape = (value) => String(value).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const html = (template.html ?? "").replace(/\{\{\{?\s*([A-Za-z0-9_]+)\s*\}\}\}?/g,
    (token, key) => values.has(key) ? escape(values.get(key)) : token);
  return { id: template.id, alias: template.alias, variables: schema, html };
}

export async function sendTemplate(body, id) {
  const key = process.env.RERESEND_API_KEY;
  if (!key) throw new Error("sending_key_missing");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { authorization: "Bearer " + key, "content-type": "application/json", "idempotency-key": id },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("resend_http_" + response.status);
  const result = await response.json();
  if (typeof result.id !== "string" || !result.id) throw new Error("resend_response_unconfirmed");
  return result.id;
}
