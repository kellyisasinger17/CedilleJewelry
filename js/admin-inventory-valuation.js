window.startInventoryValuation = async (client) => {
  "use strict";
  const status = document.getElementById("valuation-status");
  const body = document.getElementById("valuation-list");
  const table = document.getElementById("valuation-table");
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const money = (cents) => cents == null ? "Cost pending" : usd.format(cents / 100);
  status.textContent = "Loading inventory…";
  try {
    const { data: { session } } = await client.auth.getSession();
    if (!session) throw new Error("Your session ended. Please sign in again.");
    const response = await fetch("/.netlify/functions/admin-inventory-valuation", {
      method: "POST", headers: { authorization: "Bearer " + session.access_token },
    });
    if (!response.ok) throw new Error("Inventory valuation could not be loaded.");
    const products = await response.json();
    body.replaceChildren(...products.map((product) => {
      const row = document.createElement("tr");
      for (const value of [
        product.name, product.sku, product.collection ?? "Unassigned", product.physical,
        product.reserved, product.available, money(product.unit_cost), money(product.stock_cost),
        money(product.potential_retail),
      ]) row.insertCell().textContent = value;
      return row;
    }));
    table.hidden = !products.length;
    status.textContent = products.length ? "" : "No physical inventory to value.";
  } catch (failure) {
    status.textContent = failure.message;
  }
};
