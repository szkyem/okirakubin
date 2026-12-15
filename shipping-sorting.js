const carrierNames = { air: "国際エアパケット", dhl: "DHL", fedex: "FedEx" };
const groups = ["発送", "集荷", "配送会社未指定"];
const tabs = ["未仕分け", "今日", "明日", "明後日", "それ以降", "予定日超過"];

export function shippingCarrierName(product) {
  return Object.hasOwn(carrierNames, product.internationalCarrier) ? carrierNames[product.internationalCarrier] : "";
}

function todayInJapan() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format();
}
function shiftDate(day, offset) {
  return new Date(Date.parse(day + "T00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}
function requestKey(product) {
  return String(product.shippingRequestedAt || product.shipmentGroupId || product.shippingRequest || "");
}
function scheduledDate(product) {
  const plan = product.shippingWorkPlan;
  return plan?.requestKey === requestKey(product) ? plan.date || "" : "";
}
function bucket(date, today) {
  if (!date) return 0;
  if (date < today) return 5;
  const offset = [today, shiftDate(today, 1), shiftDate(today, 2)].indexOf(date);
  return offset === -1 ? 4 : offset + 1;
}

export function createShippingSorting({ shippingKey, render, save, tbody, readLocation }) {
  const nav = document.getElementById("shippingSortTabs");
  const input = document.getElementById("shippingSortDate");
  const button = document.getElementById("shippingSortAssign");
  const message = document.getElementById("shippingSortMessage");
  let active = 0;
  let visible = [];
  let completionSelection = null;
  let shownDay = "";
  let locationRefresh = 0;
  function group(unit) {
    const product = unit.parent;
    if (shippingKey(product.shippingRequest) !== "international") return 0;
    if (product.internationalCarrier === "air") return 0;
    if (shippingCarrierName(product)) return 1;
    return 2;
  }
  button.addEventListener("click", async () => {
    const today = todayInJapan();
    const date = input.value;
    const selected = Array.from(tbody.querySelectorAll("[data-shipping-batch-check]:checked:enabled"), (check) =>
      visible[Number(check.dataset.shippingBatchCheck)]).filter(Boolean);
    if (!selected.length || !date || date < today) {
      message.textContent = "発送を選択し、今日以降の作業日を指定してください。";
      return;
    }
    button.disabled = true;
    try {
      const updates = {};
      for (const unit of selected) {
        for (const product of unit.products) {
          updates["products/" + unit.uid + "/" + product.id + "/shippingWorkPlan"] = { date, requestKey: requestKey(product) };
        }
      }
      await save(updates);
      for (const unit of selected) {
        for (const product of unit.products) product.shippingWorkPlan = { date, requestKey: requestKey(product) };
      }
      completionSelection = null;
      active = bucket(date, todayInJapan());
      render();
      message.textContent = selected.length + "件を " + date + " に仕分けました。";
    } catch {
      message.textContent = "仕分けを保存できませんでした。再読み込みしてからお試しください。";
    } finally {
      button.disabled = false;
    }
  });
  setInterval(() => {
    if (shownDay && !nav.closest(".hidden") && shownDay !== todayInJapan()) render();
  }, 30000);

  return {
    async refreshLocations() {
      if (nav.closest(".hidden")) return;
      const refresh = ++locationRefresh;
      const rows = Array.from(tbody.querySelectorAll("[data-shipping-batch-index]"));
      await Promise.allSettled(rows.flatMap((row) => {
        const unit = visible[Number(row.dataset.shippingBatchIndex)];
        if (!unit) return [];
        const cells = row.querySelectorAll("[data-shipping-location]");
        return unit.products.map(async (product, index) => {
          const value = await readLocation(unit.uid, product.id);
          const cell = cells[index];
          if (refresh !== locationRefresh || !cell?.isConnected) return;
          product.storageLocation = value || "";
          cell.textContent = product.storageLocation || "—";
        });
      }));
    },
    showCompletionSelection(matches) {
      completionSelection = matches;
      message.textContent = "会員詳細で選択した発送を表示しています。";
    },
    filter(units) {
      const today = todayInJapan();
      shownDay = today;
      const counts = tabs.map(() => 0);
      const byGroup = groups.map(() => []);
      for (const unit of units) {
        const index = bucket(scheduledDate(unit.parent), today);
        counts[index]++;
        if (completionSelection ? completionSelection(unit) : index === active) byGroup[group(unit)].push(unit);
      }
      input.min = today;
      if (input.value < today) input.value = today;
      nav.replaceChildren(...tabs.map((name, index) => {
        const tab = document.createElement("button");
        tab.type = "button";
        tab.setAttribute("aria-pressed", String(!completionSelection && index === active));
        const date = index >= 1 && index <= 3 ? " " + shiftDate(today, index - 1).slice(5) : "";
        tab.textContent = name + date + "（" + counts[index] + "）";
        tab.addEventListener("click", () => {
          completionSelection = null;
          active = index;
          message.textContent = "";
          render();
        });
        return tab;
      }));
      visible = byGroup.flat();
      return visible;
    },
    heading(unit, index, columnCount) {
      const id = group(unit);
      return index === 0 || group(visible[index - 1]) !== id
        ? '<tr class="shipping-sort-group"><th colspan="' + columnCount + '" scope="row">' + groups[id] + '</th></tr>' : "";
    },
    workDate(unit) { return scheduledDate(unit.parent); },
    destination(product, fallback) {
      const carrier = shippingCarrierName(product);
      if (!carrier || shippingKey(product.shippingRequest) !== "international") return fallback;
      const kind = product.internationalCarrier;
      return '<span class="shipping-sort-carrier ' + kind + '">' + carrier + '</span>';
    }
  };
}
