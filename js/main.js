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

  const bagScript = document.createElement("script");
  bagScript.src = "/js/shopping-bag.js";
  document.head.append(bagScript);
})();
