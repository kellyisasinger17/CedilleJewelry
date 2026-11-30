import { json } from "./store.mjs";

export async function adminRpc(request, name, data = {}) {
  const token = request.headers.get("authorization");
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(token ?? "")) return json({}, 401);
  try {
    const url = new URL(process.env.SUPABASE_URL);
    const key = process.env.SUPABASE_PUBLISHABLE_KEY;
    if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co") || !key?.startsWith("sb_publishable_")) {
      return json({}, 503);
    }
    return await fetch(new URL("/rest/v1/rpc/" + name, url), {
      method: "POST",
      headers: { apikey: key, authorization: token, "content-type": "application/json" },
      body: JSON.stringify(data), redirect: "error", signal: AbortSignal.timeout(8000),
    });
  } catch {
    return json({}, 503);
  }
}
