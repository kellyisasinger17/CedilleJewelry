import { adminRpc } from "../lib/admin.mjs";
import { isProduction, json } from "../lib/store.mjs";

export const config = { rateLimit: { action: "rate_limit", windowLimit: 60, windowSize: 60, aggregateBy: ["ip"] } };

export default async (request, context) => {
  if (!isProduction(context)) return json({}, 404);
  if (request.method !== "POST") return json({}, 405);
  let input;
  try {
    const body = await request.text();
    if (body.length > 10000) return json({}, 413);
    input = JSON.parse(body);
  } catch { return json({}, 400); }
  const { action, id, data } = input ?? {};
  if (!["list", "export", "metrics", "get", "update", "cancel"].includes(action)
    || (["get", "update", "cancel"].includes(action) && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id ?? ""))) return json({}, 400);
  const response = await adminRpc(request, "store_manage_order", { p_action: action, p_id: id ?? null, p_data: data ?? {} });
  if (response.ok) return json(await response.json());
  const detail = await response.json().catch(() => ({}));
  if (detail.code === "P0002") return json({ error: "Order not found or payment is incomplete." }, 404);
  if (response.status === 401 || response.status === 403) return json({ error: "Administrator access is required." }, response.status);
  if (response.status === 400) return json({ error: "Check your order details and try again." }, 400);
  return json({ error: "Orders are temporarily unavailable." }, 503);
};
