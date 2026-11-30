(() => {
  "use strict";
  document.querySelectorAll("a.placeholder-link[href='#']").forEach((link) => link.addEventListener("click", (event) => event.preventDefault()));
  const instagramFrame = document.querySelector(".instagram-frame");
  if (instagramFrame) {
    const labelEmbed = () => {
      instagramFrame.querySelectorAll("iframe").forEach((frame) => {
        if (!frame.title.trim()) frame.title = "Cédille & Co. on Instagram";
      });
    };
    new MutationObserver(labelEmbed).observe(instagramFrame, { childList: true, subtree: true });
    labelEmbed();
  }

  const form = document.querySelector(".contact-form");
  if (form) {
    const fields = [...form.querySelectorAll("[required]")];
    const messages = {
      name: "Enter your name.",
      email: "Enter an email address, such as name@example.com.",
      inquiry_type: "Select an inquiry type.",
      message: "Enter your message."
    };
    const errors = new Map(fields.map((field) => {
      const error = document.createElement("p");
      error.id = `${field.id}-error`;
      error.className = "contact-error";
      error.hidden = true;
      error.textContent = messages[field.name];
      field.after(error);
      return [field, error];
    }));
    const setError = (field, invalid) => {
      const error = errors.get(field);
      error.hidden = !invalid;
      if (invalid) {
        field.setAttribute("aria-invalid", "true");
        field.setAttribute("aria-describedby", error.id);
      } else {
        field.removeAttribute("aria-invalid");
        field.removeAttribute("aria-describedby");
      }
    };
    const isInvalid = (field) => !field.validity.valid || !field.value.trim();
    fields.forEach((field) => field.addEventListener("input", () => {
      if (!errors.get(field).hidden && !isInvalid(field)) setError(field, false);
    }));
    form.addEventListener("submit", (event) => {
      const invalid = fields.filter(isInvalid);
      fields.forEach((field) => setError(field, invalid.includes(field)));
      if (!invalid.length) return;
      event.preventDefault();
      invalid[0].focus();
    });
    form.noValidate = true;
  }

  const nav = document.getElementById("primaryNav");
  if (nav && window.bootstrap) {
    const toggle = document.querySelector('[aria-controls="primaryNav"]');
    const closeNav = () => window.bootstrap.Collapse.getOrCreateInstance(nav, { toggle: false }).hide();
    document.querySelectorAll("#primaryNav .nav-link").forEach((link) => link.addEventListener("click", () => {
      if (window.innerWidth < 992 && nav.classList.contains("show")) closeNav();
    }));
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || window.innerWidth >= 992 || !nav.classList.contains("show")) return;
      closeNav();
      toggle?.focus();
    });
  }
  const sku = location.pathname.replace(/\/$/, "").split("/").pop().replace(/\.html$/, "");
  if (sku === "thanks" && new URLSearchParams(location.search).get("checkout") === "returned") {
    const panel = document.querySelector(".thanks-panel");
    panel.querySelector("h1").textContent = "Checkout return";
    panel.querySelector("p").textContent = "Thank you. Check your email for your payment receipt, or contact us if you need help with your order.";
  }

  const productSkus = ["majora", "olea", "wisteria", "fortuna", "peridotstuds"];
  const preorder = document.querySelector(".product-preorder");
  const cards = productSkus.flatMap((id) =>
    Array.from(document.querySelectorAll(`main a[href="${id}.html"]`))
      .map((link) => [id, Array.from(link.querySelectorAll("p")).find((p) => p.textContent.trim().startsWith("$"))])
      .filter(([, price]) => price)
  );
  if (preorder?.dataset.storeSku) {
    preorder.addEventListener("click", async () => {
      const status = document.querySelector(".store-checkout-status");
      preorder.disabled = true;
      status.textContent = "";
      try {
        const response = await fetch("/.netlify/functions/store-checkout", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sku: preorder.dataset.storeSku, quantity: 1, expected: Number(preorder.dataset.storePrice) }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Checkout is temporarily unavailable.");
        location.assign(result.url);
      } catch (error) {
        status.textContent = error.message;
        preorder.disabled = false;
      }
    });
  } else if ((preorder && productSkus.includes(sku)) || cards.length) {
    const format = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
    fetch("/.netlify/functions/store-catalog")
      .then((response) => response.json())
      .then(({ enabled, products }) => {
        const catalog = new Map(products.map((product) => [product.sku, product]));
        for (const [id, price] of cards) {
          if (catalog.has(id)) price.textContent = format.format(catalog.get(id).unit_amount / 100);
        }
        const product = catalog.get(sku);
        if (!product || !preorder) return;
        document.querySelector(".product-price").textContent = format.format(product.unit_amount / 100);
        if (!enabled || !product.available) return;
        preorder.disabled = false;
        const status = document.createElement("p");
        status.setAttribute("role", "status");
        preorder.after(status);
        preorder.addEventListener("click", async () => {
          preorder.disabled = true;
          status.textContent = "";
          try {
            const response = await fetch("/.netlify/functions/store-checkout", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ sku, quantity: 1, expected: product.unit_amount }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Checkout is temporarily unavailable.");
            location.assign(result.url);
          } catch (error) {
            status.textContent = error.message;
            preorder.disabled = false;
          }
        });
      })
      .catch(() => {});
  }
})();
