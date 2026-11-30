export const photoKey = /^[0-9a-f-]{36}\.(webp|jpg|png)$/;
export const imageTypes = { webp: "image/webp", jpg: "image/jpeg", png: "image/png" };

export function photoSource(key) {
  if (photoKey.test(key)) return "/.netlify/functions/store-photo?key=" + key;
  if (/^\/assets\/[a-zA-Z0-9%_.()-]+\.(png|jpe?g)$/i.test(key)) return key;
  return "";
}

export async function storagePhoto(key, body, type) {
  if (!photoKey.test(key)) throw new Error("Invalid photo key");
  const origin = new URL(process.env.SUPABASE_URL);
  if (origin.protocol !== "https:" || !origin.hostname.endsWith(".supabase.co")) throw new Error("Invalid storage URL");
  const secret = process.env.SUPABASE_SECRET_KEY;
  const headers = { apikey: secret };
  if (secret?.startsWith("eyJ")) headers.authorization = "Bearer " + secret;
  if (body) {
    headers["content-type"] = type;
    headers["cache-control"] = "no-store";
  }
  const resource = body ? "object/" : "object/authenticated/";
  return fetch(new URL("/storage/v1/" + resource + "store-product-images/" + key, origin), {
    method: body ? "POST" : "GET", headers, body, redirect: "error", signal: AbortSignal.timeout(8000),
  });
}

export async function deleteStoragePhoto(key) {
  if (!photoKey.test(key)) throw new Error("Invalid photo key");
  const origin = new URL(process.env.SUPABASE_URL);
  if (origin.protocol !== "https:" || !origin.hostname.endsWith(".supabase.co")) throw new Error("Invalid storage URL");
  const secret = process.env.SUPABASE_SECRET_KEY;
  const headers = { apikey: secret, "content-type": "application/json" };
  if (secret?.startsWith("eyJ")) headers.authorization = "Bearer " + secret;
  return fetch(new URL("/storage/v1/object/store-product-images", origin), {
    method: "DELETE", headers, body: JSON.stringify({ prefixes: [key] }),
    redirect: "error", signal: AbortSignal.timeout(8000),
  });
}

export function imageResponse(response, key) {
  if (!response.ok) return new Response(null, { status: response.status === 404 ? 404 : 503 });
  return new Response(response.body, { headers: {
    "content-type": imageTypes[key.split(".").at(-1)], "cache-control": "no-store",
    "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox",
  } });
}
