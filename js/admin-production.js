window.startProductionAdmin = async (client) => {
  "use strict";
  const get = (name) => document.getElementById("production-" + name);
  const report = get("status");
  const filters = get("filters");
  const vendorForm = get("vendor");
  const vendorSelect = get("vendor-select");
  const create = get("create");
  const update = get("update");
  const receive = get("receive");
  const statuses = [
    ["design_concept","Design concept"], ["quote_requested","Quote requested"], ["quote_received","Quote received"],
    ["cad_development","CAD development"], ["cad_revision_requested","CAD revision requested"], ["cad_approved","CAD approved"],
    ["awaiting_deposit","Awaiting deposit"], ["approved_for_production","Approved for production"],
    ["in_production","In production"], ["manufacturer_qc","Manufacturer quality control"], ["ready_to_ship","Ready to ship"],
    ["shipped","Shipped by manufacturer"], ["received","Received"], ["internal_qc","Internal quality control"],
    ["completed","Completed"], ["on_hold","On hold"], ["canceled","Canceled"],
  ];
  const labels = Object.fromEntries(statuses);
  let vendors = [];
  let order;
  let receiptId;
  let busy = false;
  const values = (form) => Object.fromEntries(new FormData(form));
  const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const option = ([value, label]) => Object.assign(element("option", label), { value });
  const items = (container, entries, empty) =>
    container.replaceChildren(...(entries.length ? entries : [element("li", empty)]));

  async function api(action, data = {}) {
    const { data: { session } } = await client.auth.getSession();
    if (!session) throw new Error("Sign in again to access production records.");
    const response = await fetch("/.netlify/functions/admin-production", {
      method: "POST",
      headers: { authorization: "Bearer " + session.access_token, "content-type": "application/json" },
      body: JSON.stringify({ action, data }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The production request could not be completed.");
    return result;
  }

  async function run(task, control) {
    if (busy) return;
    busy = true;
    if (control) control.disabled = true;
    report.textContent = "Working…";
    try { report.textContent = await task() || ""; }
    catch (error) { report.textContent = error.message; }
    finally {
      if (control) control.disabled = false;
      busy = false;
    }
  }

  function submit(form, task) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void run(task, event.submitter);
    });
  }

  function setOptions(select, options, fallback = "") {
    const previous = select.value;
    select.replaceChildren(...options.map(option));
    select.value = options.some(([value]) => String(value) === previous) ? previous : fallback;
  }

  function showVendor() {
    vendorForm.reset();
    const vendor = vendors.find(({ id }) => id === vendorSelect.value);
    if (!vendor) return;
    for (const field of vendorForm.elements) {
      if (!field.name) continue;
      if (field.type === "checkbox") field.checked = Boolean(vendor[field.name]);
      else field.value = vendor[field.name] ?? "";
    }
  }

  async function refresh() {
    const filtersData = Object.fromEntries(Object.entries(values(filters)).filter(([, value]) => value));
    const data = await api("overview", filtersData);
    vendors = data.vendors;
    const manufacturers = vendors.filter(({ category }) => category === "manufacturer");
    setOptions(filters.elements.vendor_id, [["", "All manufacturers"], ...manufacturers.map(({ id, name }) => [id, name])]);
    setOptions(create.elements.vendor_id, [["", "Select manufacturer"], ...manufacturers.filter(({ active }) => active).map(({ id, name }) => [id, name])]);
    setOptions(vendorSelect, [["", "New vendor"], ...vendors.map(({ id, name }) => [id, name])]);
    items(get("orders"), data.orders.map((record) => {
      const row = element("li", "");
      const button = Object.assign(element("button", "Production order " + record.id), { type: "button" });
      button.addEventListener("click", () => { void run(() => open(record.id), button); });
      row.append(button, " · " + [record.manufacturer, labels[record.status], record.eta, record.overdue ? "Overdue" : ""].filter(Boolean).join(" · "));
      return row;
    }), "No matching production orders.");
    items(get("low-stock"), data.low_stock.map((record) => {
      const row = element("li", record.name + " (" + record.sku + ") · " + record.available + " available ");
      const draft = Object.assign(element("button", "Add to internal reorder"), { type: "button" });
      draft.setAttribute("aria-label", "Add " + record.name + " to internal reorder");
      draft.addEventListener("click", () => {
        const list = get("lines");
        let line = list.lastElementChild;
        if (line.querySelector('[name="design_name"]').value || line.querySelector('[name="sku"]').value
          || line.querySelector('[name="quantity"]').value || line.querySelector('[name="instructions"]').value
          || line.querySelector('[name="metal"]').value || line.querySelector('[name="gemstones"]').value) {
          if (list.children.length >= 50) {
            report.textContent = "A production order can contain up to 50 items.";
            return;
          }
          addLine();
          line = list.lastElementChild;
        }
        line.querySelector('[name="design_name"]').value = record.name;
        line.querySelector('[name="sku"]').value = record.sku;
        get("create-panel").open = true;
        line.querySelector('[name="quantity"]').focus();
      });
      row.append(draft);
      return row;
    }), "No published products at their thresholds.");
    items(get("history"), data.history.map((record) => element("li",
      [new Date(record.occurred_at).toLocaleString(), record.event,
        record.order_id ? "Order " + record.order_id : "", "Actor " + record.actor].filter(Boolean).join(" · "))), "No production activity yet.");
  }

  async function open(id) {
    order = await api("detail", { order_id: id });
    get("order-title").textContent = "Production order " + order.id;
    update.elements.status.value = order.status;
    update.elements.eta.value = order.eta ?? "";
    update.elements.tracking.value = order.tracking ?? "";
    update.hidden = ["completed", "canceled"].includes(order.status);
    receive.hidden = !["shipped", "received", "internal_qc"].includes(order.status);
    receive.reset();
    receiptId = undefined;
    setOptions(receive.elements.item_id, order.items.map((item) => [item.id, item.design_name + " · " + item.quantity + " ordered"]), String(order.items[0]?.id ?? ""));
    items(get("receipts"), order.receipts.map((receipt) => element("li",
      [new Date(receipt.inspected_at).toLocaleString(), receipt.accepted + " accepted", receipt.rejected + " rejected",
        receipt.disposition.replaceAll("_", " "), receipt.inspection].join(" · "))), "No inspections recorded.");
    get("detail").hidden = false;
  }

  function addLine() {
    const list = get("lines");
    if (list.children.length >= 50) return;
    const line = get("line-template").content.firstElementChild.cloneNode(true);
    line.querySelector("[data-remove-line]").addEventListener("click", () => {
      if (list.children.length > 1) line.remove();
    });
    list.append(line);
  }

  setOptions(filters.elements.status, [["", "All statuses"], ...statuses]);
  setOptions(update.elements.status, statuses, "design_concept");
  addLine();
  get("add-line").addEventListener("click", addLine);
  vendorSelect.addEventListener("change", showVendor);
  submit(filters, refresh);
  submit(vendorForm, async () => {
    const saved = await api("vendor", { ...values(vendorForm), id: vendorSelect.value,
      preferred: vendorForm.elements.preferred.checked, active: vendorForm.elements.active.checked });
    await refresh();
    vendorSelect.value = saved.id;
    showVendor();
    return "Vendor saved.";
  });
  submit(create, async () => {
    const { vendor_id, eta, notes, collection } = values(create);
    const lines = [...get("lines").children].map((line) => Object.fromEntries(
      [...line.querySelectorAll("[name]")].map(({ name, value }) => [name, name === "sku" ? value.trim() || null : value])));
    const saved = await api("create", { vendor_id, eta, notes, collection, items: lines });
    create.reset();
    get("lines").replaceChildren();
    addLine();
    await refresh();
    await open(saved.id);
    return "Internal production order created.";
  });
  submit(update, async () => {
    await api("status", { ...values(update), order_id: order.id, expected_status: order.status });
    await refresh();
    await open(order.id);
    return "Production status and schedule saved.";
  });
  receive.addEventListener("input", () => { receiptId = undefined; });
  submit(receive, async () => {
    if (!confirm("Record this inspection and add the accepted units to inventory?")) return;
    receiptId ??= crypto.randomUUID();
    await api("receive", { ...values(receive), order_id: order.id, id: receiptId });
    await open(order.id);
    await refresh();
    return "Inspection and receipt recorded.";
  });
  await run(refresh);
};
