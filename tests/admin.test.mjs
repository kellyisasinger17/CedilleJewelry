import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { database } from "../netlify/lib/store.mjs";
import adminAccess from "../netlify/functions/admin-access.mjs";

test("administrator allowlist grants active password sessions without a second factor", async (t) => {
  const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
  const db = new PGlite();
  t.after(() => db.close());
  const id = "10000000-0000-4000-8000-000000000001";
  const session = "20000000-0000-4000-8000-000000000001";
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz, created_at timestamptz default now());
    create table auth.mfa_factors(user_id uuid, factor_type text, status text);
    create function auth.jwt() returns jsonb language sql stable as
      'select current_setting(''request.jwt.claims'', true)::jsonb';
    create function auth.uid() returns uuid language sql stable as
      'select (auth.jwt()->>''sub'')::uuid';
    insert into auth.users values ('${id}');
    insert into auth.sessions(id,user_id) values ('${session}','${id}');
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/202611300002_admin_foundation.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/202612010001_admin_password_only.sql", import.meta.url), "utf8"));
  await db.exec("set role anon");
  await assert.rejects(db.query("select public.store_admin_access()"), /permission denied/);
  await db.exec("reset role");
  const lookup = async (aal, methods, sessionId = session) => {
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('request.jwt.claims', $1, false)", [
        JSON.stringify({ sub: id, session_id: sessionId, aal, amr: methods.map((method) => ({ method })) }),
      ]);
      return (await db.query("select public.store_admin_access() as access")).rows[0].access;
    } finally { await db.exec("reset role"); }
  };
  assert.equal((await lookup("aal1", ["password"])).member, false);
  await db.query("insert into public.store_administrators(user_id, role) values ($1, 'owner')", [id]);
  assert.deepEqual(await lookup("aal1", ["password"]), { member: true, password_session: true, role: "owner" });
  assert.deepEqual(await lookup("aal1", ["recovery"]), { member: true, password_session: false, role: null });
  assert.equal((await lookup("aal1", ["password", "recovery"])).role, null);
  assert.equal((await lookup("aal1", ["otp"])).role, null);
  assert.equal((await lookup("aal1", ["password"], "missing")).member, false);
  assert.equal((await lookup("aal2", ["password", "totp"])).role, "owner");
  await db.exec("update public.store_administrators set role = 'administrator'");
  assert.equal((await lookup("aal1", ["password"])).role, "administrator");
  await db.exec("update public.store_administrators set revoked_at = now()");
  assert.equal((await lookup("aal1", ["password"])).member, false);
  await db.exec("update public.store_administrators set revoked_at = null; update auth.sessions set created_at = now() - interval '13 hours'");
  assert.equal((await lookup("aal1", ["password"])).member, false);
  await db.exec("update public.store_administrators set role='owner'");
  await db.exec(await readFile(new URL("../supabase/migrations/202612040003_protect_final_owner.sql", import.meta.url), "utf8"));
  for (const sql of [
    "update public.store_administrators set role='administrator'",
    "update public.store_administrators set revoked_at=now()",
    "delete from public.store_administrators",
    "truncate public.store_administrators",
  ]) await assert.rejects(db.exec(sql), { code: "23514" });
  const alternate = "10000000-0000-4000-8000-000000000002";
  await db.query("insert into auth.users values ($1)", [alternate]);
  await db.query("insert into public.store_administrators(user_id,role) values ($1,'owner')", [alternate]);
  await db.query("update public.store_administrators set revoked_at=now() where user_id=$1", [id]);
  await assert.rejects(db.query("delete from public.store_administrators where user_id=$1", [alternate]), { code: "23514" });
  assert.equal((await db.query("select count(*)::int as total from public.store_administrators where role='owner' and revoked_at is null")).rows[0].total, 1);

});

test("Netlify access function limits context and forwards only public key plus user bearer", async (t) => {
  Object.assign(process.env, {
    SUPABASE_URL: "https://fixture.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
    SUPABASE_SECRET_KEY: "fixture-secret",
  });
  const context = { deploy: { context: "production", published: true } };
  const target = "https://store.example/.netlify/functions/admin-access";
  const credentials = { authorization: "Bearer a.b.c" };
  const fetchMock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.href, "https://fixture.supabase.co/rest/v1/rpc/store_admin_access");
    assert.equal(options.headers.authorization, credentials.authorization);
    assert.equal(options.headers.apikey, "sb_publishable_fixture");
    return Response.json({ member: false, role: null });
  });
  assert.equal((await adminAccess(new Request(target), { deploy: { context: "deploy-preview" } })).status, 404);
  assert.equal((await adminAccess(new Request(target, { headers: { authorization: "Bearer invalid" } }), context)).status, 401);
  const config = await adminAccess(new Request(target), context);
  assert.equal(config.headers.get("cache-control"), "no-store");
  assert.deepEqual(await config.json(), { url: "https://fixture.supabase.co", key: "sb_publishable_fixture" });
  assert.equal((await adminAccess(new Request(target, { headers: credentials }), context)).status, 403);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("database rejects unapproved service credential destinations before fetch", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected network request"); });
  for (const url of ["https://example.invalid", "https://fixture.supabase.co:444", "https://user@fixture.supabase.co"]) {
    process.env.SUPABASE_URL = url;
    await assert.rejects(database("rpc/store_checkout_catalog", {}), /Invalid database URL/);
  }
  assert.equal(mock.mock.callCount(), 0);
});
