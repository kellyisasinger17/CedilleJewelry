import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTemplateRequest, getPublishedTemplate, inspectPreview, sendTemplate, templateReference } from "../netlify/lib/resend-templates.mjs";

test("all confirmed aliases resolve and send through their published templates with sample data", async (t) => {
  const aliases = { paid: "order-confirmation", shipped: "shipping", refund: "refund", canceled: "order-cancellation-confirmation" };
  Object.assign(process.env, { RERESEND_API_KEY: "fixture-send", RESEND_TEMPLATE_READ_API_KEY: "fixture-read",
    ORDER_EMAIL_FROM: "orders@example.com",
    ORDER_EMAIL_TEMPLATE_MAP: JSON.stringify(Object.fromEntries(Object.keys(aliases).map((type) => [type, { REF: "order_number" }]))) });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (options.method === "POST") {
      const body = JSON.parse(options.body);
      assert.equal(options.headers.authorization, "Bearer fixture-send");
      assert.ok(Object.values(aliases).includes(body.template.id));
      assert.deepEqual(body.to, ["delivered@resend.dev"]);
      assert.match(body.subject, /^\[TEST\]/);
      return Response.json({ id: "fixture-message" });
    }
    assert.equal(options.headers.authorization, "Bearer fixture-read");
    const alias = url.split("/").at(-1);
    return Response.json({ id: "fixture-" + alias, alias, status: "published", html: "<p>{{{REF}}}</p>",
      variables: [{ key: "REF", type: "string" }] });
  });
  for (const [type, alias] of Object.entries(aliases)) {
    assert.equal(templateReference(type), alias);
    const remote = await getPublishedTemplate(type);
    assert.equal(remote.alias, alias);
    const preview = inspectPreview(remote, { REF: "<Sample>" });
    assert.equal(preview.html, "<p>&lt;Sample&gt;</p>");
    assert.equal(preview.variables[0].mapped, true);
    const body = buildTemplateRequest(type, { order_number: "SAMPLE" }, "delivered@resend.dev", true);
    assert.equal(await sendTemplate(body, "fixture-" + type), "fixture-message");
  }
});
