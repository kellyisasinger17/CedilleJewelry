import { isProduction, json } from "../lib/store.mjs";

export const config = {
  rateLimit: { action: "rate_limit", windowLimit: 40, windowSize: 60, aggregateBy: ["ip"] },
};

export default async (request, context) => {
  if (request.method !== "GET") return json({}, 405);
  if (!isProduction(context)) return json({}, 404);
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const headers = { "x-robots-tag": "noindex", "cache-control": "no-store" };
  let url;
  try {
    url = new URL(process.env.SUPABASE_URL);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co") || !key?.startsWith("sb_publishable_")) {
      throw new Error("Admin Auth configuration unavailable");
    }
  } catch {
    return json({ code: "auth_config_unavailable" }, 503);
  }
  const authorization = request.headers.get("authorization");
  if (!authorization) return Response.json({ url: url.origin, key }, { headers });
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(authorization)) return json({}, 401);
  try {
    const response = await fetch(new URL("/rest/v1/rpc/store_admin_access", url), {
      method: "POST", headers: { apikey: key, authorization, "content-type": "application/json" },
      body: "{}", redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (response.status === 401 || response.status === 403) return json({}, response.status);
    if (!response.ok) {
      const { code } = await response.json().catch(() => ({}));
      return json({ code: code === "PGRST202" ? "admin_schema_unavailable" : "admin_access_unavailable" }, 503);
    }
    const access = await response.json();
    if (!access.member) return json({}, 403);
    return Response.json(access, { headers });
  } catch {
    return json({}, 503);
  }
};
