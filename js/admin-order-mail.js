window.startOrderMailAdmin = async (client) => {
  const get = (id) => document.getElementById("email-" + id);
  const names = { paid: "Order confirmation", shipped: "Shipping confirmation", refund: "Refund confirmation", canceled: "Order cancellation" };
  async function call(data) {
    const { data: { session } } = await client.auth.getSession();
    if (!session) throw new Error("Sign in again.");
    const response = await fetch("/.netlify/functions/admin-order-mail", {
      method: "POST", headers: { authorization: "Bearer " + session.access_token, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Email tools are unavailable.");
    return result;
  }
  function control(label, action, confirmAction = true) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", async () => {
      if (confirmAction && !confirm(label + "?")) return;
      button.disabled = true;
      get("error").textContent = "";
      try { get("status").textContent = await action(); }
      catch (error) { get("error").textContent = error.message; }
      finally { button.disabled = false; }
    });
    return button;
  }
  function entry(message) {
    const li = document.createElement("li");
    li.textContent = message + " ";
    return li;
  }
  async function refresh() {
    const { templates, sample, history } = await call({ action: "list" });
    get("sample").textContent = JSON.stringify(sample, null, 2);
    get("templates").replaceChildren(...Object.entries(names).map(([type, label]) => {
      const li = entry(label + " · " + (templates[type] ?? "Template not configured"));
      li.append(control("Preview published " + label.toLowerCase(), async () => {
        const preview = await call({ action: "preview", type });
        get("preview-title").textContent = label + " · " + (preview.alias || preview.id);
        get("preview-variables").replaceChildren(...preview.variables.map((variable) => entry(
          variable.key + " · " + variable.type + " · " +
          (variable.mapped ? "Mapped" : variable.hasFallback ? "Uses published fallback" : "Requires mapping")
        )));
        get("preview-frame").srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; form-action \'none\'; base-uri \'none\'">' + preview.html;
        get("preview").hidden = false;
        return "Published template loaded. Resend provides the authoritative visual preview.";
      }, false));
      if (templates[type]) li.append(control("Send test to configured recipient", async () => {
        await call({ action: "test", type, attempt: crypto.randomUUID() });
        return "Test accepted by Resend. Verify delivery in Resend.";
      }));
      return li;
    }));
    get("history").replaceChildren(...history.map((job) => {
      const state = job.sent_at ? "Accepted by Resend" : job.last_failure ?? (job.email_type ? "Queued" : "Legacy job");
      const li = entry([names[job.email_type] ?? "Order email", job.order_id, job.recipient, state,
        job.template_reference, job.resend_message_id, job.sent_at, job.attempt_history?.length + " attempts"].filter(Boolean).join(" · "));
      if (job.retryable) li.append(control("Queue retry", async () => {
        await call({ action: "retry", id: job.id });
        await refresh();
        return "Retry queued.";
      }));
      return li;
    }));
  }
  try { await refresh(); }
  catch (error) { get("error").textContent = error.message; }
};
