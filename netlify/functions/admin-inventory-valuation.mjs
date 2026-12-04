import { adminRpc } from "../lib/admin.mjs";
import { isProduction, json } from "../lib/store.mjs";

export const config = { rateLimit: { action: "rate_limit", windowLimit: 60, windowSize: 60, aggregateBy: ["ip"] } };

export default async (request, context) => {
  if (!isProduction(context)) return json({}, 404);
  if (request.method !== "POST") return json({}, 405);
  const response = await adminRpc(request, "store_inventory_valuation");
  if (response.ok) return json(await response.json());
  if (response.status === 401 || response.status === 403) {
    return json({ error: "Owner access is required." }, response.status);
  }
  return json({ error: "Inventory valuation is temporarily unavailable." }, 503);
};
