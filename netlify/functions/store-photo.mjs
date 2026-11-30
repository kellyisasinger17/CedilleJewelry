import { imageResponse, photoKey, storagePhoto } from "../lib/product-images.mjs";
import { database, isProduction } from "../lib/store.mjs";

export default async (request, context) => {
  const key = new URL(request.url).searchParams.get("key");
  if (request.method !== "GET" || !isProduction(context) || process.env.DYNAMIC_STOREFRONT !== "true" || !photoKey.test(key ?? "")) {
    return new Response(null, { status: 404 });
  }
  try {
    const visible = await database("rpc/store_photo_public", { p_key: key });
    if (visible !== true) return new Response(null, { status: 404 });
    return imageResponse(await storagePhoto(key), key);
  } catch {
    return new Response(null, { status: 503 });
  }
};
