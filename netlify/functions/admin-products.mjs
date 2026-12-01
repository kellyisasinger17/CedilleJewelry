import { randomUUID } from "node:crypto";
import { adminRpc } from "../lib/admin.mjs";
import { deleteStoragePhoto, imageResponse, photoKey, storagePhoto } from "../lib/product-images.mjs";
import { isProduction, json } from "../lib/store.mjs";

export const config = { rateLimit: { action: "rate_limit", windowLimit: 90, windowSize: 60, aggregateBy: ["ip"] } };

function imageExtension(bytes, type) {
  if (bytes.length < 20) return null;
  if (type === "image/webp" && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (type === "image/jpeg" && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return "jpg";
  if (type === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  return null;
}

export default async (request, context) => {
  if (!isProduction(context)) return json({}, 404);
  const photo = new URL(request.url).searchParams.get("photo");
  if (photo !== null) {
    const authorization = await adminRpc(request, "store_admin_access");
    if (!authorization.ok) return json({}, authorization.status);
    if (!(await authorization.json()).role) return json({}, 403);
    try {
      if (request.method === "GET" && photoKey.test(photo)) return imageResponse(await storagePhoto(photo), photo);
      if (request.method === "DELETE" && photoKey.test(photo)) {
        const result = await adminRpc(request, "store_retire_photo", { p_key: photo });
        if (!result.ok) return json({}, result.status);
        if (await result.json() !== true) return json({ retained: true });
        const removed = await deleteStoragePhoto(photo);
        return removed.ok ? json({ retained: false }) : json({ error: "The unlinked photo could not be deleted from storage." }, 503);
      }
      if (request.method !== "POST" || photo !== "new") return json({}, 400);
      const bytes = Buffer.from(await request.arrayBuffer());
      if (bytes.length > 2097152) return json({ error: "Photos must be 2 MB or smaller." }, 413);
      const type = request.headers.get("content-type");
      const ext = imageExtension(bytes, type);
      if (!ext) return json({ error: "Choose a valid JPEG, PNG, or WebP image." }, 415);
      const key = randomUUID() + "." + ext;
      const stored = await storagePhoto(key, bytes, type);
      return stored.ok ? json({ key }, 201) : json({ error: "The photo could not be saved." }, 503);
    } catch {
      return json({ error: "Photo storage is unavailable." }, 503);
    }
  }
  if (request.method !== "POST") return json({}, 405);
  let input;
  try {
    const body = await request.text();
    if (body.length > 50000) return json({}, 413);
    input = JSON.parse(body);
  } catch {
    return json({}, 400);
  }
  const { action, sku, data } = input ?? {};
  if (!["list","get","create","duplicate","save","adjust","publish","unpublish","archive"].includes(action)
    || (sku != null && (typeof sku !== "string" || !/^[a-z0-9-]{1,40}$/.test(sku)))) return json({}, 400);
  const response = await adminRpc(request, "store_manage_product", { p_action: action, p_sku: sku ?? null, p_data: data ?? {} });
  if (response.ok) return json(await response.json());
  const detail = await response.json().catch(() => ({}));
  if (detail.code === "40001") return json({ error: "This product changed. Reopen it before saving." }, 409);
  if (detail.code === "23505") return json({ error: "That SKU or URL slug is already in use." }, 409);
  if (detail.code === "P0002") return json({ error: "Product not found." }, 404);
  if (response.status === 403 || response.status === 401) return json({ error: "An authorized administrator password session is required." }, response.status);
  if (response.status === 400) return json({ error: "Check the product details, photo alt text, and stock limits. Publication requires a description and photo." }, 400);
  return json({ error: "The product service is temporarily unavailable." }, 503);
};
