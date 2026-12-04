import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

test("admin product editor can preview, save and publish the Peridot fixture", {
  skip: !process.env.HAPPY_DOM_MODULE && "Set HAPPY_DOM_MODULE to run the optional DOM fixture",
}, async () => {
  const { Window } = await import(process.env.HAPPY_DOM_MODULE);
  const window = new Window({ url: "https://store.example/admin" });
  try {
    const document = window.document;
    const html = await readFile(new URL("../admin-shell.html", import.meta.url), "utf8");
    document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1];
    const script = await readFile(new URL("../js/admin-products.js", import.meta.url), "utf8");
    const product = {
      sku: "peridotstuds", slug: "peridotstuds", name: "Natural Peridot Stud Earrings", unit_amount: 79500,
      one_of_a_kind: true, low_stock: 0, available: 0, reserved: 0, collection: "atelier", active: false,
      description: "Existing Peridot copy", specifications: "Metal: 10K yellow gold", seo_title: "", seo_description: "",
      images: [{ key: "/assets/Peridot%201%20%281%29.jpg", alt: "Peridot earrings" }], history: [], revision: 0,
    };
    const fetch = async (url, options) => {
      assert.equal(url, "/.netlify/functions/admin-products");
      assert.equal(options.headers.authorization, "Bearer fixture");
      const { action, data } = JSON.parse(options.body);
      if (action === "list") return Response.json({ products: [product], collections: [{ slug: "atelier", name: "The Atelier" }] });
      if (action === "get") return Response.json(product);
      assert.equal(data.revision, product.revision++);
      if (action === "save") Object.assign(product, { ...data, revision: product.revision });
      if (action === "publish") product.active = true;
      return Response.json({ sku: product.sku });
    };
    const calculator = await readFile(new URL("../js/admin-profitability.js", import.meta.url), "utf8");
    runInNewContext(calculator, { window, document, FormData: window.FormData });
    runInNewContext(script, { window, document, FormData: window.FormData, fetch, confirm: () => true });
    await window.startProductAdmin({ auth: { getSession: async () => ({ data: { session: { access_token: "fixture" } } }) } }, "administrator");
    const get = (id) => document.getElementById("product-" + id);
    const waitFor = async (predicate) => {
      for (let attempt = 0; attempt < 50 && !predicate(); attempt++) await new Promise(setImmediate);
      assert.ok(predicate(), get("error").textContent);
    };
    const first = get("list").querySelector("button");
    assert.ok(first, get("error").textContent);
    first.click();
    await waitFor(() => !get("editor").hidden);
    const description = get("form").querySelector('[name="description"]');
    description.value = "Revised Peridot description";
    description.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(get("publish").disabled, true);
    assert.equal(get("cost").hidden, true);
    assert.equal(get("profitability").hidden, true);
    get("preview-button").click();
    assert.match(get("preview-content").textContent, /Revised Peridot description/);
    get("preview-close").click();
    const submitter = get("form").querySelector('button[type="submit"]');
    get("form").dispatchEvent(new window.SubmitEvent("submit", { cancelable: true, submitter }));
    await waitFor(() => get("status").textContent === "Product changes saved.");
    assert.equal(product.description, "Revised Peridot description");
    get("publish").click();
    await waitFor(() => get("status").textContent === "Product published.");
    assert.match(get("list").textContent, /Published/);

    window.resetProductProfitability(110);
    const scenario = get("profitability-form");
    for (const [name, value] of Object.entries({
      manufacturing: 30, gemstones: 5, inbound: 10, quantity: 2, cad: 20,
      packaging: 2, shipping: 5, tax: 10, feeRate: 2, feeFixed: 0.30, giving: 5, target: 20,
    })) scenario.elements[name].value = value;
    scenario.dispatchEvent(new window.SubmitEvent("submit", { cancelable: true }));
    const values = [...get("profitability-result").querySelectorAll("dd")].map((item) => item.textContent);
    assert.deepEqual(values.slice(0, 8), ["$100.00", "$50.00", "$10.00", "$50.00", "50%", "$2.50", "$35.50", "35.5%"]);
    assert.deepEqual(values.slice(9), ["$67.93", "$86.58", "1"]);
    assert.equal(product.unit_amount, 79500);
  } finally {
    await window.happyDOM.close();
  }
});
