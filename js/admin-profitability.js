(() => {
  "use strict";

  const form = document.getElementById("product-profitability-form");
  const panel = document.getElementById("product-profitability");
  const result = document.getElementById("product-profitability-result");
  const planned = document.getElementById("profitability-planned");
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });
  const unavailable = "Unavailable at these assumptions";

  function updateAllocation() {
    const usesPlannedQuantity = form.elements.allocation.value === "planned";
    planned.hidden = !usesPlannedQuantity;
    form.elements.planned.disabled = !usesPlannedQuantity;
    result.replaceChildren();
  }

  window.resetProductProfitability = (price) => {
    form.reset();
    form.elements.price.value = price.toFixed(2);
    updateAllocation();
    panel.open = false;
    panel.hidden = false;
  };

  form.elements.allocation.addEventListener("change", updateAllocation);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const amount = (name) => Number(data.get(name));
    const rate = (name) => amount(name) / 100;

    const taxFactor = 1 + rate("tax");
    const retail = amount("price");
    const revenue = retail / taxFactor;
    const productionCost = amount("manufacturing") + amount("gemstones") + amount("inbound") / amount("quantity");
    const cad = amount("cad");
    const allocationUnits = { single: 1, batch: amount("quantity"), planned: amount("planned") };
    const cadPerUnit = data.get("allocation") === "expense" ? 0 : cad / allocationUnits[data.get("allocation")];
    const unitCost = productionCost + cadPerUnit;
    const fee = retail * rate("feeRate") + amount("feeFixed");
    const fixedSelling = amount("packaging") + amount("shipping") + amount("feeFixed");
    const grossProfit = revenue - unitCost;
    const contribution = grossProfit - fixedSelling - retail * rate("feeRate") - revenue * rate("giving");
    const retainedRate = 1 - rate("giving") - taxFactor * rate("feeRate");
    const contributionBeforeCad = contribution + cadPerUnit;

    function minimumRetail(target) {
      const denominator = retainedRate - target;
      if (denominator <= 0) return unavailable;
      const rawCents = (unitCost + fixedSelling) * taxFactor / denominator * 100;
      const roundedCents = Math.ceil(rawCents - 4 * Number.EPSILON * rawCents);
      return Number.isSafeInteger(roundedCents) ? usd.format(roundedCents / 100) : unavailable;
    }

    const ratio = (numerator, denominator) => denominator > 0 ? percent.format(numerator / denominator) : "—";
    const recoveryUnits = Math.ceil(cad / contributionBeforeCad);
    const recovery = cad === 0 ? "0" : contributionBeforeCad > 0 && Number.isSafeInteger(recoveryUnits)
      ? String(recoveryUnits) : unavailable;
    const metrics = [
      ["Pre-tax revenue per unit", usd.format(revenue)],
      ["Estimated cost per sellable unit", usd.format(unitCost)],
      ["CAD allocated per unit", usd.format(cadPerUnit)],
      ["Gross profit per unit", usd.format(grossProfit)],
      ["Gross margin", ratio(grossProfit, revenue)],
      ["Estimated Stripe fee per payment", usd.format(fee)],
      ["Contribution profit per unit", usd.format(contribution)],
      ["Contribution margin", ratio(contribution, revenue)],
      ["Markup on unit cost", ratio(grossProfit, unitCost)],
      ["Break-even retail price", minimumRetail(0)],
      ["Retail price at target contribution margin", minimumRetail(rate("target"))],
      ["Units to recover initial CAD expense", recovery],
    ];
    const list = document.createElement("dl");
    for (const [label, value] of metrics) {
      const term = document.createElement("dt");
      term.textContent = label;
      const description = document.createElement("dd");
      description.textContent = value;
      list.append(term, description);
    }
    result.replaceChildren(list);
  });
})();
