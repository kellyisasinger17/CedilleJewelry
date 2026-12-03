import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

test("packing slip uses the order snapshot and excludes prices and private notes", {
  skip: !process.env.HAPPY_DOM_MODULE && "Set HAPPY_DOM_MODULE to run the DOM fixture",
}, async () => {
  const { Window } = await import(process.env.HAPPY_DOM_MODULE);
  const window = new Window({ url: "https://store.example/admin?section=orders" });
  try {
    const html = await readFile(new URL("../admin-shell.html", import.meta.url), "utf8");
    window.document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1];
    const js = await readFile(new URL("../js/admin-orders.js", import.meta.url), "utf8");
    const order = { id: "fixture-order-1", created_at: "2026-12-03T12:00:00Z", status: "paid", fulfillment: "processing",
      delivery: { email: "fixture@example.com", shipping: { name: "Fixture Customer", address: { line1: "12 Example Way" } } },
      amount_paid: 99500, bag_items: [{ name: "Fixture Earrings", quantity: 2, unit_amount: 49750, specifications: "Metal: 10k gold" }],
      admin_notes: "PRIVATE NOTE", refunds: [], history: [] };
    let printCount = 0;
    window.print = () => { printCount++; };
    runInNewContext(js, {
      window, document: window.document,
      fetch: async (_url, options) => {
        const { action } = JSON.parse(options.body);
        return Response.json(action === "metrics" ? { total: 1 } : action === "list" ? [order] : order);
      },
    });
    await window.startOrderAdmin({ auth: { getSession: async () => ({ data: { session: { access_token: "fixture" } } }) } });
    window.document.querySelector("#orders-list button").click();
    await new Promise(setImmediate);
    window.document.getElementById("orders-print").click();
    const slip = window.document.getElementById("packing-slip");
    if (!printCount) slip.querySelector("img").dispatchEvent(new window.Event("load"));
    assert.equal(printCount, 1);
    assert.match(slip.textContent, /Fixture Customer.*12 Example Way/s);
    assert.match(slip.textContent, /2 × Fixture Earrings.*10k gold/s);
    assert.match(slip.textContent, /Shay/);
    assert.doesNotMatch(slip.textContent, /PRIVATE NOTE|\$|99500|fixture@example/);
  } finally { await window.happyDOM.close(); }
});
