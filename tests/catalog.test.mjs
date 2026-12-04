import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import adminProducts from "../netlify/functions/admin-products.mjs";
import storePhoto from "../netlify/functions/store-photo.mjs";
import storefront from "../netlify/functions/storefront.mjs";
import checkout from "../netlify/functions/store-checkout.mjs";
import ownerCheckout from "../netlify/functions/owner-checkout.mjs";
import webhook from "../netlify/functions/stripe-webhook.mjs";
import adminProduction from "../netlify/functions/admin-production.mjs";
import adminFinance from "../netlify/functions/admin-finance.mjs";
import inventoryValuation from "../netlify/functions/admin-inventory-valuation.mjs";
import adminOrders from "../netlify/functions/admin-orders.mjs";
import orderMail from "../netlify/functions/order-mail.mjs";
import adminOrderMail from "../netlify/functions/admin-order-mail.mjs";

test("Peridot draft, photo, price, inventory and publication through isolated functions and PostgreSQL", async (t) => {
  const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
  const db = new PGlite();
  t.after(() => db.close());
  const actor = "10000000-0000-4000-8000-000000000001";
  const session = "20000000-0000-4000-8000-000000000001";
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key);
    create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz, created_at timestamptz default now());
    create table auth.mfa_factors(user_id uuid, factor_type text, status text);
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select on storage.objects to authenticated;
    create policy broad_read on storage.objects for select to authenticated using (true);
    create function auth.jwt() returns jsonb language sql stable as
      'select current_setting(''request.jwt.claims'', true)::jsonb';
    create function auth.uid() returns uuid language sql stable as
      'select (auth.jwt()->>''sub'')::uuid';
    insert into auth.users values ('${actor}');
    insert into auth.sessions(id,user_id) values ('${session}','${actor}');
  `);
  const migrations = ["001_storefront", "002_admin_foundation", "003_catalog", "004_import_legacy_catalog"];
  for (const migration of [...migrations, migrations.at(-1)]) {
    await db.exec(await readFile(new URL("../supabase/migrations/202611300" + migration + ".sql", import.meta.url), "utf8"));
  }
  await db.exec(await readFile(new URL("../supabase/migrations/202612010001_admin_password_only.sql", import.meta.url), "utf8"));
  for (const migration of ["202612010002_bag_orders", "202612010003_order_mail", "202612010004_branded_order_mail", "202612030001_order_operations", "202612030002_checkout_catalog", "202612030003_inventory_valuation", "202612030004_paid_order_cost_snapshots", "202612040001_financial_reports", "202612040002_production_operations"]) {
    await db.exec(await readFile(new URL("../supabase/migrations/" + migration + ".sql", import.meta.url), "utf8"));
  }
  await db.query("insert into public.store_administrators(user_id,role) values ($1,'owner')", [actor]);
  Object.assign(process.env, {
    SITE_URL: "https://store.example", SUPABASE_URL: "https://fixture.supabase.co",
    SUPABASE_SECRET_KEY: "fixture-key", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
    DYNAMIC_STOREFRONT: "true", CHECKOUT_ENABLED: "false",
  });
  const production = { deploy: { context: "production", published: true } };
  let method = "recovery";
  const uploaded = new Map();
  let stripeCreates = 0;
  const stripeSessions = new Map();
  let stripeFailure = "";
  let sent = 0;
  let mailUnavailable = false;
  const mailKeys = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    if (target.origin === "https://api.stripe.com") {
      if (target.pathname.startsWith("/v1/payment_intents/")) {
        return Response.json({ metadata: { store_order_id: "30000000-0000-4000-8000-000000000017" } });
      }
      if (options.method === "GET") return Response.json(stripeSessions.get(target.pathname.split("/").at(-1)));
      stripeCreates++;
      assert.equal(options.headers["stripe-version"], "2026-11-18.endive");
      assert.equal(options.body.get("ui_mode"), "hosted_page");
      assert.equal(options.body.get("origin_context"), "web");
      assert.equal(options.body.get("allow_promotion_codes"), "false");
      assert.equal(options.body.get("billing_address_collection"), "auto");
      assert.equal(options.body.get("shipping_address_collection[allowed_countries][0]"), "US");
      assert.equal(options.body.get("success_url"), "https://store.example/thanks.html?checkout=returned");
      assert.equal(options.body.get("cancel_url"), "https://store.example/bag.html?checkout=canceled");
      assert.equal(options.body.get("line_items[0][price_data][unit_amount]"), "28500");
      if (stripeFailure === "invalid") return Response.json({ error: { type: "invalid_request_error", param: "line_items[0]" } }, { status: 400 });
      if (stripeFailure === "ambiguous") return Response.json({}, { status: 500 });
      const id = "cs_fixture_" + stripeCreates;
      const session = { id, livemode: true, status: "open", url: "https://checkout.stripe.com/c/pay/" + id };
      stripeSessions.set(id, session);
      return Response.json(session);
    }
    if (target.origin === "https://api.resend.com") {
      assert.match(options.headers["idempotency-key"], /^paid-/);
      assert.equal(options.headers.authorization, "Bearer fixture-resend");
      assert.deepEqual(JSON.parse(options.body).template, {
        id: "published-fixture", variables: { EXAMPLE_REFERENCE: "30000000-0000-4000-8000-000000000017" },
      });
      mailKeys.push(options.headers["idempotency-key"]);
      if (mailUnavailable) return Response.json({}, { status: 503 });
      sent++;
      return Response.json({ id: "fixture-email" });
    }
    assert.equal(target.origin, "https://fixture.supabase.co");
    const name = target.pathname.split("/").at(-1);
    if (target.pathname.startsWith("/storage/")) {
      assert.equal(options.headers.apikey, "fixture-key");
      if (options.method === "POST") {
        uploaded.set(name, options.body);
        await db.query("insert into storage.objects values ('store-product-images',$1)", [name]);
        return Response.json({}, { status: 201 });
      }
      if (options.method === "DELETE") {
        const [key] = JSON.parse(options.body).prefixes;
        uploaded.delete(key);
        await db.query("delete from storage.objects where name = $1", [key]);
        return Response.json([]);
      }
      return new Response(uploaded.get(name) ?? null, { status: uploaded.has(name) ? 200 : 404 });
    }
    const role = options.headers.apikey === "fixture-key" ? "service_role" : "authenticated";
    const args = Object.values(JSON.parse(options.body));
    await db.exec("set role " + role);
    try {
      await db.query("select set_config('request.jwt.claims', $1, false)", [
        JSON.stringify({ sub: actor, session_id: session, aal: "aal1", amr: [{ method }] }),
      ]);
      const placeholders = args.map((_, i) => "$" + (i + 1)).join(",");
      if (name === "store_public_products") return Response.json((await db.query("select * from public.store_public_products()")).rows);
      const result = await db.query("select public." + name + "(" + placeholders + ") as result", args);
      return Response.json(result.rows[0].result);
    } catch (error) {
      return Response.json({ code: error.code }, { status: error.code === "42501" ? 403 : 400 });
    } finally { await db.exec("reset role"); }
  });
  const request = (path, options) => new Request("https://store.example" + path, options);
  const call = (action, sku, data) => adminProducts(request("/.netlify/functions/admin-products", {
    method: "POST", headers: { authorization: "Bearer a.b.c", "content-type": "application/json" },
    body: JSON.stringify({ action, sku, data }),
  }), production);
  const listing = (path) => storefront(request(path), production);
  const image = (key) => storePhoto(request("/.netlify/functions/store-photo?key=" + key), production);
  const removePhoto = (key) => adminProducts(request("/.netlify/functions/admin-products?photo=" + key, {
    method: "DELETE", headers: { authorization: "Bearer a.b.c" },
  }), production);
  const valuation = (authorization) => inventoryValuation(request("/.netlify/functions/admin-inventory-valuation", {
    method: "POST", headers: authorization ? { authorization } : {},
  }), production);
  assert.equal((await valuation()).status, 401);
  assert.equal((await valuation("Bearer a.b.c")).status, 403);
  const finance = (body, token = "Bearer a.b.c") => adminFinance(request("/.netlify/functions/admin-finance", {
    method: "POST", headers: token ? { authorization: token } : {}, body: JSON.stringify(body),
  }), production);
  assert.equal((await finance({ action: "report" }, "")).status, 401);
  assert.equal((await finance({ action: "report" })).status, 403);
  const sku = "peridotstuds";
  assert.equal((await call("list")).status, 403);
  method = "password";
  const emptyFinance = await (await finance({ action: "report" })).json();
  assert.equal(emptyFinance.payments, 0);
  assert.equal(emptyFinance.gross_profit, 0);
  assert.deepEqual(emptyFinance.products, []);
  const expense = {
    id: "50000000-0000-4000-8000-000000000001", expense_date: "2026-12-04", vendor: "Fixture",
    description: "Website renewal", category: "Software", treatment: "operating",
    amount: 1000, currency: "USD", payment_method: "Card",
  };
  assert.equal((await (await finance({ action: "add", expense })).json()).saved, true);
  assert.equal((await (await finance({ action: "add", expense })).json()).saved, false);
  assert.equal((await finance({ action: "add", expense: { ...expense, included_in_cost: true } })).status, 400);
  assert.equal((await (await finance({ action: "report" })).json()).operating_usd, 1000);
  assert.deepEqual(await (await valuation("Bearer a.b.c")).json(), []);
  await db.exec("update public.store_administrators set role='administrator'");
  assert.equal((await valuation("Bearer a.b.c")).status, 403);
  assert.equal((await finance({ action: "list" })).status, 403);
  await db.exec("update public.store_administrators set role='owner'");
  assert.equal((await listing("/peridotstuds.html")).status, 404);
  assert.equal((await (await call("list")).json()).products.length, 5);
  const original = await (await call("get", sku)).json();
  assert.equal(original.unit_amount, 79500);
  assert.equal(original.images.length, 2);
  assert.equal(original.one_of_a_kind, true);
  assert.equal(original.available, 0);
  assert.match(original.specifications, /10K yellow gold/);

  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X5xkAAAAASUVORK5CYII=", "base64");
  const upload = (body) => adminProducts(request("/.netlify/functions/admin-products?photo=new", {
    method: "POST", headers: { authorization: "Bearer a.b.c", "content-type": "image/png" }, body,
  }), production);
  assert.equal((await upload("fake PNG")).status, 415);
  const stored = await upload(png);
  assert.equal(stored.status, 201);
  const { key } = await stored.json();
  assert.equal((await image(key)).status, 404);
  await db.exec("set role authenticated");
  assert.equal((await db.query("select * from storage.objects")).rows.length, 0);
  await assert.rejects(db.query("select * from public.store_product_costs"), /permission denied/);
  await db.exec("reset role");
  const edited = { ...original, description: "Peridot fixture <script>alert(1)</script>",
    unit_amount: 81000, images: [{ key, alt: "Peridot view" }, original.images[1]],
    cost: { amount: 13000, notes: "private fixture cost" } };
  assert.equal((await call("save", sku, edited)).status, 200);
  assert.equal((await call("save", sku, edited)).status, 409);
  assert.equal((await call("adjust", sku, { delta: 1, reason: "Fixture received" })).status, 200);
  assert.equal((await call("adjust", sku, { delta: 1, reason: "Exceeds capacity" })).status, 400);
  assert.equal((await call("adjust", sku, { delta: -2, reason: "Negative inventory" })).status, 400);
  const current = await (await call("get", sku)).json();
  assert.equal(current.history.length, 1);
  assert.equal(current.cost.amount, 13000);
  assert.equal((await call("publish", sku, { revision: current.revision })).status, 200);
  const detail = await (await listing("/peridotstuds.html")).text();
  assert.match(detail, /\$810\.00/);
  assert.match(detail, /application\/ld\+json/);
  assert.match(detail, /&lt;script&gt;alert/);
  assert.match(detail, /data-store-sku="peridotstuds"\s+disabled>Purchase/);
  assert.doesNotMatch(detail, /private fixture cost|<script>alert/);
  for (const path of ["/shop.html","/atelier.html","/sitemap.xml"]) {
    assert.match(await (await listing(path)).text(), /peridotstuds\.html/);
  }
  assert.doesNotMatch(await (await listing("/botanicals.html")).text(), /peridotstuds\.html/);
  assert.equal((await image(key)).status, 200);
  assert.deepEqual(await (await removePhoto(key)).json(), { retained: true });
  const reservation = await db.query("select public.store_reserve('30000000-0000-4000-8000-000000000001',$1,1,81000)", [sku]);
  assert.ok(reservation.rows[0].store_reserve);
  assert.equal((await (await call("get", sku)).json()).reserved, 1);
  const estimate = (await (await valuation("Bearer a.b.c")).json()).find((row) => row.sku === sku);
  assert.equal(estimate.physical, 1);
  assert.equal(estimate.reserved, 1);
  assert.equal(estimate.available, 0);
  assert.equal(estimate.potential_retail, (await (await call("get", sku)).json()).unit_amount);
  assert.equal((await call("adjust", sku, { delta: 1, reason: "Already held" })).status, 400);
  assert.match(await (await listing("/peridotstuds.html")).text(), /data-store-sku="peridotstuds"\s+disabled/);
  assert.equal((await db.query("select reserved from public.store_checkout_catalog() where sku='peridotstuds'")).rows[0].reserved, true);
  await db.exec("update public.store_administrators set role = 'administrator'");
  const staff = await (await call("get", sku)).json();
  assert.equal(staff.cost, null);
  assert.equal((await call("save", sku, { ...edited, revision: staff.revision })).status, 403);
  assert.equal((await call("duplicate", sku, { sku: "copy", slug: "copy", name: "Draft copy" })).status, 200);
  const copy = await (await call("get", "copy")).json();
  assert.equal(copy.available, 0);
  assert.equal((await call("save", "copy", { ...copy, cost: undefined, images: [original.images[1]] })).status, 200);
  assert.equal((await call("publish", "copy", { revision: copy.revision + 1 })).status, 200);
  assert.match(await (await listing("/products/copy")).text(), /Draft copy/);
  assert.match(await (await listing("/sitemap.xml")).text(), /\/products\/copy/);
  assert.equal((await call("create", null, { sku: "new", slug: "new-product", name: "New jewelry", unit_amount: 10000 })).status, 200);
  assert.equal((await call("unpublish", sku, { revision: staff.revision })).status, 200);
  assert.equal((await listing("/peridotstuds.html")).status, 404);
  assert.equal((await image(key)).status, 404);
  assert.doesNotMatch(await (await listing("/sitemap.xml")).text(), /peridotstuds\.html/);
  assert.equal((await call("save", sku, { ...staff, cost: undefined, images: [original.images[1]], revision: staff.revision + 1 })).status, 200);
  assert.deepEqual(await (await removePhoto(key)).json(), { retained: false });
  assert.equal(uploaded.has(key), false);
  assert.equal((await call("archive", sku, { revision: staff.revision + 2 })).status, 200);
  assert.equal((await call("publish", sku, { revision: staff.revision + 3 })).status, 400);

  await db.exec("update public.store_products set available=1, active=true, one_of_a_kind=true where sku in ('majora','olea')");
  Object.assign(process.env, { STRIPE_SECRET_KEY: "rk_live_fixture", STRIPE_WEBHOOK_SECRET: "fixture-secret" });
  const bag = [{ sku: "majora", quantity: 1, expected: 28500 }, { sku: "olea", quantity: 1, expected: 32000 }];
  const id = (n) => "30000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const start = (n, items = bag) => checkout(request("/.netlify/functions/store-checkout", {
    method: "POST", headers: { origin: "https://store.example", "content-type": "application/json" },
    body: JSON.stringify({ attempt: id(n), items }),
  }), production);
  assert.equal((await start(10)).status, 503);
  process.env.CHECKOUT_ENABLED = "true";
  assert.equal((await start(11, [bag[0], { ...bag[1], expected: 1 }])).status, 400);
  assert.equal((await start(12, [bag[0], { ...bag[1], expected: 32100 }])).status, 409);
  assert.equal((await db.query("select available from public.store_products where sku='majora'")).rows[0].available, 1);
  stripeFailure = "invalid";
  assert.equal((await start(13)).status, 409);
  assert.equal((await db.query("select available from public.store_products where sku='majora'")).rows[0].available, 1);
  stripeFailure = "ambiguous";
  assert.equal((await start(14)).status, 503);
  assert.equal((await start(15)).status, 409);
  stripeFailure = "";
  assert.equal((await start(14)).status, 200);
  const created = stripeCreates;
  assert.equal((await start(14)).status, 200);
  assert.equal(stripeCreates, created);
  assert.equal((await (await call("get", "olea")).json()).reserved, 1);
  const deliver = (type, eventId, object) => {
    const raw = JSON.stringify({ id: eventId, type, livemode: true, created: 123, data: { object } });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", "fixture-secret").update(timestamp + "." + raw).digest("hex");
    return webhook(request("/.netlify/functions/stripe-webhook", {
      method: "POST", body: raw, headers: { "stripe-signature": "t=" + timestamp + ",v1=" + signature },
    }), production);
  };
  const checkoutSession = (n) => ({ id: "cs_fixture_" + stripeCreates, metadata: { store_order_id: id(n) },
    amount_total: 60500, currency: "usd" });
  const expired = { ...checkoutSession(14), status: "expired", payment_status: "unpaid" };
  assert.equal((await deliver("checkout.session.expired", "evt_expired", expired)).status, 200);
  assert.equal((await deliver("checkout.session.expired", "evt_expired", expired)).status, 200);
  await db.exec("insert into public.store_product_costs(sku,amount) values ('majora',12000)");
  assert.equal((await start(17)).status, 200);
  const paid = { ...checkoutSession(17), payment_status: "paid", payment_intent: "pi_fixture", customer_details: { email: "fixture@example.com", name: "Fixture" } };
  assert.equal((await deliver("checkout.session.completed", "evt_paid_wrong", { ...paid, amount_total: 1 })).status, 503);
  assert.equal((await deliver("checkout.session.completed", "evt_wrong_currency", { ...paid, currency: "eur" })).status, 503);
  assert.equal((await deliver("checkout.session.completed", "evt_unpaid", { ...paid, payment_status: "unpaid" })).status, 409);
  assert.equal((await db.query("select status from public.store_orders where id=$1", [id(17)])).rows[0].status, "reserved");
  assert.equal((await deliver("checkout.session.completed", "evt_paid", paid)).status, 200);
  assert.equal((await deliver("checkout.session.completed", "evt_paid", paid)).status, 200);
  assert.equal((await start(18)).status, 409);
  await db.exec("update public.store_product_costs set amount=15000 where sku='majora'");
  const snapshots = await db.query("select sku, recorded_unit_cost from public.store_order_cost_snapshots where order_id=$1 order by line_number", [id(17)]);
  assert.deepEqual(snapshots.rows, [
    { sku: "majora", recorded_unit_cost: 12000 }, { sku: "olea", recorded_unit_cost: null },
  ]);
  const order = (action, data = {}, authenticated = true, orderId = id(17)) => adminOrders(request("/.netlify/functions/admin-orders", {
    method: "POST", headers: authenticated ? { authorization: "Bearer a.b.c" } : {},
    body: JSON.stringify({ action, id: orderId, data }),
  }), production);
  assert.equal((await order("get", {}, false)).status, 401);
  method = "recovery";
  assert.equal((await order("get")).status, 403);
  method = "password";
  const detailOrder = await (await order("get")).json();
  assert.equal(detailOrder.amount_paid, 60500);
  await db.exec("update public.store_administrators set role='owner'");
  const financialResponse = await finance({ action: "report" });
  assert.equal(financialResponse.status, 200);
  const financials = await financialResponse.json();
  await db.exec("update public.store_administrators set role='administrator'");
  assert.equal(financials.payments, 60500);
  assert.equal(financials.units, 2);
  assert.equal(financials.tax, null);
  assert.equal(financials.net_merchandise, null);
  assert.equal(financials.products.find((row) => row.sku === "majora").cost, 12000);
  assert.equal(detailOrder.bag_items.length, 2);
  assert.equal((await (await order("list", { search: "fixture" })).json()).length, 1);
  Object.assign(process.env, { RERESEND_API_KEY: "fixture-resend", ORDER_EMAIL_FROM: "orders@example.com", ORDER_EMAIL_ENABLED: "true",
    RESEND_ORDER_TEMPLATE_ID: "published-fixture", ORDER_EMAIL_TEMPLATE_MAP: '{"paid":{"EXAMPLE_REFERENCE":"order_number"}}' });
  mailUnavailable = true;
  assert.equal((await orderMail(request("/"), production)).status, 200);
  assert.equal(sent, 0);
  assert.equal((await (await order("get")).json()).status, "paid");
  assert.equal((await orderMail(request("/"), production)).status, 200);
  assert.equal(mailKeys.length, 1);
  await db.exec("update public.store_order_mail set next_attempt_at = now() - interval '1 second' where sent_at is null");
  mailUnavailable = false;
  assert.equal((await orderMail(request("/"), production)).status, 200);
  assert.equal((await orderMail(request("/"), production)).status, 200);
  assert.equal(sent, 1);
  assert.deepEqual(mailKeys, ["paid-" + id(17), "paid-" + id(17)]);
  assert.equal(detailOrder.bag_items[0].collection, "botanicals");
  assert.equal((await order("update", { fulfillment: "shipped", carrier: "UPS", tracking: "fixture" })).status, 400);
  for (const fulfillment of ["processing", "ready_to_ship", "shipped", "delivered"]) {
    assert.equal((await order("update", { fulfillment, carrier: "UPS", tracking: "fixture",
      tracking_url: "https://www.ups.com/track?tracknum=fixture" })).status, 200);
  }
  assert.equal((await order("cancel", { confirmed: true })).status, 400);
  assert.equal((await deliver("refund.created", "evt_refund", {
    id: "re_fixture", amount: 28500, currency: "usd", status: "succeeded", payment_intent: "pi_fixture",
  })).status, 200);
  assert.equal((await (await order("get")).json()).refunds[0].amount, 28500);
  await db.exec("update public.store_administrators set role='owner'");
  const refunded = await (await finance({ action: "report" })).json();
  assert.equal(refunded.refunds, 28500);
  assert.equal(refunded.net_merchandise, null);
  assert.equal(refunded.units, 2);
  const todayOnly = await (await finance({ action: "report", start: "2026-12-04", end: "2026-12-04" })).json();
  assert.equal(todayOnly.refunds, 0);
  assert.equal(todayOnly.operating_usd, 1000);
  await db.exec("update public.store_administrators set role='administrator'");
  assert.equal((await db.query("select available from public.store_products where sku='majora'")).rows[0].available, 0);
  assert.equal((await db.query("select count(*)::int as count from public.store_order_mail")).rows[0].count, 3);

  await db.exec("update public.store_products set available=1, active=true, one_of_a_kind=true where sku='wisteria'");
  const attempts = [21, 22].map((n) => db.query("select public.store_reserve_bag($1,$2)", [
    id(n), [{ sku: "wisteria", quantity: 1, expected: 32000 }],
  ]));
  const results = await Promise.allSettled(attempts);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.find((result) => result.status === "rejected").reason.code, "P0002");
  assert.equal((await db.query("select available from public.store_products where sku='wisteria'")).rows[0].available, 0);
  assert.equal((await (await call("get", "wisteria")).json()).reserved, 1);
  assert.equal((await db.query("select reserved from public.store_checkout_catalog() where sku='wisteria'")).rows[0].reserved, true);
  assert.equal((await call("adjust", "wisteria", { delta: 1, reason: "Another unit" })).status, 400);
  const held = await db.query("select id from public.store_orders where sku='wisteria' and status='reserved'");
  const expiration = { id: "cs_wisteria_fixture", metadata: { store_order_id: held.rows[0].id },
    status: "expired", payment_status: "unpaid", amount_total: 32000, currency: "usd",
    customer_details: { email: "fixture@example.com" } };
  assert.equal((await deliver("checkout.session.expired", "evt_cancel_fixture", expiration)).status, 200);
  assert.equal((await deliver("checkout.session.expired", "evt_cancel_fixture", expiration)).status, 200);
  assert.equal((await db.query("select count(*)::int as n from public.store_order_mail where email_type='canceled'")).rows[0].n, 0);
  assert.equal((await order("cancel", { confirmed: false }, true, held.rows[0].id)).status, 400);
  assert.equal((await order("cancel", { confirmed: true, reason: "Requested", notes: "Private" }, true, held.rows[0].id)).status, 200);
  assert.equal((await order("cancel", { confirmed: true }, true, held.rows[0].id)).status, 200);
  const cancellation = await db.query("select payload from public.store_order_mail where id like 'canceled-%'");
  assert.equal(cancellation.rows.length, 1);
  assert.match(cancellation.rows[0].payload.text, /Requested/);
  assert.doesNotMatch(cancellation.rows[0].payload.text, /Private/);
  assert.equal(cancellation.rows[0].payload.template_version, 2);
  const mailAdmin = (authorization) => adminOrderMail(request("/.netlify/functions/admin-order-mail", {
    method: "POST", headers: authorization ? { authorization } : {}, body: JSON.stringify({ action: "list" }),
  }), production);
  assert.equal((await mailAdmin()).status, 401);
  assert.equal((await mailAdmin("Bearer a.b.c")).status, 403);
  assert.equal((await finance({ action: "list" })).status, 403);
  await db.exec("update public.store_administrators set role='owner'");
  const mailHistory = await (await mailAdmin("Bearer a.b.c")).json();
  assert.equal(mailHistory.templates.paid, "published-fixture");
  assert.equal(mailHistory.history.find((job) => job.email_type === "paid").resend_message_id, "fixture-email");
  assert.equal(mailHistory.history.find((job) => job.email_type === "paid").attempt_history.length, 2);

  Object.assign(process.env, { CHECKOUT_ENABLED: "false", OWNER_CHECKOUT_ENABLED: "true", OWNER_CHECKOUT_SKU: "majora",
    OWNER_CHECKOUT_PRICE_CENTS: "28500", OWNER_CHECKOUT_ATTEMPT: id(31) });
  await db.exec("update public.store_products set available=1 where sku='majora'");
  const controlled = (expected, authorization) => ownerCheckout(request("/.netlify/functions/owner-checkout", {
    method: "POST", headers: { origin: "https://store.example", "content-type": "application/json",
      ...(authorization ? { authorization } : {}) },
    body: JSON.stringify({ sku: "majora", expected }),
  }), production);
  assert.equal((await controlled(28500)).status, 401);
  assert.equal((await controlled(100, "Bearer a.b.c")).status, 409);
  await db.exec("update public.store_administrators set role='administrator'");
  assert.equal((await controlled(28500, "Bearer a.b.c")).status, 403);
  assert.equal((await finance({ action: "list" })).status, 403);
  await db.exec("update public.store_administrators set role='owner'");
  assert.equal((await start(32)).status, 503);
  const beforeControlled = stripeCreates;
  assert.equal((await controlled(28500, "Bearer a.b.c")).status, 200);
  assert.equal((await controlled(28500, "Bearer a.b.c")).status, 200);
  assert.equal(stripeCreates, beforeControlled + 1);
  assert.equal((await db.query("select available from public.store_products where sku='majora'")).rows[0].available, 0);
  const operations = (action, data = {}, authenticated = true) => adminProduction(request("/.netlify/functions/admin-production", {
    method: "POST", headers: authenticated ? { authorization: "Bearer a.b.c" } : {},
    body: JSON.stringify({ action, data }),
  }), production);
  assert.equal((await operations("overview", {}, false)).status, 401);
  await db.exec("update public.store_administrators set role='administrator'");
  assert.equal((await operations("overview")).status, 403);
  await db.exec("update public.store_administrators set role='owner'");
  const initialProduction = await (await operations("overview")).json();
  assert.deepEqual(initialProduction.orders, []);
  assert.equal(initialProduction.vendors.find((vendor) => vendor.preferred).name, "Dia-Co Jewelry");
  const vendor = await (await operations("vendor", { name: "Fixture Foundry", category: "manufacturer" })).json();
  assert.ok(vendor.id);
  assert.equal((await operations("vendor", { id: vendor.id, name: "Fixture Foundry", category: "manufacturer", lead_days: 12 })).status, 200);
  assert.equal((await call("create", null, {
    sku: "fixture-run", slug: "fixture-run", name: "Fixture Run", unit_amount: 11500,
  })).status, 200);
  const createdProduction = await operations("create", {
    vendor_id: vendor.id, collection: "atelier", items: [
      { sku: "fixture-run", design_name: "Fixture Run", quantity: 3 },
      { design_name: "Unpublished concept", quantity: 1 },
    ],
  });
  assert.equal(createdProduction.status, 200);
  const { id: productionId } = await createdProduction.json();
  const details = await (await operations("detail", { order_id: productionId })).json();
  assert.equal(details.items.length, 2);
  const receipt = {
    id: id(81), order_id: productionId, item_id: details.items[0].id, received: 2, accepted: 1, rejected: 1,
    acquisition_cost: 3500, currency: "USD", disposition: "repair_required", inspection: "One finish defect",
  };
  assert.equal((await operations("receive", receipt)).status, 400);
  assert.equal((await operations("status", {
    order_id: productionId, expected_status: "design_concept", status: "shipped", eta: "2027-02-01",
  })).status, 200);
  assert.equal((await (await operations("receive", receipt)).json()).duplicate, false);
  assert.equal((await (await operations("receive", receipt)).json()).duplicate, true);
  assert.equal((await operations("receive", { ...receipt, accepted: 2, rejected: 0 })).status, 400);
  assert.equal((await operations("receive", { ...receipt, id: id(82) })).status, 400);
  const secondReceipt = { ...receipt, id: id(83), received: 1, rejected: 0, disposition: "accepted" };
  assert.equal((await operations("receive", secondReceipt)).status, 200);
  const productAfterReceipt = await (await call("get", "fixture-run")).json();
  assert.equal(productAfterReceipt.active, false);
  assert.equal(productAfterReceipt.available, 2);
  assert.equal(productAfterReceipt.history.length, 2);
  const receiptDetail = await (await operations("detail", { order_id: productionId })).json();
  assert.equal(receiptDetail.receipts.length, 2);
  assert.equal(receiptDetail.receipts[0].acquisition_cost, 3500);
  const productionHistory = await (await operations("overview", { status: "internal_qc" })).json();
  assert.equal(productionHistory.orders.length, 1);
  assert.equal(productionHistory.history.filter((record) => record.event === "Production receipt inspected").length, 2);

});
