import { checkoutEnabled, database, isProduction, json } from "../lib/store.mjs";
import { photoSource } from "../lib/product-images.mjs";

export default async (request, context) => {
  if (request.method !== "GET") return json({}, 405);
  if (!isProduction(context)) return json({ enabled: false, products: [] });
  try {
    const products = await database("rpc/store_checkout_catalog", {});
    return json({
      enabled: checkoutEnabled(),
      products: products.map(({ sku, name, unit_amount, available, images, reserved }) => ({
        sku, name, unit_amount, available: available > 0, limit: Math.min(5, available),
        image: photoSource(images?.[0]?.key ?? ""),
        reserved,
      })),
    });
  } catch {
    return json({ enabled: false, products: [] }, 503);
  }
};
