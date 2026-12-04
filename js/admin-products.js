window.startProductAdmin = async (client, role) => {
  "use strict";
  const get = (id) => document.getElementById("product-" + id);
  const form = get("form");
  const endpoint = "/.netlify/functions/admin-products";
  const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const cents = (value) => Math.round(Number(value) * 100);
  const dollars = (value) => (value / 100).toFixed(2);
  const urls = new Map();
  const discardedPhotos = new Set();
  let products = [];
  let selected;
  let photos = [];
  let busy = false;
  let dirty = false;

  async function request(options, query = "") {
    const { data: { session } } = await client.auth.getSession();
    if (!session) throw new Error("Your session ended. Please sign in again.");
    const headers = { ...options.headers, authorization: "Bearer " + session.access_token };
    const response = await fetch(endpoint + query, { ...options, headers });
    if (response.ok) return response;
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "The product request could not be completed.");
  }

  async function api(action, sku, data) {
    const response = await request({
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, sku, data }),
    });
    return response.json();
  }

  function button(label, run) {
    const control = document.createElement("button");
    control.type = "button";
    control.textContent = label;
    if (run) control.addEventListener("click", run);
    return control;
  }

  function action(control, event, run) {
    control.addEventListener(event, async (e) => {
      e.preventDefault();
      if (busy) return;
      const submitter = e.submitter || control;
      busy = true;
      submitter.disabled = true;
      get("error").textContent = "";
      get("status").textContent = "Working…";
      try { get("status").textContent = await run(e) || ""; }
      catch (failure) {
        get("status").textContent = "";
        get("error").textContent = failure.message;
      } finally {
        busy = false;
        submitter.disabled = false;
        updateActions();
      }
    });
  }

  function updateActions() {
    get("duplicate").disabled = !selected;
    get("publish").disabled = !selected || selected.active || selected.archived || dirty;
    get("unpublish").disabled = !selected?.active;
    get("archive").disabled = !selected || selected.archived;
    const controlledCheckout = get("owner-checkout");
    controlledCheckout.hidden = role !== "owner";
    controlledCheckout.disabled = !selected?.active || selected.archived || dirty;
  }

  function renderList() {
    const term = get("search").value.trim().toLowerCase();
    const sort = get("sort").value;
    const matches = products.filter((p) => (p.sku + " " + p.name).toLowerCase().includes(term))
      .sort((a, b) => typeof a[sort] === "number" ? a[sort] - b[sort] : a[sort].localeCompare(b[sort]));
    const rows = matches.map((product) => {
      const row = document.createElement("tr");
      const link = button(product.name + " (" + product.sku + ")");
      action(link, "click", async () => {
        if (!dirty || confirm("Discard unsaved product changes?")) await open(product.sku, true);
      });
      row.insertCell().append(link);
      row.insertCell().textContent = product.archived ? "Archived" : product.active ? "Published" : "Draft";
      row.insertCell().textContent = currency.format(product.unit_amount / 100);
      row.insertCell().textContent = String(product.available);
      return row;
    });
    if (!rows.length) {
      const empty = document.createElement("tr");
      const cell = empty.insertCell();
      cell.colSpan = 4;
      cell.textContent = "No matching products.";
      rows.push(empty);
    }
    get("list").replaceChildren(...rows);
  }

  async function refresh() {
    const catalog = await api("list");
    products = catalog.products;
    const options = [{ name: "Unassigned", slug: "" }, ...catalog.collections].map(({ name, slug }) => {
      const option = document.createElement("option");
      option.value = slug;
      option.textContent = name;
      return option;
    });
    form.elements.collection.replaceChildren(...options);
    renderList();
  }

  function showImage(img, photo) {
    img.alt = photo.alt;
    if (/^\/assets\/[\w%().-]+$/.test(photo.key)) {
      img.src = photo.key;
      return;
    }
    if (!urls.has(photo.key)) {
      const query = "?photo=" + encodeURIComponent(photo.key);
      const promise = request({}, query).then((response) => response.blob()).then((blob) => URL.createObjectURL(blob));
      urls.set(photo.key, promise);
      promise.catch(() => urls.delete(photo.key));
    }
    urls.get(photo.key).then((url) => { img.src = url; }).catch(() => { img.alt = "Photo unavailable"; });
  }

  function changePhotos() {
    dirty = true;
    updateActions();
    renderPhotos();
  }

  function renderPhotos() {
    get("move-legacy").hidden = !photos.some((photo) => photo.key.startsWith("/assets/"));
    const items = photos.map((photo, index) => {
      const item = document.createElement("li");
      const img = document.createElement("img");
      showImage(img, photo);
      const label = document.createElement("label");
      label.textContent = index === 0 ? "Primary photo alternative text" : "Photo " + (index + 1) + " alternative text";
      const input = document.createElement("input");
      input.value = photo.alt;
      input.required = true;
      input.maxLength = 250;
      input.addEventListener("input", () => { photo.alt = input.value; img.alt = input.value; });
      label.append(input);
      const controls = document.createElement("div");
      controls.className = "admin-actions";
      const move = (position) => {
        if (busy) return;
        photos.splice(index, 1);
        photos.splice(position, 0, photo);
        changePhotos();
      };
      if (index) controls.append(button("Make primary", () => move(0)), button("Move up", () => move(index - 1)));
      if (index < photos.length - 1) controls.append(button("Move down", () => move(index + 1)));
      const replace = document.createElement("input");
      replace.type = "file";
      replace.accept = get("upload").accept;
      const replaceLabel = document.createElement("label");
      replaceLabel.textContent = "Replace photo " + (index + 1);
      replaceLabel.append(replace);
      action(replace, "change", async () => {
        if (!replace.files[0]) return;
        const key = await upload(replace.files[0]);
        discardedPhotos.add(photo.key);
        photo.key = key;
        changePhotos();
        return "Replacement uploaded. Save changes to apply it.";
      });
      controls.append(button("Remove", () => {
        if (!busy && confirm("Remove this photo from the product?")) {
          discardedPhotos.add(photo.key);
          photos.splice(index, 1);
          changePhotos();
        }
      }));
      item.append(img, label, controls, replaceLabel);
      return item;
    });
    get("photos").replaceChildren(...items);
  }

  async function upload(file) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 16000000) {
      throw new Error("Choose a JPEG, PNG, or WebP image under 16 MB.");
    }
    const bitmap = await createImageBitmap(file).catch(() => { throw new Error("This photo could not be decoded."); });
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    try { canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height); }
    finally { bitmap.close(); }
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.84));
    if (!blob || blob.size > 2097152) throw new Error("The optimized photo exceeds 2 MB.");
    const response = await request({ method: "POST", headers: { "content-type": blob.type }, body: blob }, "?photo=new");
    return (await response.json()).key;
  }

  async function open(sku, focus = false) {
    selected = await api("get", sku);
    discardedPhotos.clear();
    photos = selected.images.map((photo) => ({ ...photo }));
    dirty = false;
    for (const field of ["name","collection","description","specifications","seo_title","seo_description","low_stock"]) {
      form.elements[field].value = selected[field] ?? "";
    }
    form.elements.price.value = dollars(selected.unit_amount);
    form.elements.one_of_a_kind.checked = selected.one_of_a_kind;
    if (role === "owner") {
      form.elements.cost.value = selected.cost ? dollars(selected.cost.amount) : "";
      form.elements.cost_notes.value = selected.cost?.notes ?? "";
      get("cost").hidden = false;
      window.resetProductProfitability(selected.unit_amount / 100);
    }
    const stock = selected.available === 0 ? "Sold out" : selected.available <= selected.low_stock ? "Low stock" : "In stock";
    get("summary").textContent = selected.sku + " · " + stock + " · " + selected.available + " available · " + selected.reserved + " reserved"
      + (selected.sold == null ? "" : " · " + selected.sold + " sold");
    get("editor-heading").textContent = selected.name;
    get("history").replaceChildren(...selected.history.map((record) => {
      const li = document.createElement("li");
      li.textContent = new Date(record.created_at).toLocaleString() + " · " + (record.delta > 0 ? "+" : "") + record.delta
        + " · " + record.reason + " · " + record.available_after + " available after adjustment";
      return li;
    }));
    renderPhotos();
    get("editor").hidden = false;
    updateActions();
    if (focus) get("editor-heading").focus();
  }

  action(get("create"), "submit", async (event) => {
    if (dirty && !confirm("Discard unsaved product changes?")) return;
    const values = Object.fromEntries(new FormData(get("create")));
    const kind = event.submitter?.value === "duplicate" ? "duplicate" : "create";
    if (kind === "create" && !values.price) throw new Error("Enter a retail price for the new draft.");
    const result = await api(kind, kind === "duplicate" ? selected?.sku : null, {
      sku: values.sku, slug: values.slug, name: values.name, unit_amount: cents(values.price),
    });
    get("create").reset();
    await refresh();
    await open(result.sku, true);
    return "Draft saved.";
  });

  action(form, "submit", async () => {
    const values = Object.fromEntries(new FormData(form));
    const data = {
      name: values.name, collection: values.collection, unit_amount: cents(values.price),
      description: values.description, specifications: values.specifications,
      seo_title: values.seo_title, seo_description: values.seo_description,
      one_of_a_kind: values.one_of_a_kind === "on", low_stock: Number(values.low_stock),
      images: photos, revision: selected.revision,
    };
    if (data.unit_amount !== selected.unit_amount &&
      !confirm("Change the retail price to " + currency.format(data.unit_amount / 100) + "?")) return;
    if (role === "owner") data.cost = { amount: values.cost === "" ? null : cents(values.cost), notes: values.cost_notes };
    const result = await api("save", selected.sku, data);
    const unused = [...discardedPhotos].filter((key) => /^[0-9a-f-]{36}\.(webp|jpg|png)$/.test(key)
      && !photos.some((photo) => photo.key === key));
    const cleanup = await Promise.allSettled(unused.map((key) =>
      request({ method: "DELETE" }, "?photo=" + encodeURIComponent(key))));
    await refresh();
    await open(result.sku);
    return cleanup.some((item) => item.status === "rejected")
      ? "Product saved. An unlinked photo may still be in private storage." : "Product changes saved.";
  });

  action(get("upload"), "change", async () => {
    const files = Array.from(get("upload").files);
    get("upload").value = "";
    if (photos.length + files.length > 12) throw new Error("A product can have up to 12 photos.");
    for (const file of files) {
      const key = await upload(file);
      photos.push({ key, alt: "" });
      changePhotos();
    }
    return "Photos uploaded. Add alternative text and save the product.";
  });

  action(get("move-legacy"), "click", async () => {
    for (const photo of photos.filter((item) => /^\/assets\/[\w%().-]+$/.test(item.key))) {
      const response = await fetch(photo.key);
      if (!response.ok) throw new Error("An existing product photo could not be loaded.");
      photo.key = await upload(await response.blob());
      changePhotos();
    }
    return "Photos copied to private storage. Save changes to apply them.";
  });

  action(get("owner-checkout"), "click", async () => {
    if (!selected?.active || dirty || !confirm("Open live Stripe Checkout for one unit of " +
      selected.name + " at " + currency.format(selected.unit_amount / 100) + "? This reserves real inventory.")) return;
    const { data: { session } } = await client.auth.getSession();
    if (!session) throw new Error("Sign in again to continue.");
    const response = await fetch("/.netlify/functions/owner-checkout", {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + session.access_token },
      body: JSON.stringify({ sku: selected.sku, expected: selected.unit_amount }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Controlled checkout is unavailable.");
    if (new URL(result.url).origin !== "https://checkout.stripe.com") throw new Error("Checkout returned an invalid link.");
    location.assign(result.url);
  });

  for (const operation of ["publish", "unpublish", "archive"]) {
    action(get(operation), "click", async () => {
      const question = operation === "publish" ? "Publish the saved product and make it visible on the storefront?"
        : operation === "archive" ? "Archive this product and remove it from the storefront?"
          : "Remove this product from the storefront?";
      if (dirty || !confirm(question)) {
        if (dirty) throw new Error("Save your changes before changing publication status.");
        return;
      }
      const result = await api(operation, selected.sku, { revision: selected.revision });
      await refresh();
      await open(result.sku);
      return { publish: "Product published.", unpublish: "Product unpublished.", archive: "Product archived." }[operation];
    });
  }

  action(get("inventory"), "submit", async () => {
    if (dirty) throw new Error("Save your product edits before adjusting inventory.");
    const values = Object.fromEntries(new FormData(get("inventory")));
    const delta = Number(values.delta);
    if (!delta || !confirm("Adjust available inventory by " + delta + " units?")) return;
    const result = await api("adjust", selected.sku, { delta, reason: values.reason });
    get("inventory").reset();
    await refresh();
    await open(result.sku);
    return "Inventory adjustment recorded.";
  });

  get("preview-button").addEventListener("click", () => {
    const values = Object.fromEntries(new FormData(form));
    const paragraphs = [
      values.name, currency.format(Number(values.price)), selected.available ? "In stock" : "Sold out",
      values.description, values.specifications,
    ].filter(Boolean).map((value, index) => {
      const element = document.createElement(index === 0 ? "h3" : "p");
      element.textContent = value;
      return element;
    });
    const images = photos.map((photo) => {
      const image = document.createElement("img");
      showImage(image, photo);
      return image;
    });
    get("preview-content").replaceChildren(...paragraphs, ...images);
    get("preview").showModal();
  });
  get("preview-close").addEventListener("click", () => get("preview").close());
  get("search").addEventListener("input", renderList);
  get("sort").addEventListener("change", renderList);
  form.addEventListener("input", (event) => {
    if (event.target.type === "file") return;
    dirty = true;
    updateActions();
  });
  window.addEventListener("pagehide", () => {
    for (const promise of urls.values()) promise.then(URL.revokeObjectURL).catch(() => {});
    urls.clear();
  });
  try { await refresh(); }
  catch (failure) { get("error").textContent = failure.message; }
};
