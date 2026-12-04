window.startFinanceAdmin = async (client, section) => {
  "use strict";
  const get = (id) => document.getElementById(id);
  const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const money = (cents) => cents == null ? "Pending" : new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD",
  }).format(cents / 100);

  async function request(input) {
    const { data: { session } } = await client.auth.getSession();
    if (!session) throw new Error("Sign in again to access financial records.");
    const response = await fetch("/.netlify/functions/admin-finance", {
      method: "POST",
      headers: { authorization: "Bearer " + session.access_token, "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Financial records could not be loaded.");
    return data;
  }

  function easternToday() {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric",
    }).formatToParts(new Date());
    const part = (name) => Number(parts.find(({ type }) => type === name).value);
    return new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
  }
  const dateString = (date) => date.toISOString().slice(0, 10);

  if (section === "expenses") {
    const form = get("expense-form");
    const status = get("expense-status");
    form.elements.expense_date.value = dateString(easternToday());
    const refresh = async () => {
      const expenses = await request({ action: "list" });
      get("expense-list").replaceChildren(...expenses.map((expense) =>
        element("li", [expense.expense_date, expense.vendor, expense.description, expense.category,
          expense.treatment, expense.currency === "USD" ? money(expense.amount) : expense.currency + " " + expense.amount + " minor units",
          expense.payment_method, expense.sku, expense.included_in_cost ? "Included in product cost" : "", expense.notes]
          .filter(Boolean).join(" · "))));
      if (!expenses.length) get("expense-list").append(element("li", "No expenses recorded."));
    };
    let attempt;
    form.addEventListener("input", () => { attempt = undefined; });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector("button");
      if (button.disabled) return;
      button.disabled = true;
      status.textContent = "Saving expense…";
      const data = Object.fromEntries(new FormData(form));
      data.amount = Number(data.amount);
      data.included_in_cost = data.included_in_cost === "on";
      data.id = attempt ??= crypto.randomUUID();
      try {
        await request({ action: "add", expense: data });
        attempt = undefined;
        form.reset();
        form.elements.expense_date.value = dateString(easternToday());
        status.textContent = "Expense recorded.";
        try { await refresh(); } catch { status.textContent = "Expense recorded. Reload to refresh the list."; }
      } catch (error) {
        status.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });
    try { await refresh(); } catch (error) { status.textContent = error.message; }
    return;
  }

  const form = get("finance-dates");
  const status = get("finance-status");
  const table = get("finance-products");
  const filter = get("finance-filter");
  const sort = get("finance-sort");
  const exportButton = get("finance-export");
  const sales = section === "sales";
  get("finance-sales").hidden = !sales;
  get("finance-trend").hidden = sales;
  let products = [];
  let visible = [];

  function renderProducts() {
    const term = filter.value.trim().toLowerCase();
    const key = sort.value;
    visible = products.filter((row) => [row.name, row.sku, row.collection].join(" ").toLowerCase().includes(term))
      .sort((a, b) => key === "sku" ? a.sku.localeCompare(b.sku) : b[key] - a[key]);
    table.replaceChildren(...visible.map((product) => {
      const row = document.createElement("tr");
      for (const value of [product.name, product.sku, product.collection ?? "Unassigned", product.units,
        money(product.listed_sales), money(product.cost)]) row.insertCell().textContent = value;
      return row;
    }));
    exportButton.disabled = !visible.length;
  }

  filter.addEventListener("input", renderProducts);
  sort.addEventListener("change", renderProducts);
  exportButton.addEventListener("click", () => {
    const cell = (value) => {
      let text = String(value ?? "");
      if (/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text) && typeof value === "string") text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    };
    const rows = [["Product", "SKU", "Collection", "Units", "Listed sales (USD cents)", "Recorded cost (USD cents)"],
      ...visible.map((row) => [row.name, row.sku, row.collection, row.units, row.listed_sales, row.cost])];
    const url = URL.createObjectURL(new Blob([rows.map((row) => row.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "cedille-sales.csv" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  function setDates() {
    const period = form.elements.period.value;
    const { start, end } = form.elements;
    start.disabled = end.disabled = period !== "custom";
    if (period === "custom") return;
    const today = easternToday();
    const year = today.getUTCFullYear();
    const month = today.getUTCMonth();
    const day = today.getUTCDate();
    const ranges = {
      today,
      week: new Date(Date.UTC(year, month, day - 6)),
      month: new Date(Date.UTC(year, month, 1)),
      last: new Date(Date.UTC(year, month - 1, 1)),
      quarter: new Date(Date.UTC(year, Math.floor(month / 3) * 3, 1)),
      year: new Date(Date.UTC(year, 0, 1)),
    };
    start.value = period === "all" ? "" : dateString(ranges[period]);
    end.value = period === "all" ? "" : dateString(period === "last" ? new Date(Date.UTC(year, month, 0)) : today);
  }

  async function report() {
    const button = form.querySelector("button");
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "Loading financial records…";
    products = [];
    renderProducts();
    get("finance-totals").replaceChildren();
    get("finance-days").replaceChildren();
    try {
      const data = await request({ action: "report", start: form.elements.start.value || null, end: form.elements.end.value || null });
      const margin = data.gross_profit != null && data.net_merchandise > 0
        ? (100 * data.gross_profit / data.net_merchandise).toFixed(1) + "%" : "Pending";
      const totals = [
        ["Gross merchandise sales", money(data.gross_merchandise)], ["Discounts", money(data.discounts)],
        ["Customer refunds, including any refunded tax or shipping", money(data.refunds)],
        ["Net merchandise revenue", money(data.net_merchandise)], ["Sales tax", money(data.tax)],
        ["Shipping revenue", money(data.shipping)], ["Customer payments", money(data.payments)],
        ["Recorded cost of goods sold", money(data.cost)], ["Gross profit", money(data.gross_profit)],
        ["Gross profit margin", margin], ["Recorded operating expenses in USD", money(data.operating_usd)],
        ["Operating expenses in other currencies", data.operating_other_currency],
        ["Average customer payment", money(data.orders ? (data.payments == null ? null : data.payments / data.orders) : 0)],
        ["Units sold", data.units],
      ];
      if (!sales) get("finance-totals").replaceChildren(...totals.flatMap(([label, value]) => [element("dt", label), element("dd", value)]));
      const maximum = Math.max(1, ...data.days.map(({ units }) => units));
      get("finance-days").replaceChildren(...data.days.map(({ sale_day, units }) => {
        const item = element("li", sale_day + " · " + units + " units ");
        const meter = Object.assign(document.createElement("meter"), { min: 0, max: maximum, value: units });
        meter.setAttribute("aria-label", "Units sold on " + sale_day);
        item.append(meter);
        return item;
      }));
      products = data.products;
      renderProducts();
      status.textContent = data.orders ? (data.undated_orders ? data.undated_orders + " older orders have no confirmed payment date." : "")
        : "No paid orders in this date range.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }

  form.elements.period.addEventListener("change", setDates);
  form.addEventListener("submit", (event) => { event.preventDefault(); void report(); });
  setDates();
  await report();
};
