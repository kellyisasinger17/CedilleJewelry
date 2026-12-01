window.startOrderAdmin = async (client) => {
  const get = (name) => document.getElementById("orders-" + name);
  const money = (cents) => cents == null ? "Not recorded" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  const date = (value) => new Date(value).toLocaleString();
  const filter = get("filter");
  const update = get("update");
  let orderId;
  let filters = {};
  let offset = 0;
  let busy = false;
  const node = (tag, value) => Object.assign(document.createElement(tag), { textContent: value });

  async function call(action, id, data) {
    const { data: { session } } = await client.auth.getSession();
    if (!session) throw new Error("Your session expired. Sign in again.");
    const response = await fetch("/.netlify/functions/admin-orders", {
      method: "POST", headers: { authorization: "Bearer " + session.access_token, "content-type": "application/json" },
      body: JSON.stringify({ action, id, data }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Order request failed.");
    return result;
  }

  async function work(task) {
    if (busy) return;
    busy = true;
    get("status").textContent = "Working…";
    get("error").textContent = "";
    try { get("status").textContent = await task() || ""; }
    catch (failure) {
      get("error").textContent = failure.message;
      get("status").textContent = "";
    } finally { busy = false; }
  }

  function showOrder(order) {
    orderId = order.id;
    const delivery = order.delivery ?? {};
    const shipping = delivery.shipping ?? {};
    const address = shipping.address ?? {};
    const items = order.bag_items ?? [{ name: order.product_name, quantity: order.quantity, unit_amount: order.unit_amount }];
    const total = order.amount_paid ?? (order.status === "paid" ? items.reduce((sum, item) => sum + item.quantity * item.unit_amount, 0) : null);
    const refunded = order.refunds.filter((refund) => refund.status === "succeeded").reduce((sum, refund) => sum + refund.amount, 0);
    const status = refunded ? (refunded >= total ? "Refunded" : "Partially refunded") : order.status;
    const fields = [
      ["Order", order.id], ["Date", date(order.created_at)], ["Customer", delivery.name || shipping.name],
      ["Email", delivery.email], ["Shipping address", [address.line1,address.line2,address.city,address.state,address.postal_code,address.country].filter(Boolean).join(", ")],
      ["Items", items.map((item) => item.quantity + " × " + item.name + " · " + money(item.unit_amount) + " each").join("\n")],
      ["Payment status", status], ["Paid total", money(total)], ["Sales tax included", money(order.tax_amount)],
      ["Additional shipping charge", money(order.shipping_amount)], ["Discount", money(order.discount_amount)],
      ["Fulfillment", order.fulfillment], ["Checkout Session", order.stripe_session], ["Payment Intent", order.payment_intent],
      ["Refund history", order.refunds.map((refund) => refund.id + " · " + money(refund.amount) + " · " + refund.status).join("\n")],
    ];
    get("fields").replaceChildren(...fields.flatMap(([label, value]) => [node("dt", label), node("dd", value || "—")]));
    if (/^pi_[A-Za-z0-9]+$/.test(order.payment_intent ?? "")) {
      const link = node("a", "Open payment in Stripe");
      link.href = "https://dashboard.stripe.com/payments/" + order.payment_intent;
      const field = document.createElement("dd");
      field.append(link);
      get("fields").append(node("dt", "Stripe Dashboard"), field);
    }
    update.hidden = order.status !== "paid";
    for (const field of ["fulfillment","carrier","tracking","notes"]) {
      update.elements[field].value = (field === "notes" ? order.admin_notes : order[field]) ?? "";
    }
    get("detail").hidden = false;
  }

  async function list() {
    const orders = await call("list", null, { ...filters, offset });
    get("prev").disabled = !offset;
    get("next").disabled = orders.length <= 50;
    get("list").replaceChildren(...orders.slice(0, 50).map((order) => {
      const row = document.createElement("tr");
      const button = node("button", order.id.slice(0, 8) + " · " + date(order.created_at));
      button.type = "button";
      button.addEventListener("click", () => work(async () => {
        showOrder(await call("get", order.id));
        get("detail-title").focus();
      }));
      row.insertCell().append(button);
      row.insertCell().textContent = order.name || order.email || "—";
      row.insertCell().textContent = order.status;
      row.insertCell().textContent = order.fulfillment;
      return row;
    }));
    return orders.length ? "Page " + (offset / 50 + 1) : "No matching orders.";
  }
  filter.addEventListener("submit", (event) => {
    event.preventDefault();
    work(async () => {
      filters = Object.fromEntries(new FormData(filter));
      offset = 0;
      return list();
    });
  });
  get("prev").addEventListener("click", () => work(() => { offset -= 50; return list(); }));
  get("next").addEventListener("click", () => work(() => { offset += 50; return list(); }));
  update.addEventListener("submit", (event) => {
    event.preventDefault();
    work(async () => {
      showOrder(await call("update", orderId, Object.fromEntries(new FormData(update))));
      await list();
      return "Order saved.";
    });
  });
  await work(list);
};
