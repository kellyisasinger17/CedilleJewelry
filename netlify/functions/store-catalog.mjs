import { checkoutEnabled, database, isProduction, json } from "../lib/store.mjs";

export default async (request, context) => {
  if (request.method !== "GET") return json({}, 405);
  if (!isProduction(context)) return json({ enabled: false, products: [] });
  try {
    const products = await database("store_products?active=eq.true&select=sku,unit_amount,available");
    return json({
      enabled: checkoutEnabled(),
      products: products.map(({ sku, unit_amount, available }) => ({ sku, unit_amount, available: available > 0 })),
    });
  } catch {
    return json({ enabled: false, products: [] }, 503);
  }
};
