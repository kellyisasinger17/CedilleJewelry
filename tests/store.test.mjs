import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import checkout from "../netlify/functions/store-checkout.mjs";
import webhook from "../netlify/functions/stripe-webhook.mjs";

test("checkout and signed webhook against isolated PostgreSQL fixtures", async (t) => {
  const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  await db.exec(await readFile(new URL("../supabase/migrations/202611300001_storefront.sql", import.meta.url), "utf8"));
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(db.query("select * from public.store_orders"), /permission denied/);
    await assert.rejects(db.query("select public.store_reserve(null, 'olea', 1, 32000)"), /permission denied/);
    await db.exec("reset role");
  }
  await db.exec("update public.store_products set active = true, available = 1 where sku = 'olea'");
  const site = "https://store.example";
  const secret = "fixture-signing-secret";
  Object.assign(process.env, {
    SITE_URL: site, SUPABASE_URL: "https://fixture.supabase.co", SUPABASE_SECRET_KEY: "fixture-db",
    STRIPE_SECRET_KEY: "sk_live_fixture_only", STRIPE_WEBHOOK_SECRET: secret,
    CHECKOUT_ENABLED: "false",
  });
  const context = { deploy: { context: "production", published: true } };
  const orders = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    if (target.origin === "https://api.stripe.com") {
      if (target.pathname === "/v1/payment_intents/pi_fixture") {
        return Response.json({ metadata: { store_order_id: orders.at(-1) } });
      }
      assert.equal(target.pathname, "/v1/checkout/sessions");
      assert.equal(options.body.get("line_items[0][price_data][unit_amount]"), "32000");
      orders.push(options.body.get("metadata[store_order_id]"));
      return Response.json({ livemode: true, id: "cs_fixture_" + orders.length, url: "https://checkout.stripe.com/fixture" });
    }
    assert.equal(target.origin, "https://fixture.supabase.co");
    const data = JSON.parse(options.body);
    const rpc = target.pathname.split("/").pop();
    await db.exec("set role service_role");
    const args = Object.values(data);
    const rows = await db.query(
      "select to_jsonb(public." + rpc + "(" + args.map((_, index) => "$" + (index + 1)).join(",") + ")) as result",
      args,
    ).finally(() => db.exec("reset role"));
    return Response.json(rows.rows[0].result);
  });
  const buy = (expected = 32000, quantity = 1, deploy = context) => checkout(new Request(site, {
    method: "POST", headers: { origin: site, "content-type": "application/json" },
    body: JSON.stringify({ sku: "olea", quantity, expected }),
  }), deploy);
  assert.equal((await buy()).status, 503);
  process.env.CHECKOUT_ENABLED = "true";
  assert.equal((await buy(32000, 1, { deploy: { context: "deploy-preview" } })).status, 503);
  assert.equal((await buy(1)).status, 400);
  assert.equal((await buy(32000, 6)).status, 400);
  assert.equal((await buy(31999)).status, 409);
  const competing = await Promise.all([buy(), buy()]);
  assert.deepEqual(competing.map((r) => r.status).sort(), [200, 409]);
  assert.equal(orders.length, 1);

  const event = async (type, id, object, valid = true) => {
    const created = Math.floor(Date.now() / 1000);
    const raw = JSON.stringify({ type, id, created, livemode: true, data: { object } });
    const sig = createHmac("sha256", valid ? secret : "wrong").update(created + "." + raw).digest("hex");
    return webhook(new Request(site, { method: "POST", headers: { "stripe-signature": `t=${created},v1=${sig}` }, body: raw }), context);
  };
  const session = (number) => ({
    id: "cs_fixture_" + number, currency: "usd", amount_total: 32000,
    metadata: { store_order_id: orders[number - 1] },
  });
  const expired = { ...session(1), status: "expired", payment_status: "unpaid" };
  assert.equal((await event("checkout.session.expired", "evt_exp", expired, false)).status, 400);
  assert.equal((await event("checkout.session.expired", "evt_exp", expired)).status, 200);
  assert.equal((await event("checkout.session.expired", "evt_exp", expired)).status, 200);
  assert.equal((await event("checkout.session.expired", "evt_second_exp", expired)).status, 200);
  assert.equal((await buy()).status, 200);
  const paid = { ...session(2), payment_status: "paid", payment_intent: "pi_fixture" };
  assert.equal((await event("checkout.session.completed", "evt_paid", paid)).status, 200);
  const refund = { id: "re_fixture", payment_intent: "pi_fixture", currency: "usd", amount: 100, status: "succeeded" };
  assert.equal((await event("refund.created", "evt_refund", refund)).status, 200);
  assert.equal((await event("refund.created", "evt_refund", refund)).status, 200);
  assert.equal((await event("refund.failed", "evt_failed", { ...refund, status: "failed" })).status, 200);
  assert.deepEqual((await db.query("select status from public.store_refunds")).rows, [{ status: "failed" }]);
  assert.deepEqual((await db.query("select status from public.store_orders order by created_at")).rows, [{ status: "expired" }, { status: "paid" }]);
  assert.equal((await buy()).status, 409);
});
