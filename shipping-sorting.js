const carrierNames = { air: "国際エアパケット", dhl: "DHL", fedex: "FedEx" };
const groups = ["QRコード", "国内", "海外", "集荷", "配送会社未指定"];
const dropoffNames = { post: "郵便局", seven: "セブンイレブン", family: "ファミマ" };

export function shippingDropoffName(product) {
  if (Object.hasOwn(dropoffNames, product?.prepaidLabelDropoff || "")) return dropoffNames[product.prepaidLabelDropoff];
  const memo = String(product?.prepaidLabelMemo || "");
  const matches = ["郵便局", "セブンイレブン", "ファミマ"].filter((name) => name === "ファミマ" ? /ファミマ|ファミリーマート/.test(memo) : memo.includes(name));
  return matches.length === 1 ? matches[0] : "持ち込み先未指定";
}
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

export function createShippingSorting({ shippingKey, render, save, tbody, readLocation, afterAssign }) {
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
    const kind = shippingKey(product.shippingRequest);
    if (kind === "prepaidLabel" || (kind === "return" && product.returnMethod === "label")) return 0;
    if (kind === "return" && product.returnMethod === "pickup") return 3;
    if (kind !== "international") return 1;
    if (product.internationalCarrier === "air") return 2;
    if (shippingCarrierName(product)) return 3;
    return 4;
  }
  function groupRows(key) {
    return [...tbody.querySelectorAll("[data-shipping-batch-check]:enabled")].filter((box) => {
      const unit = visible[Number(box.dataset.shippingBatchCheck)];
      if (!unit) return false;
      return key === "dropoff" ? group(unit) < 3 : String(group(unit)) === key;
    });
  }
  function syncSelection() {
    tbody.querySelectorAll("[data-shipping-group]").forEach((box) => {
      const rows = groupRows(box.dataset.shippingGroup);
      const count = rows.filter((row) => row.checked).length;
      box.disabled = !rows.length;
      box.checked = rows.length > 0 && count === rows.length;
      box.indeterminate = count > 0 && count < rows.length;
    });
  }
  tbody.addEventListener("change", (event) => {
    const box = event.target;
    if (box.matches("[data-shipping-group]")) groupRows(box.dataset.shippingGroup).forEach((row) => { row.checked = box.checked; });
    if (box.matches("[data-shipping-group], [data-shipping-batch-check]")) syncSelection();
  });
  function groupHeading(key, name, columns, major = false) {
    return `<tr class="shipping-sort-group ${major ? "shipping-sort-major" : "shipping-sort-subgroup"}"><th colspan="${columns}" scope="row"><label><input type="checkbox" data-shipping-group="${key}" aria-label="${name}を全選択・全解除"> ${name}</label></th></tr>`;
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
      if (afterAssign) {
        try {
          const result = await afterAssign(selected);
          if (result?.count || result?.failures?.length) {
            message.textContent += ` 印刷用PDF：${result.count || 0}件作成${result.failures?.length ? `／未完了${result.failures.length}件` : ""}。`;
          }
        } catch (error) {
          message.textContent += " 印刷用PDFの作成に失敗しました。再作成してください。";
        }
      }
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
      const previous = index > 0 ? group(visible[index - 1]) : -1;
      if (previous === id) return "";
      const major = id < 3 && (previous < 0 || previous >= 3) ? groupHeading("dropoff", "持ち込み発送", columnCount, true) : "";
      return major + groupHeading(String(id), groups[id], columnCount, id >= 3);
    },
    syncSelection,
    workDate(unit) { return scheduledDate(unit.parent); },
    destination(product, fallback) {
      const kind = shippingKey(product.shippingRequest);
      if (kind === "prepaidLabel" || (kind === "return" && product.returnMethod === "label")) {
        const name = shippingDropoffName(product);
        const css = name === "郵便局" ? "dropoff-post" : name === "セブンイレブン" ? "dropoff-seven" : name === "ファミマ" ? "dropoff-family" : "dropoff-unknown";
        return `<span class="shipping-sort-carrier ${css}">${name}</span>`;
      }
      const carrier = shippingCarrierName(product);
      if (!carrier || kind !== "international") return fallback;
      const carrierCode = product.internationalCarrier;
      return '<span class="shipping-sort-carrier ' + carrierCode + '">' + carrier + '</span>';
    }
  };
}
