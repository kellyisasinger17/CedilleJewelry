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
        window, document: window.document, localStorage: window.localStorage, location: window.location, URL, URLSearchParams,
        fetch: async () => Response.json({ enabled: false, products: [
          { sku: "olea", name: "Olea", unit_amount: 32000, available: true, limit: 2, image: "/assets/art-nouveau-background-mobile.jpg" },
        ] }),
      });
      await new Promise(setImmediate);
    };
    window.document.body.innerHTML = '<p class="product-price">$300</p><button class="product-preorder" disabled>Purchase</button>';
    await run();
    const add = window.document.querySelector("button");
    assert.equal(add.disabled, true);
    assert.equal(add.textContent, "Purchase");
    window.document.querySelector(".product-checkout-options button").click();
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

test("product buttons preserve labels and reuse one attempt after a checkout error", {
  skip: !process.env.HAPPY_DOM_MODULE && "Set HAPPY_DOM_MODULE to run the DOM fixture",
}, async () => {
  const { Window } = await import(process.env.HAPPY_DOM_MODULE);
  const window = new Window({ url: "https://store.example/products/future-design" });
  try {
    const script = await readFile(new URL("../js/shopping-bag.js", import.meta.url), "utf8");
    window.document.body.innerHTML = '<p class="product-price"></p><button class="product-preorder" data-store-sku="future-sku" disabled>Pre-Order</button>';
    const posts = [];
    let destination;
    const checkoutUrl = "https://checkout.stripe.com/c/pay/fixture";
    runInNewContext(script, {
      window, document: window.document, localStorage: window.localStorage, sessionStorage: window.sessionStorage,
      location: { assign: (url) => { destination = url; } }, URL, crypto,
      fetch: async (_url, options) => {
        if (!options) return Response.json({ enabled: true, products: [{ sku: "future-sku", available: true, limit: 2, unit_amount: 28500 }] });
        posts.push(JSON.parse(options.body));
        return posts.length === 1 ? Response.json({ error: "Retry." }, { status: 503 }) : Response.json({ url: checkoutUrl });
      },
    });
    await new Promise(setImmediate);
    const button = window.document.querySelector("button");
    assert.equal(button.textContent, "Pre-Order");
    window.document.querySelector(".product-checkout-options select").value = "2";
    button.click();
    assert.equal(button.textContent, "Preparing your checkout...");
    assert.equal(button.disabled, true);
    button.click();
    await new Promise(setImmediate);
    assert.equal(posts.length, 1);
    assert.equal(button.textContent, "Pre-Order");
    assert.equal(button.disabled, false);
    button.click();
    await new Promise(setImmediate);
    assert.deepEqual(posts[0], posts[1]);
    assert.deepEqual(posts[0].items, [{ sku: "future-sku", quantity: 2, expected: 28500 }]);
    assert.equal(destination, checkoutUrl);
  } finally { await window.happyDOM.close(); }
});
