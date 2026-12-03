window.startOrderAdmin = async (client) => {
  const get = (name) => document.getElementById("orders-" + name);
  const money = (cents) => cents == null ? "Not recorded" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  const date = (value) => new Date(value).toLocaleString();
  const filter = get("filter");
  const update = get("update");
  let orderId;
  let current;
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
    current = order;
    orderId = order.id;
    const delivery = order.delivery ?? {};
    const shipping = delivery.shipping ?? {};
    const address = shipping.address ?? {};
    const items = order.bag_items ?? [{ name: order.product_name, quantity: order.quantity, unit_amount: order.unit_amount }];
    const total = order.amount_paid ?? (order.status === "paid" ? items.reduce((sum, item) => sum + item.quantity * item.unit_amount, 0) : null);
    const refunded = order.refunds.filter((refund) => refund.status === "succeeded").reduce((sum, refund) => sum + refund.amount, 0);
    const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unit_amount, 0);
    const status = refunded ? (refunded >= total ? "Refunded" : "Partially refunded") : order.status;
    const fields = [
      ["Order", order.id], ["Date", date(order.created_at)], ["Customer", delivery.name || shipping.name],
      ["Email", delivery.email], ["Shipping address", [address.line1,address.line2,address.city,address.state,address.postal_code,address.country].filter(Boolean).join(", ")],
      ["Telephone", delivery.phone], ["Billing address", delivery.billing?.line1],
      ["Items", items.map((item) => item.quantity + " × " + item.name + " · " + money(item.unit_amount) + " each"
        + [item.sku,item.collection,item.specifications].filter(Boolean).map((value) => "\n" + value).join("")).join("\n")],
      ["Payment status", status], ["Merchandise subtotal", money(subtotal)], ["Paid total (USD)", money(total)],
      ["Remaining net payment", money(total == null ? null : total - refunded)], ["Sales tax included", money(order.tax_amount)],
      ["Additional shipping charge", money(order.shipping_amount)], ["Discount", money(order.discount_amount)],
      ["Fulfillment", order.fulfillment], ["Checkout Session", order.stripe_session], ["Payment Intent", order.payment_intent],
      ["Refund history", order.refunds.map((refund) => refund.id + " · " + money(refund.amount) + " · " + refund.status).join("\n")],
      ["Shipment date", order.shipped_at && date(order.shipped_at)], ["Confirmed delivery", order.delivered_at && date(order.delivered_at)],
      ["Tracking URL", order.tracking_url], ["Cancellation reason", order.cancellation_reason], ["Private notes", order.admin_notes],
      ["Order history", order.history?.map((entry) => date(entry.occurred_at) + " · " + entry.event).join("\n")],
    ];
    get("fields").replaceChildren(...fields.flatMap(([label, value]) => [node("dt", label), node("dd", value || "—")]));
    if (/^https:\/\/[a-z0-9][a-z0-9.-]*(?:[/?#]|$)/i.test(order.tracking_url ?? "")) {
      const link = node("a","Open tracking");
      link.href = order.tracking_url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const field = node("dd","");
      field.append(link);
      get("fields").append(node("dt","Track shipment"),field);
    }
    for (const item of items) {
      const key = item.image ?? "";
      if (!/^\/assets\/[a-z0-9%_.()-]+\.(png|jpe?g)$/i.test(key) &&
          !/^[0-9a-f-]{36}\.(webp|jpg|png)$/.test(key)) continue;
      const field = node("dd","");
      const image = document.createElement("img");
      image.alt = item.name;
      image.width = 84;
      field.append(image);
      get("fields").append(node("dt","Product photo"),field);
      if (key.startsWith("/assets/")) image.src = key;
      else client.auth.getSession().then(async ({ data: { session } }) => {
        if (!session) return;
        const photo = await fetch("/.netlify/functions/admin-products?photo=" + encodeURIComponent(key), {
          headers: { authorization: "Bearer " + session.access_token },
        });
        if (!photo.ok || !image.isConnected) return;
        const url = URL.createObjectURL(await photo.blob());
        image.addEventListener("load", () => URL.revokeObjectURL(url), { once:true });
        image.addEventListener("error", () => URL.revokeObjectURL(url), { once:true });
        image.src = url;
      }).catch(() => {});
    }
    if (/^pi_[A-Za-z0-9]+$/.test(order.payment_intent ?? "")) {
      const link = node("a", "Open payment in Stripe");
      link.href = "https://dashboard.stripe.com/payments/" + order.payment_intent;
      const field = document.createElement("dd");
      field.append(link);
      get("fields").append(node("dt", "Stripe Dashboard"), field);
    }
    update.hidden = order.status !== "paid" || order.fulfillment === "canceled";
    const cancel = get("cancel");
    cancel.hidden = !["paid","expired"].includes(order.status)
      || !["unfulfilled","processing","ready_to_ship"].includes(order.fulfillment);
    cancel.elements.notes.value = order.admin_notes ?? "";
    cancel.elements.reason.value = "";
    for (const field of ["fulfillment","carrier","tracking","tracking_url","notes"]) {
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
      row.insertCell().textContent = [order.name, order.email].filter(Boolean).join(" · ") || "—";
      row.insertCell().textContent = order.items ?? "—";
      row.insertCell().textContent = money(order.amount_paid);
      row.insertCell().textContent = order.payment_status ?? order.status;
      row.insertCell().textContent = order.fulfillment;
      row.insertCell().textContent = order.shipping_status ?? "—";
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
      const values = Object.fromEntries(new FormData(update));
      if (values.fulfillment === "shipped" && current.fulfillment !== "shipped" && !confirm("Confirm this order has shipped?")) return;
      if (values.fulfillment === "delivered" && current.fulfillment !== "delivered" && !confirm("Confirm this order was delivered?")) return;
      if (!values.tracking_url && values.tracking) {
        const tracking = encodeURIComponent(values.tracking);
        values.tracking_url = {
          usps: "https://tools.usps.com/go/TrackConfirmAction?tLabels=" + tracking,
          ups: "https://www.ups.com/track?tracknum=" + tracking,
          fedex: "https://www.fedex.com/fedextrack/?trknbr=" + tracking,
        }[values.carrier.trim().toLowerCase()] || "";
      }
      showOrder(await call("update", orderId, values));
      await list();
      return "Order saved.";
    });
  });
  get("cancel").addEventListener("submit", (event) => {
    event.preventDefault();
    work(async () => {
      if (!confirm(current.status === "paid"
        ? "Cancel this paid order? Review any remaining refund in Stripe separately. Stock will not be returned."
        : "Confirm cancellation of this expired order?")) return;
      showOrder(await call("cancel", orderId, { ...Object.fromEntries(new FormData(get("cancel"))), confirmed: true }));
      await list();
      return "Order canceled.";
    });
  });
  const shippingText = () => {
    const shipping = current.delivery?.shipping ?? {};
    const address = shipping.address ?? {};
    return [shipping.name || current.delivery?.name, address.line1, address.line2,
      [address.city,address.state,address.postal_code].filter(Boolean).join(" "), address.country].filter(Boolean).join("\n");
  };
  get("copy").addEventListener("click", () => work(async () => {
    const address = shippingText();
    if (!address) throw new Error("No shipping address was recorded.");
    await navigator.clipboard.writeText(address);
    return "Shipping address copied.";
  }));
  get("print").addEventListener("click", () => {
    const slip = document.getElementById("packing-slip");
    const logo = document.createElement("img");
    logo.src = "/assets/Cedille%20and%20Co%20Primary%20Web%20logo.png";
    logo.alt = "Cédille & Co.";
    logo.width = 100;
    const items = current.bag_items ?? [{ name: current.product_name, quantity: current.quantity }];
    slip.replaceChildren(logo,node("h1","Packing slip"),node("p","Order " + current.id + " · " + date(current.created_at)),
      node("p",shippingText()),...items.map((item) => node("p",item.quantity + " × " + item.name
        + (item.specifications ? "\n" + item.specifications : ""))),
      node("p","Thank you for choosing Cédille & Co. — Shay"),node("p","cedilleandco.com"));
    document.body.classList.add("printing-order");
    const print = () => window.print();
    if (logo.complete) print();
    else {
      logo.addEventListener("load",print,{ once:true });
      logo.addEventListener("error",print,{ once:true });
    }
  });
  window.addEventListener("afterprint",() => document.body.classList.remove("printing-order"));
  get("export").addEventListener("click", () => work(async () => {
    const orders = await call("export", null, Object.fromEntries(new FormData(filter)));
    if (orders.length > 1000) throw new Error("Narrow your filters to export 1,000 orders or fewer.");
    const fields = ["id","created_at","name","email","items","amount_paid","payment_status","fulfillment","shipping_status"];
    const csvCell = (value) => {
      let safe = String(value ?? "");
      if (/^[\s]*[=+@-]|^[\t\r\n]/.test(safe)) safe = "'" + safe;
      return '"' + safe.replaceAll('"','""') + '"';
    };
    const csv = [fields.join(","),...orders.map((order) => fields.map((field) => csvCell(order[field])).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type:"text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "cedille-orders.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return "Order CSV downloaded.";
  }));
  await work(async () => {
    const metrics = await call("metrics");
    get("metrics").replaceChildren(...Object.entries(metrics).flatMap(([key,value]) =>
      [node("dt",key.replaceAll("_"," ")),node("dd",value)]));
    return list();
  });
};
