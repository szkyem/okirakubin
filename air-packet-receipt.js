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
  const text = String(value || "").replace(/[,\s]/g, "");
  return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : NaN;
}

export function parseAirPacketReceipt(text) {
  const raw = String(text || "").normalize("NFKC").replace(/\r/g, "").replace(/￥/g, "¥");
  const countMatch = raw.match(/郵便物引受合計通数\s*(\d+)\s*通/);
  const totalMatches = [...raw.matchAll(/(?:^|\n)\s*合\s*計\s*[¥]?\s*([\d,]+)\s*(?:円)?(?=\s|$)/g)];
  const nonTax = raw.match(/非課税計\s*[¥]?\s*([\d,]+)/);
  const tax = raw.match(/(?:^|\n)\s*課税計\s*(?:\(10%\))?\s*[¥]?\s*([\d,]+)/);
  const count = countMatch ? Number(countMatch[1]) : NaN;
  const total = totalMatches.length === 1 ? yenNumber(totalMatches[0][1]) : NaN;
  if (!Number.isSafeInteger(count) || count <= 0 || !Number.isSafeInteger(total) || total <= 0) {
    throw new Error("領収書の合計通数・合計金額を読み取れません。OCR結果を確認してください。");
  }
  if (!nonTax || yenNumber(nonTax[1]) !== total || (tax && yenNumber(tax[1]) !== 0)) throw new Error("領収書の非課税計と合計金額が一致しません。");
  const groupStarts = [...raw.matchAll(/@\s*([\d,]+)\s*(?:円)?\s+(\d+)\s*(?:通\s*[¥]?\s*|[¥]\s*)([\d,]+)/g)];
  if (!groupStarts.length) throw new Error("領収書の単価・通数・小計を読み取れません。");
  const entries = new Map();
  for (let i = 0; i < groupStarts.length; i++) {
    const group = groupStarts[i];
    const amount = yenNumber(group[1]), quantity = Number(group[2]), subtotal = yenNumber(group[3]);
    const block = raw.slice(group.index + group[0].length, groupStarts[i + 1]?.index ?? raw.length);
    const numbers = airTrackingNumbers(block);
    const printedSubtotal = block.match(/小\s*計\s*[¥]?\s*([\d,]+)/);
    if (printedSubtotal && yenNumber(printedSubtotal[1]) !== subtotal) throw new Error("領収書の小計が一致しません。");
    if (!Number.isSafeInteger(amount) || amount <= 0 || quantity !== numbers.length || amount * quantity !== subtotal) {
      throw new Error(`単価 ${group[1]} 円の通数・お問い合わせ番号・小計が一致しません。`);
    }
    for (const number of numbers) {
      if (entries.has(number)) throw new Error(`お問い合わせ番号 ${number} が重複しています。`);
      entries.set(number, amount);
    }
  }
  const sum = [...entries.values()].reduce((a, b) => a + b, 0);
  if (entries.size !== count || sum !== total) throw new Error("領収書の合計通数・合計金額と読み取り結果が一致しません。");
  return { entries, count, total };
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

export function combineAirPacketReceipts(sources) {
  const entries = new Map(), owners = new Map(), files = new Set();
  let count = 0, total = 0;
  if (!sources.length) throw new Error("\u9818\u53ce\u66f8\u304c\u3042\u308a\u307e\u305b\u3093\u3002");
  for (const source of sources) {
    if (!source.memberUid || !source.fileId || files.has(source.fileId)) throw new Error(`\u9818\u53ce\u66f8\u306e\u91cd\u8907\u307e\u305f\u306f\u4f1a\u54e1\u8a2d\u5b9a\u3092\u78ba\u8a8d: ${source.name}`);
    files.add(source.fileId);
    let receipt;
    try { receipt = parseAirPacketReceipt(source.text); }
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
