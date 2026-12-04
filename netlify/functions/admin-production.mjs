import { adminRpc } from "../lib/admin.mjs";
import { isProduction, json } from "../lib/store.mjs";

export const config = { rateLimit: { action: "rate_limit", windowLimit: 60, windowSize: 60, aggregateBy: ["ip"] } };

export default async (request, context) => {
  if (!isProduction(context)) return json({}, 404);
  if (request.method !== "POST") return json({}, 405);
  let input;
  try {
    const body = await request.text();
    if (body.length > 12000) return json({}, 413);
    input = JSON.parse(body);
  } catch {
    return json({}, 400);
  }
  const { action, data } = input ?? {};
  if (!["overview", "vendor", "create", "detail", "status", "receive"].includes(action)
      || data == null || typeof data !== "object" || Array.isArray(data)) return json({}, 400);
  const response = await adminRpc(request, "store_manage_production", { p_action: action, p_data: data });
  if (response.ok) return json(await response.json());
  if ([401, 403].includes(response.status)) return json({ error: "Owner access is required." }, response.status);
  if (response.status === 400 || response.status === 409) return json({ error: "Check the production details and refresh the order before retrying." }, 400);
  return json({ error: "Production records are temporarily unavailable." }, 503);
};
