import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

test("shopping bag persists, reprices, changes quantity, and respects the checkout gate", {
  skip: !process.env.HAPPY_DOM_MODULE && "Set HAPPY_DOM_MODULE to run the DOM fixture",
}, async () => {
  const { Window } = await import(process.env.HAPPY_DOM_MODULE);
  const window = new Window({ url: "https://store.example/olea.html", width: 390, height: 844 });
  try {
    const script = await readFile(new URL("../js/shopping-bag.js", import.meta.url), "utf8");
    const run = async () => {
      runInNewContext(script, {
        document: window.document, localStorage: window.localStorage, location: window.location, URL,
        fetch: async () => Response.json({ enabled: false, products: [
          { sku: "olea", name: "Olea", unit_amount: 32000, available: true, limit: 2, image: "/assets/art-nouveau-background-mobile.jpg" },
        ] }),
      });
      await new Promise(setImmediate);
    };
    window.document.body.innerHTML = '<p class="product-price">$300</p><button class="product-preorder" disabled>Purchase</button>';
    await run();
    const add = window.document.querySelector("button");
    assert.equal(add.disabled, false);
    assert.equal(add.textContent, "Add to bag");
    add.click();
    assert.equal(JSON.parse(window.localStorage.getItem("cedille-shopping-bag")).items[0].quantity, 1);
    const bagHtml = await readFile(new URL("../bag.html", import.meta.url), "utf8");
    window.document.body.innerHTML = bagHtml.match(/<main[\s\S]*?<\/main>/)[0];
    await run();
    const get = (id) => window.document.getElementById("bag-" + id);
    assert.equal(get("checkout").disabled, true);
    assert.equal(get("total").textContent, "$320.00");
    const quantity = get("items").querySelector("select");
    assert.equal(quantity.getAttribute("aria-label"), "Quantity for Olea");
    quantity.value = "2";
    quantity.dispatchEvent(new window.Event("change"));
    assert.equal(get("subtotal").textContent, "$640.00");
    get("items").querySelector("button").click();
    assert.equal(get("status").textContent, "Your bag is empty.");
    assert.equal(JSON.parse(window.localStorage.getItem("cedille-shopping-bag")).items.length, 0);
  } finally { await window.happyDOM.close(); }
});
