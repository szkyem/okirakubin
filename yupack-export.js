const fixedFields = {
  "郵便種別": "0",                         // ゆうパック
  "元／着払／代引": "0",                   // 元払い
  "送り状種別": "1100780",                // ゆうパックシート（A4・2宛分）
  "重量ゆうパック区分": "0",
  "お届け予定メール利用区分": "0",
  "ご不在連絡メール利用区分": "0",
  "お届け完了メール利用区分": "0",
  "こわれもの区分": "1",
  "逆さま厳禁区分": "1",
  "下積み厳禁区分": "1",
  "保冷種別": "0",
  "ゆうパック複数個割引": "0",
  "ゆうパック同一割引": "0",
  "ご依頼主 集荷先と同一区分": "0"
};
const columns = [
  "発送予定日",
  "お届け先郵便番号", "お届け先住所1", "お届け先住所2", "お届け先住所3", "お届け先名称1", "お届け先名称2", "お届け先電話番号",
  "ご依頼主郵便番号", "ご依頼主住所1", "ご依頼主住所2", "ご依頼主住所3", "ご依頼主名称1", "ご依頼主名称2", "ご依頼主電話番号",
  "品名", "配達希望日", "配達希望時間帯",
  ...Object.keys(fixedFields)
];
// Native ゆうプリR import codes from the Japan Post input/output interface specification.
const timeCodes = { "": "00", "指定なし": "00", "希望なし": "00", "午前中": "51", "12-14時": "52", "14-16時": "53", "16-18時": "54", "18-20時": "55", "19-21時": "57", "12:00-14:00": "52", "14:00-16:00": "53", "16:00-18:00": "54", "18:00-20:00": "55", "19:00-21:00": "57", "00": "00", "01": "51", "12": "52", "14": "53", "16": "54", "18": "55", "19": "57", "51": "51", "52": "52", "53": "53", "54": "54", "55": "55", "57": "57" };
let encodingMap;
function shiftJisMap() {
  if (encodingMap) return encodingMap;
  const decoder = new TextDecoder("shift_jis", { fatal: true });
  const map = new Map();
  const add = (bytes) => {
    try {
      const char = decoder.decode(Uint8Array.from(bytes));
      if ([...char].length === 1 && !map.has(char)) map.set(char, bytes);
    } catch { /* Invalid Shift-JIS byte sequence. */ }
  };
  for (let b = 0; b <= 0x7f; b++) add([b]);
  for (let b = 0xa1; b <= 0xdf; b++) add([b]);
  for (const [start, end] of [[0x81, 0x9f], [0xe0, 0xfc]]) {
    for (let lead = start; lead <= end; lead++) {
      for (let trail = 0x40; trail <= 0xfc; trail++) if (trail !== 0x7f) add([lead, trail]);
    }
  }
  encodingMap = map;
  return map;
}
export function encodeShiftJis(text) {
  const map = shiftJisMap(), output = [];
  for (const char of String(text)) {
    const bytes = map.get(char) || [0x20];
    output.push(...bytes);
  }
  return Uint8Array.from(output);
}
function text(value) { return String(value ?? "").replace(/[\r\n\t]+/g, " ").trim(); }
function fit(textValue, maximum) {
  let value = "", length = 0;
  for (const char of textValue) {
    const size = encodeShiftJis(char).length;
    if (length + size > maximum) break;
    value += char;
    length += size;
  }
  return value;
}
function checkLength(value, bytes, label) {
  if (encodeShiftJis(value).length > bytes) throw new Error(`${label}が全角${bytes / 2}文字相当を超えています。`);
  return value;
}
function splitAddress(street, building, label) {
  const maximum = 32;
  const lines = [];
  let remaining = [street, building].filter(Boolean).join(" ");
  // Keep the separate building field on its own line whenever space permits.
  if (building && encodeShiftJis(street).length <= maximum && encodeShiftJis(building).length <= maximum * 2) {
    lines.push(street);
    remaining = building;
  }
  while (remaining && lines.length < 3) {
    const prefix = fit(remaining, maximum);
    let line = prefix;
    if (prefix.length < remaining.length) {
      // Prefer the last whitespace boundary that still leaves room for the rest.
      const boundary = prefix.search(/\s+\S*$/u);
      if (boundary > 0) {
        const tail = remaining.slice(boundary).trimStart();
        if (encodeShiftJis(tail).length <= maximum * (2 - lines.length)) {
          line = prefix.slice(0, boundary);
        }
      }
    }
    lines.push(line.trimEnd());
    remaining = remaining.slice(line.length).trimStart();
  }
  if (remaining) throw new Error(`${label}住所が住所1〜3の合計上限（全角48文字相当）を超えています。`);
  while (lines.length < 3) lines.push("");
  return lines;
}
function partyFields(value, label, sender = false, numberings = []) {
  const dest = value || {};
  const postal = text(dest.postalCode || dest.zip).normalize("NFKC").replace(/[〒\s‐‑‒–—―−-]/g, "");
  const name = text(sender ? (dest.senderName || dest.recipientName || dest.name) : (dest.name || dest.recipientName || dest.senderName)).replace(/\s*(?:様|御中|殿)$/, "");
  const phoneText = text(dest.phone || dest.telephone || dest.phoneNumber).normalize("NFKC").replace(/[\s‐‑‒–—―−]/g, "-");
  const phone = /^-*$/.test(phoneText) ? "" : phoneText;
  const prefecture = text(dest.prefecture), street = text(dest.address || dest.address1), building = text(dest.building || dest.address2);
  if (!/^\d{7}$/.test(postal)) throw new Error(`${label}郵便番号は半角数字7桁で入力してください。`);
  if (!name) throw new Error(`${label}氏名が不足しています。`);
  if (!street) throw new Error(`${label}住所が不足しています。`);
  if (phone && (!/^[\d-]{1,15}$/.test(phone) || !/\d/.test(phone))) throw new Error(`${label}電話番号は半角数字・ハイフン15文字以内で入力してください。`);
  const combined = prefecture && !street.startsWith(prefecture) ? prefecture + street : street;
  const addresses = splitAddress(combined, building, label);
  checkLength(name, 32, `${label}名称1`);
  const numbers = numberings.map(text).filter(Boolean);
  const suffix = numbers.length ? `(${numbers.join(" / ")})` : "";
  const fullName = name + suffix;
  const name1 = encodeShiftJis(fullName).length <= 32 ? fullName
    : encodeShiftJis(suffix).length <= 32 ? name : fit(fullName, 32);
  const name2 = fullName.slice(name1.length);
  checkLength(name2, 32, `${label}名称2`);
  return [postal, ...addresses, name1, name2, phone];
}
export function buildYupackExportRow({ destination, origin, date, goods, numberings = [] }) {
  const dest = destination || {};
  const recipient = partyFields(dest, "お届け先");
  const sender = partyFields(origin, "ご依頼主", true, numberings);
  const productName = text(goods);
  if (!productName) throw new Error("品名を入力してください。");
  checkLength(productName, 30, "品名");
  const shippingDate = text(date).replace(/-/g, "");
  if (shippingDate && !/^\d{8}$/.test(shippingDate)) throw new Error("発送予定日の形式が正しくありません。");
  const rawTime = text(dest.deliveryTime).normalize("NFKC");
  const time = Object.hasOwn(timeCodes, rawTime) ? timeCodes[rawTime] : "";
  if (!time) throw new Error("配達希望時間帯を確認してください。");
  const deliveryDate = text(dest.deliveryDate).normalize("NFKC").replace(/[-/]/g, "");
  if (deliveryDate && !/^\d{8}$/.test(deliveryDate)) throw new Error("配達希望日の形式が正しくありません。");
  if (deliveryDate && shippingDate && deliveryDate < shippingDate) throw new Error("配達希望日が発送予定日より前になっています。");
  return [shippingDate, ...recipient, ...sender, productName, deliveryDate, time, ...Object.values(fixedFields)];
}
export function suggestedYupackGoods(value) {
  return fit(text(value), 30);
}
export function createYupackExport(rows) {
  const cell = (value) => `"${String(value).replace(/"/g, '""')}"`;
  const csv = [columns, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
  return encodeShiftJis(csv);
}
