const columns = ["発送予定日", "お届け先郵便番号", "お届け先住所1", "お届け先住所2", "お届け先名称1", "お届け先電話番号", "品名", "配達希望時間帯", "ご依頼主郵便番号", "ご依頼主住所1", "ご依頼主住所2", "ご依頼主名称1", "ご依頼主電話番号"];
const timeCodes = { "": "00", "指定なし": "00", "希望なし": "00", "午前中": "01", "12-14時": "12", "14-16時": "14", "16-18時": "16", "18-20時": "18", "19-21時": "19", "12:00-14:00": "12", "14:00-16:00": "14", "16:00-18:00": "16", "18:00-20:00": "18", "19:00-21:00": "19" };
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
    const bytes = map.get(char);
    if (!bytes) throw new Error(`Shift-JISで表せない文字「${char}」があります。`);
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
function partyFields(value, label, sender = false) {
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
  const address1 = fit(combined, 32);
  const remainder = combined.slice(address1.length);
  const address2 = [remainder, building].filter(Boolean).join(" ");
  checkLength(address2, 32, `${label}住所2`);
  checkLength(name, 32, `${label}名称1`);
  return [postal, address1, address2, name, phone];
}
export function buildYupackExportRow({ destination, origin, date, goods }) {
  const dest = destination || {};
  const recipient = partyFields(dest, "お届け先");
  const sender = partyFields(origin, "ご依頼主", true);
  const productName = text(goods);
  if (!productName) throw new Error("品名を入力してください。");
  checkLength(productName, 30, "品名");
  const shippingDate = text(date).replace(/-/g, "");
  if (shippingDate && !/^\d{8}$/.test(shippingDate)) throw new Error("発送予定日の形式が正しくありません。");
  const rawTime = text(dest.deliveryTime).normalize("NFKC");
  const time = Object.hasOwn(timeCodes, rawTime) ? timeCodes[rawTime] : ["00", "01", "12", "14", "16", "18", "19"].includes(rawTime) ? rawTime : "";
  if (!time) throw new Error("配達希望時間帯を確認してください。");
  return [shippingDate, ...recipient, productName, time, ...sender];
}
export function suggestedYupackGoods(value) {
  return fit(text(value), 30);
}
export function createYupackExport(rows) {
  const cell = (value) => `"${String(value).replace(/"/g, '""')}"`;
  const csv = [columns, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
  return encodeShiftJis(csv);
}
