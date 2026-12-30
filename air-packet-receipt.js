export const AIR_PACKET_SIZE = "海外発送（国際エアパケット）";
export const AIR_PACKET_ADJUSTMENT_ID = "air_packet_postage";
export function isAirPacket(product, size = product?.shippingSize) {
  return product?.internationalCarrier === "air" || size === AIR_PACKET_SIZE;
}
export function normalizeAirTracking(value) {
  const number = String(value || "").normalize("NFKC").toUpperCase().replace(/[\s-]/g, "");
  if (!/^L[A-Z]\d{9}JP$/.test(number)) return "";
  const digits = number.slice(2, 11);
  const weights = [8, 6, 4, 2, 3, 5, 9, 7];
  const check = 11 - weights.reduce((sum, weight, index) => sum + weight * Number(digits[index]), 0) % 11;
  return Number(digits[8]) === (check === 10 ? 0 : check === 11 ? 5 : check) ? number : "";
}
export function airTrackingNumbers(text) {
  const normalized = String(text || "").normalize("NFKC").toUpperCase();
  const matches = normalized.match(/L\s*[A-Z](?:[\s-]*\d){9}\s*J\s*P/g) || [];
  return [...new Set(matches.map(normalizeAirTracking).filter(Boolean))];
}

function receiptTrackingNumbers(text, knownNumbers) {
  const numbers = new Set(airTrackingNumbers(text));
  const known = [...new Set(knownNumbers.map(normalizeAirTracking).filter(Boolean))];
  if (!known.length) return [...numbers];
  const raw = String(text || "").normalize("NFKC").toUpperCase();
  const tokens = raw.matchAll(/(?:^|[^A-Z0-9])([L1I_|]\s*[A-Z](?:[\s-]*[0-9OQDISZGBL|]){9}\s*J\s*P)(?![A-Z0-9])/g);
  const digitAlternatives = { O: "0", Q: "0", D: "0", I: "1", L: "1", "|": "1", Z: "2", S: "5", G: "6", B: "8" };
  for (const match of tokens) {
    const token = match[1].replace(/[\s-]/g, "");
    if (normalizeAirTracking(token)) continue;
    const hasOcrAmbiguity = token[0] !== "L" || /[^\d]/.test(token.slice(2, 11));
    if (!hasOcrAmbiguity) continue;
    const candidates = known.filter((number) => number[1] === token[1]
      && [...token.slice(2, 11)].every((char, index) => (digitAlternatives[char] || char) === number[index + 2]));
    if (candidates.length === 1) numbers.add(candidates[0]);
  }
  return [...numbers];
}

export async function extractAirTrackingFromPdf(file) {
  const url = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs";
  const pdfjs = await import(url);
  pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs";
  const document = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  try {
    const matches = new Set();
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      const text = await page.getTextContent();
      airTrackingNumbers(text.items.map((item) => item.str || "").join(" ")).forEach((number) => matches.add(number));
    }
    return matches.size === 1 ? [...matches][0] : "";
  } finally { await document.destroy(); }
}

function yenNumber(value) {
  const text = String(value || "").replace(/[,.\s]/g, "");
  return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : NaN;
}

// OCR may place weight descriptions and tracking numbers between unit-price and subtotal lines.
const receiptMoney = "(?:\\d{1,3}(?:[,.]\\s*\\d{3}|[ \t]\\d{3})+|\\d+)";
function receiptSections(text) {
  const raw = String(text || "").normalize("NFKC").replace(/\r/g, "").replace(/￥/g, "¥");
  const headings = [...raw.matchAll(/^[ \t]*領\s*収\s*書(?:[ \t]+[^\n]*)?[ \t]*$/gm)];
  if (!headings.length) return [raw]; // Manual entry may omit the heading.
  return headings.map((heading, index) => {
    const section = raw.slice(heading.index, headings[index + 1]?.index ?? raw.length);
    const end = new RegExp(`^\\s*合\\s*計\\s*¥?\\s*${receiptMoney}(?:円)?(?=\\s|$)`, "m").exec(section);
    return end ? section.slice(0, end.index + end[0].length) : section;
  });
}
function receiptAmount(block, label) {
  const expression = new RegExp(`${label}\\s*¥?\\s*(${receiptMoney})(?:円)?(?=\\s|$)`, "g");
  const values = [...block.matchAll(expression)];
  return values.length === 1 ? yenNumber(values[0][1]) : NaN;
}
function receiptSubtotal(block) {
  const forward = receiptAmount(block, "小\\s*計");
  if (Number.isFinite(forward)) return forward;
  // Drive OCR can emit the amount first and the subtotal caption on the next line.
  const reversed = [...block.matchAll(new RegExp(`(?:^|\\n)[ \\t]*¥[ \\t]*(${receiptMoney})(?:円)?[ \\t]*(?:\\n[ \\t]*)?小\\s*計(?=\\s|$)`, "g"))];
  return reversed.length === 1 ? yenNumber(reversed[0][1]) : NaN;
}
export function auditAirPacketReceipt(text, { knownNumbers = [], confirmedTotal = null } = {}) {
  const entries = new Map(), groups = [], errors = [], trackingErrors = [];
  let count = 0, total = 0, calculatedCount = 0, calculatedTotal = 0;
  let canConfirmTotal = false, totalSource = "";
  const sections = receiptSections(text);
  for (const raw of sections) {
    const countMatch = raw.match(/郵便物\s*引受\s*合計\s*通数\s*(\d+)\s*通/);
    const receiptCount = countMatch ? Number(countMatch[1]) : NaN;
    const receiptTotal = receiptAmount(raw, "(?:^|\\n)\\s*合\\s*計");
    const nonTax = receiptAmount(raw, "非\\s*課\\s*税\\s*計");
    const tax = receiptAmount(raw, "(?:^|\\n)\\s*課税計(?:\\s*\\(10%\\))?");
    count += receiptCount;
    const hasManualTotal = sections.length === 1 && Number.isSafeInteger(confirmedTotal) && confirmedTotal > 0;
    const effectiveTotal = Number.isFinite(receiptTotal) ? receiptTotal : Number.isFinite(nonTax) ? nonTax : hasManualTotal ? confirmedTotal : NaN;
    if (!Number.isFinite(receiptTotal) && Number.isFinite(nonTax)) totalSource = "非課税計から確認";
    else if (!Number.isFinite(receiptTotal) && hasManualTotal) totalSource = "原本の確認入力";
    total += effectiveTotal;
    if (!Number.isSafeInteger(receiptCount) || receiptCount <= 0 || !Number.isSafeInteger(effectiveTotal) || effectiveTotal <= 0) errors.push("領収書の合計通数・合計金額を読み取れません。");
    const taxValid = (!Number.isFinite(tax) || tax === 0) && (Number.isFinite(nonTax) ? nonTax === effectiveTotal : tax === 0 || hasManualTotal);
    if (!taxValid || (hasManualTotal && confirmedTotal !== effectiveTotal)) errors.push("領収書の非課税計・課税計と合計金額が一致しません。");
    const detail = raw.split(/郵便物\s*引受\s*合計\s*通数/)[0];
    const pricePattern = new RegExp(`(?:@|単\\s*価\\s*[:：]?)\\s*¥?\\s*(${receiptMoney})(?:円)?(?=\\s|$)`, "g");
    const headers = [...detail.matchAll(/国際\s*エア\s*パケット(?:\s*第\s*\d+)?/g)];
    const starts = headers.length ? headers : [...detail.matchAll(pricePattern)];
    if (!starts.length) errors.push("領収書の単価を読み取れません。");
    let pageCount = 0, pageTotal = 0;
    for (let index = 0; index < starts.length; index++) {
      const start = starts[index];
      const block = detail.slice(start.index, starts[index + 1]?.index ?? detail.length);
      const quantities = [...block.matchAll(/(\d+)\s*通(?!\s*数)/g)];
      const quantity = quantities.length === 1 ? Number(quantities[0][1]) : NaN;
      const marked = [...block.matchAll(pricePattern)];
      const unlabeled = [...block.slice(0, quantities[0]?.index ?? block.length).matchAll(new RegExp(`^[ \\t]*¥?\\s*(${receiptMoney})(?:円)?[ \\t]*$`, "gm"))];
      const readAmount = marked.length === 1 ? yenNumber(marked[0][1]) : marked.length === 0 && unlabeled.length === 1 ? yenNumber(unlabeled[0][1]) : NaN;
      const printedSubtotal = receiptSubtotal(block);
      const extended = receiptAmount(block, "\\d+\\s*通\\s*¥");
      const subtotal = Number.isFinite(printedSubtotal) ? printedSubtotal : extended;
      const derived = !Number.isFinite(readAmount) && marked.length <= 1 && unlabeled.length <= 1 && Number.isSafeInteger(quantity) && quantity > 0 && Number.isSafeInteger(subtotal) && subtotal > 0 && subtotal % quantity === 0;
      const amount = derived ? subtotal / quantity : readAmount;
      const calculated = amount * quantity;
      const valid = Number.isSafeInteger(amount) && amount > 0 && Number.isSafeInteger(quantity) && quantity > 0 && Number.isSafeInteger(subtotal) && subtotal === calculated
        && (!/小\s*計/.test(block) || Number.isFinite(printedSubtotal))
        && (!Number.isFinite(extended) || extended === subtotal);
      groups.push({ amount, quantity, subtotal, calculated, valid, derived });
      if (!valid) errors.push(`単価 ${Number.isFinite(amount) ? amount : "不明"} 円の通数・小計が一致しません。`);
      pageCount += quantity;
      pageTotal += subtotal;
      const numbers = receiptTrackingNumbers(block, knownNumbers);
      if (numbers.length !== quantity) trackingErrors.push(`単価 ${amount} 円：お問い合わせ番号を ${numbers.length} / ${quantity} 件取得しました。OCR結果を確認してください。`);
      for (const number of numbers) {
        if (entries.has(number)) trackingErrors.push(`お問い合わせ番号 ${number} が重複しています。`);
        else entries.set(number, amount);
      }
    }
    calculatedCount += starts.length ? pageCount : NaN;
    calculatedTotal += starts.length ? pageTotal : NaN;
    if (pageCount !== receiptCount || pageTotal !== effectiveTotal) errors.push("各小計の合計・通数が領収書の合計と一致しません。");
    canConfirmTotal = sections.length === 1 && !hasManualTotal && starts.length > 0 && groups.every((group) => group.valid)
      && pageCount === receiptCount && Number.isSafeInteger(pageTotal) && pageTotal > 0 && (!Number.isFinite(tax) || tax === 0)
      && (!Number.isFinite(receiptTotal) || receiptTotal === pageTotal) && (!Number.isFinite(nonTax) || nonTax === pageTotal)
      && (!Number.isFinite(effectiveTotal) || !taxValid);
  }
  if (entries.size !== count || [...entries.values()].reduce((sum, amount) => sum + amount, 0) !== total) trackingErrors.push("お問い合わせ番号の件数・金額が領収書の合計と一致しません。");
  return { entries, groups, count, total, calculatedCount, calculatedTotal, errors, trackingErrors, canConfirmTotal, totalSource };
}
export function parseAirPacketReceipt(text, options = {}) {
  const audit = auditAirPacketReceipt(text, options);
  if (audit.errors.length || audit.trackingErrors.length) throw new Error([...audit.errors, ...audit.trackingErrors].join(" "));
  return { entries: audit.entries, count: audit.count, total: audit.total };
}

export function linkedAirPostage(product) {
  const adjustments = product?.billingAdjustments || {};
  if (adjustments[AIR_PACKET_ADJUSTMENT_ID]) return { ...adjustments[AIR_PACKET_ADJUSTMENT_ID], id: AIR_PACKET_ADJUSTMENT_ID };
  const manual = Object.entries(adjustments).find(([, entry]) => entry?.postageSource === "preRegistered" && normalizeAirTracking(entry.airPacketTracking));
  return manual ? { ...manual[1], id: manual[0] } : null;
}

export function preRegisteredAirPostage(products) {
  return products.flatMap((product) => Object.entries(product.billingAdjustments || {}).filter(([id, entry]) => {
    const amount = Number(entry?.amount);
    const title = String(entry?.title || "");
    return id !== AIR_PACKET_ADJUSTMENT_ID && !entry?.airPacketTracking && /立替/.test(title)
      && !/商品代|仕入|購入|代引|着払/.test(title) && entry?.taxable === false
      && Number.isSafeInteger(amount) && amount > 0 && /^\d{4}-\d{2}$/.test(String(entry.targetMonth || ""));
  }).map(([id, entry]) => ({ id, productId: product.id, entry, key: JSON.stringify([product.id, id]) })));
}

export function airPacketAdjustment(number, amount, shippedDate, receipt, now, actor, previous = null) {
  if (!normalizeAirTracking(number) || !Number.isSafeInteger(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(shippedDate) || receipt?.entries?.get(number) !== amount) {
    throw new Error("国際エアパケットの送料立替金を確認できません。");
  }
  return { id: AIR_PACKET_ADJUSTMENT_ID, title: "立替金", targetMonth: shippedDate.slice(0, 7), amount, taxable: false,
    note: `国際エアパケット送料 ${shippedDate} ${number}`, airPacketTracking: number,
    receiptTotal: receipt.total, receiptCount: receipt.count, shippedDate,
    createdAt: previous?.createdAt || now, updatedAt: now, updatedBy: actor?.uid || "", updatedByEmail: actor?.email || "" };
}

export function combineAirPacketReceipts(sources, knownByMember = new Map()) {
  const entries = new Map(), owners = new Map(), files = new Set();
  let count = 0, total = 0;
  if (!sources.length) throw new Error("\u9818\u53ce\u66f8\u304c\u3042\u308a\u307e\u305b\u3093\u3002");
  for (const source of sources) {
    if (!source.memberUid || !source.fileId || files.has(source.fileId)) throw new Error(`\u9818\u53ce\u66f8\u306e\u91cd\u8907\u307e\u305f\u306f\u4f1a\u54e1\u8a2d\u5b9a\u3092\u78ba\u8a8d: ${source.name}`);
    files.add(source.fileId);
    let receipt;
    try { receipt = parseAirPacketReceipt(source.text, { knownNumbers: knownByMember.get(source.memberUid) || [], confirmedTotal: source.confirmedTotal }); }
    catch (error) { throw new Error(`${source.name}: ${error.message}`); }
    for (const [number, amount] of receipt.entries) {
      if (entries.has(number)) throw new Error(`\u9818\u53ce\u66f8\u306e\u304a\u554f\u3044\u5408\u308f\u305b\u756a\u53f7\u304c\u91cd\u8907: ${number}`);
      entries.set(number, amount);
      owners.set(number, source.memberUid);
    }
    count += receipt.count;
    total += receipt.total;
  }
  return { entries, owners, count, total };
}
