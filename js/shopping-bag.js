(() => {
  const storageKey = "cedille-shopping-bag";
  const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const money = (cents) => currency.format(cents / 100);
  const endpoint = "/.netlify/functions/";
  const read = () => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey));
      return stored && Array.isArray(stored.items) ? stored : { items: [] };
    } catch { return { items: [] }; }
  };
  let bag = read();
  let catalog = new Map();
  let loaded = false;
  let enabled = false;
  let busy = false;
  const status = document.getElementById("bag-status");
  const checkout = document.getElementById("bag-checkout");
  const nav = document.querySelector("#primaryNav .navbar-nav");
  const link = document.createElement("a");
  link.href = "/bag.html";
  link.className = "nav-link";
  if (status) link.setAttribute("aria-current", "page");
  if (nav) {
    const li = document.createElement("li");
    li.className = "nav-item";
    li.append(link);
    nav.append(li);
  }

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(bag)); } catch {}
    updateCount();
  }
  function updateCount() {
    const quantity = bag.items.reduce((sum, item) => sum + item.quantity, 0);
    link.textContent = quantity ? "Bag (" + quantity + ")" : "Bag";
  }
  updateCount();
  const text = (tag, value) => Object.assign(document.createElement(tag), { textContent: value });

  function render() {
    if (!status) return;
    let subtotal = 0;
    let usable = bag.items.length > 0;
    const rows = bag.items.map((item) => {
      const product = catalog.get(item.sku);
      const price = product?.unit_amount ?? item.expected;
      subtotal += price * item.quantity;
      const valid = !!product && item.quantity <= product.limit;
      usable &&= valid;
      const row = document.createElement("li");
      row.className = "bag-item";
      if (product?.image) {
        const image = document.createElement("img");
        image.src = product.image;
        image.alt = "";
        row.append(image);
      }
      const info = document.createElement("div");
      const name = product?.name ?? item.name ?? item.sku;
      info.append(text("h2", name), text("p", money(price) + " each"));
      if (loaded && !valid) info.append(text("p", product ? "Selected quantity unavailable." : "This product is unavailable."));
      else if (price !== item.expected) info.append(text("p", "Current price updated."));
      const label = text("label", "Quantity");
      const quantity = document.createElement("select");
      quantity.setAttribute("aria-label", "Quantity for " + name);
      for (let count = 1; count <= Math.max(1, product?.limit ?? 5, item.quantity); count++) {
        const option = text("option", count);
        option.value = String(count);
        option.selected = count === item.quantity;
        quantity.append(option);
      }
      quantity.addEventListener("change", () => {
        item.quantity = Number(quantity.value);
        delete bag.attempt;
        save();
        render();
        document.querySelectorAll(".bag-item select")[bag.items.indexOf(item)]?.focus();
      });
      label.append(quantity);
      const remove = text("button", "Remove");
      remove.type = "button";
      remove.setAttribute("aria-label", "Remove " + name);
      remove.addEventListener("click", () => {
        bag.items = bag.items.filter((entry) => entry !== item);
        delete bag.attempt;
        save();
        render();
        status.focus();
      });
      info.append(label, remove);
      row.append(info);
      return row;
    });
    document.getElementById("bag-items").replaceChildren(...rows);
    document.getElementById("bag-subtotal").textContent = money(subtotal);
    document.getElementById("bag-total").textContent = money(subtotal);
    checkout.disabled = !enabled || busy || (!usable && !bag.attempt);
    status.textContent = !bag.items.length ? "Your bag is empty." : !loaded ? "Current availability could not be checked."
      : !enabled ? "Checkout is currently closed." : bag.attempt ? "You can retry your previous checkout."
        : usable ? "" : "Update unavailable items before checking out.";
  }

  async function refresh() {
    try {
      const response = await fetch(endpoint + "store-catalog");
      if (!response.ok) throw new Error();
      const data = await response.json();
      catalog = new Map(data.products.map((product) => [product.sku, product]));
      loaded = true;
      enabled = data.enabled;
    } catch {
      loaded = false;
      enabled = false;
    }
    render();
  }

  async function checkoutUrl(payload, onConflict) {
    const response = await fetch(endpoint + "store-checkout", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (result.refresh) await onConflict();
      throw new Error(result.error || "Checkout could not be started. Please try again.");
    }
    if (typeof result.url !== "string" || new URL(result.url).origin !== "https://checkout.stripe.com") {
      throw new Error("Checkout returned an invalid link.");
    }
    return result.url;
  }

  const button = document.querySelector(".product-preorder");
  if (!button && !status && document.querySelector(".shop-grid")) {
    refresh().then(() => {
      for (const anchor of document.querySelectorAll(".shop-card a")) {
        const sku = new URL(anchor.href).pathname.match(/^\/(majora|olea|wisteria|fortuna|peridotstuds)\.html$/)?.[1];
        const price = anchor.querySelector("p");
        if (sku && price && catalog.has(sku)) price.textContent = money(catalog.get(sku).unit_amount);
      }
    });
  }
  if (button && !status) {
    const sku = button.dataset.storeSku || location.pathname.replace(/\/$/, "").split("/").pop().replace(/\.html$/, "");
    const feedback = document.querySelector(".store-checkout-status") || text("p", "");
    if (!feedback.parentNode) {
      feedback.setAttribute("role", "status");
      button.after(feedback);
    }
    const options = document.createElement("div");
    options.className = "product-checkout-options";
    options.hidden = true;
    const quantityLabel = text("label", "Quantity ");
    const quantity = document.createElement("select");
    quantityLabel.append(quantity);
    const add = text("button", "Add to shopping bag");
    add.type = "button";
    options.append(quantityLabel, add);
    button.after(options);
    const label = button.textContent.trim();
    const retryKey = "cedille-product-checkout:" + sku;
    let attempt;
    let preparing = false;
    try { attempt = JSON.parse(sessionStorage.getItem(retryKey)); } catch {}
    const clearAttempt = () => {
      attempt = undefined;
      try { sessionStorage.removeItem(retryKey); } catch {}
    };
    if (attempt && Date.now() - attempt.started >= 32 * 60000) clearAttempt();
    function syncButton() {
      if (preparing) return;
      const product = catalog.get(sku);
      if (product) document.querySelector(".product-price").textContent = money(product.unit_amount);
      const available = Boolean(product?.available);
      const limit = product?.limit ?? (available ? 1 : 0);
      const selected = attempt?.payload?.items?.[0]?.quantity ?? (Number(quantity.value) || 1);
      quantity.replaceChildren(...Array.from({ length: Math.max(limit, attempt ? selected : 1) }, (_, index) => {
        const option = text("option", index + 1);
        option.value = String(index + 1);
        return option;
      }));
      quantity.value = String(Math.min(selected, quantity.options.length));
      quantityLabel.hidden = quantity.options.length <= 1;
      quantity.disabled = Boolean(attempt);
      add.disabled = !available || Boolean(attempt);
      options.hidden = !available && !attempt;
      button.disabled = !enabled || !product || (!available && !attempt);
      button.textContent = !product && loaded ? "Currently Unavailable"
        : product && !available && !attempt ? (product.reserved ? "Currently Unavailable" : "Sold Out")
          : label;
      const availability = document.querySelector("[data-store-availability]");
      if (availability) availability.textContent = available ? "In stock" : "";
    }
    async function refreshProduct() {
      await refresh();
      syncButton();
    }
    refreshProduct().then(() => {
      if (!loaded) feedback.textContent = "Availability could not be checked. Refresh and try again.";
      else if (catalog.get(sku)?.available && !enabled) feedback.textContent = "Checkout is currently closed.";
    });
    window.addEventListener("pageshow", (event) => {
      if (!event.persisted) return;
      preparing = false;
      button.removeAttribute("aria-busy");
      feedback.textContent = "";
      refreshProduct();
    });
    add.addEventListener("click", () => {
      const product = catalog.get(sku);
      if (preparing || add.disabled || !product) return;
      const count = Number(quantity.value);
      const item = bag.items.find((entry) => entry.sku === sku);
      if ((item?.quantity ?? 0) + count > product.limit || (!item && bag.items.length >= 10)) {
        feedback.textContent = "Your shopping bag has reached the available quantity or item limit.";
        return;
      }
      if (item) item.quantity += count;
      else bag.items.push({ sku, quantity: count, expected: product.unit_amount, name: product.name });
      delete bag.attempt;
      save();
      feedback.textContent = "Added to your shopping bag.";
    });
    button.addEventListener("click", async () => {
      const product = catalog.get(sku);
      if (preparing || button.disabled || !product) return;
      preparing = true;
      button.disabled = true;
      quantity.disabled = true;
      add.disabled = true;
      button.textContent = "Preparing your checkout...";
      button.setAttribute("aria-busy", "true");
      feedback.textContent = "";
      try {
        if (!attempt) {
          attempt = { started: Date.now(), payload: { attempt: crypto.randomUUID(),
            items: [{ sku, quantity: Number(quantity.value), expected: product.unit_amount }] } };
          try { sessionStorage.setItem(retryKey, JSON.stringify(attempt)); } catch {}
        }
        location.assign(await checkoutUrl(attempt.payload, async () => { clearAttempt(); await refresh(); }));
      } catch (error) {
        preparing = false;
        button.removeAttribute("aria-busy");
        syncButton();
        feedback.textContent = error.message;
      }
    });
  }
  if (!status) return;
  status.tabIndex = -1;
  refresh().then(() => {
    if (new URLSearchParams(location.search).get("checkout") === "canceled") {
      status.textContent = "You returned from Stripe without completing checkout.";
    }
  });
  checkout.addEventListener("click", async () => {
    if (busy || checkout.disabled) return;
    busy = true;
    checkout.disabled = true;
    status.textContent = "Opening secure checkout…";
    try {
      if (!bag.attempt) {
        bag.attempt = {
          attempt: crypto.randomUUID(), items: bag.items.map(({ sku, quantity }) => ({
            sku, quantity, expected: catalog.get(sku).unit_amount,
          })),
        };
        save();
      }
      location.assign(await checkoutUrl(bag.attempt, async () => { delete bag.attempt; save(); await refresh(); }));
    } catch (failure) {
      busy = false;
      render();
      status.textContent = failure.message;
    }
  });
})();
