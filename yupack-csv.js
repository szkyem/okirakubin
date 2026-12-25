export function parseYupackCsv(bytes) {
  let text;
  const data = new Uint8Array(bytes);
  if (data[0] === 0xff && data[1] === 0xfe) text = new TextDecoder("utf-16le").decode(data);
  else if (data[0] === 0xfe && data[1] === 0xff) text = new TextDecoder("utf-16be").decode(data);
  else {
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(data); }
    catch { text = new TextDecoder("shift_jis", { fatal: true }).decode(data); }
  }
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === ',') { row.push(field); field = ""; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((value) => value.trim())) rows.push(row);
      row = []; field = "";
    } else field += ch;
  }
  if (quoted) throw new Error("CSVの引用符が閉じられていません。");
  row.push(field);
  if (row.some((value) => value.trim())) rows.push(row);
  if (!rows.length) throw new Error("CSVにデータがありません。");
  if (/お問い合わせ|問合せ|追跡|送り状/.test(rows[0][0])) rows.shift();
  if (rows.some((fields) => fields.length !== 5)) throw new Error("CSVはA～E列の5列で出力してください。");
  return rows.map(([number, date, postal, address, name], index) => ({
    number: normalizeNumber(number), date: normalizeDate(date), postal: normalizePostal(postal),
    address: String(address || "").trim(), name: normalizeName(name), row: index + 1
  }));
}

function normalizeNumber(value) {
  const text = String(value || "").normalize("NFKC").trim();
  return /^[0-9 -]+$/.test(text) ? text.replace(/[ -]/g, "") : "";
}
function normalizeDate(value) {
  const text = String(value || "").normalize("NFKC").trim();
  const parts = text.match(/^(\d{4})(?:[-/.年](\d{1,2})[-/.月](\d{1,2})日?|(?:(\d{2})(\d{2})))$/);
  if (!parts) return "";
  const date = `${parts[1]}-${String(parts[2] || parts[4]).padStart(2, "0")}-${String(parts[3] || parts[5]).padStart(2, "0")}`;
  const time = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? date : "";
}
function normalizePostal(value) {
  const digits = String(value || "").normalize("NFKC").replace(/[〒\s‐‑‒–—―−-]/g, "");
  return /^\d{7}$/.test(digits) ? digits : "";
}
function normalizeName(value) {
  return String(value || "").normalize("NFKC").replace(/\s/g, "").replace(/(?:様|御中|殿)$/, "").toLowerCase();
}
const recipientKey = (postal, name) => JSON.stringify([postal, name]);

export function matchYupackCsv(records, date, shipments) {
  const selected = records.filter((record) => record.date === date);
  const byRecipient = new Map(), byNumber = new Map(), byDestination = new Map(), byPostal = new Set();
  for (const record of selected) {
    const recipient = recipientKey(record.postal, record.name);
    if (!byRecipient.has(recipient)) byRecipient.set(recipient, new Set());
    byRecipient.get(recipient).add(record.number);
    if (!byNumber.has(record.number)) byNumber.set(record.number, new Set());
    byNumber.get(record.number).add(recipient);
  }
  for (const shipment of shipments) {
    const postal = normalizePostal(shipment.postal);
    const name = normalizeName(shipment.name);
    if (!postal || !name || name === "-") continue;
    byPostal.add(postal);
    const recipient = recipientKey(postal, name);
    if (!byDestination.has(recipient)) byDestination.set(recipient, []);
    byDestination.get(recipient).push(shipment);
  }
  const result = [], seen = new Set();
  for (const record of selected) {
    const recipient = recipientKey(record.postal, record.name);
    const unique = JSON.stringify([record.number, recipient]);
    if (seen.has(unique)) continue;
    seen.add(unique);
    const candidates = byDestination.get(recipient) || [];
    let shipment = null, issue = "";
    if (!/^\d{12}$/.test(record.number) || !record.postal || !record.name) issue = "CSVのお問い合わせ番号・郵便番号・氏名を確認してください";
    else if (byRecipient.get(recipient).size !== 1 || byNumber.get(record.number).size !== 1) issue = "CSVに同じ宛先の複数番号、または重複番号があります";
    else if (candidates.length > 1) issue = "発送待ち情報に同じ郵便番号・氏名の商品が複数あります";
    else if (candidates.length === 1) shipment = candidates[0];
    else if (byPostal.has(record.postal)) issue = "発送待ち情報の郵便番号は一致、発送先氏名が不一致";
    else issue = "発送待ち情報の郵便番号に一致なし";
    result.push({ record, shipment, issue });
  }
  return { result, otherDates: records.length - selected.length, invalidDates: records.filter((record) => !record.date).length };
}
