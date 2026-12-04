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
  const { action, start, end, expense } = input ?? {};
  let response;
  if (action === "report" && [start, end].every((date) => date == null || /^\d{4}-\d{2}-\d{2}$/.test(date))) {
    response = await adminRpc(request, "store_financial_report", { p_start: start ?? null, p_end: end ?? null });
  } else if (action === "list" || (action === "add" && expense && typeof expense === "object")) {
    response = await adminRpc(request, "store_manage_expense", { p_action: action, p_data: expense ?? {} });
  } else return json({}, 400);
  if (response.ok) return json(await response.json());
  if ([401, 403].includes(response.status)) return json({ error: "Owner access is required." }, response.status);
  if (response.status === 400 || response.status === 409) return json({ error: "Check your dates or expense details." }, 400);
  return json({ error: "Financial records are temporarily unavailable." }, 503);
};
