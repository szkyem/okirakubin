const databaseName = "okirakubin-local-csv";
const storeName = "folders";
const folderKey = "yupack-export";

async function folderDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function storedFolder(handle, key = folderKey) {
  const db = await folderDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, handle ? "readwrite" : "readonly");
      const store = transaction.objectStore(storeName);
      const request = handle ? store.put(handle, key) : store.get(key);
      transaction.oncomplete = () => resolve(handle || request.result || null);
      transaction.onerror = () => reject(transaction.error || request.error);
      transaction.onabort = () => reject(transaction.error || new Error("フォルダ設定を保存できませんでした。"));
    });
  } finally {
    db.close();
  }
}

export function supportsCsvFolder() {
  return typeof window.showDirectoryPicker === "function" && typeof indexedDB !== "undefined";
}

export async function loadCsvFolder() {
  return supportsCsvFolder() ? storedFolder() : null;
}

export async function chooseCsvFolder() {
  if (!supportsCsvFolder()) throw new Error("このブラウザでは保存先フォルダを記憶できません。CSVを直接選択してください。");
  const handle = await window.showDirectoryPicker({ id: "okirakubin-yupack", mode: "read" });
  await storedFolder(handle);
  return handle;
}

export async function latestCsvFile(handle) {
  if (!handle) throw new Error("初回にCSVの保存先フォルダを設定してください。");
  const options = { mode: "read" };
  if (await handle.queryPermission(options) !== "granted" && await handle.requestPermission(options) !== "granted") {
    throw new Error("保存先フォルダへのアクセスを許可してから再度照合してください。");
  }
  let latest = null;
  for await (const entry of handle.values()) {
    if (entry.kind !== "file" || !/\.csv$/i.test(entry.name)) continue;
    const file = await entry.getFile();
    if (!latest || file.lastModified > latest.lastModified ||
      (file.lastModified === latest.lastModified && file.name.localeCompare(latest.name, "ja", { numeric: true }) > 0)) {
      latest = file;
    }
  }
  if (!latest) throw new Error("設定済みのフォルダにCSVファイルがありません。出力先を確認してください。");
  return latest;
}

const exportFolderKey = "yupack-import-output";

export async function loadCsvExportFolder() {
  return supportsCsvFolder() ? storedFolder(undefined, exportFolderKey) : null;
}

export async function chooseCsvExportFolder() {
  if (!supportsCsvFolder()) throw new Error("このブラウザでは出力先フォルダの記憶に対応していません。");
  const handle = await window.showDirectoryPicker({ id: "okirakubin-yupack-output", mode: "readwrite" });
  const inputFolder = await loadCsvFolder();
  if (inputFolder && await handle.isSameEntry(inputFolder)) throw new Error("追跡番号CSVの読み込み先とは異なる出力先フォルダを選択してください。");
  await storedFolder(handle, exportFolderKey);
  return handle;
}

export async function writeCsvExports(handle, files, confirmOverwrite) {
  if (!handle) throw new Error("初回にCSV出力先フォルダを設定してください。");
  const options = { mode: "readwrite" };
  if (await handle.queryPermission(options) !== "granted" && await handle.requestPermission(options) !== "granted") {
    throw new Error("CSV出力先フォルダへの書き込みを許可してください。");
  }
  const inputFolder = await loadCsvFolder();
  if (inputFolder && await handle.isSameEntry(inputFolder)) throw new Error("追跡番号CSVの読み込み先とは異なる出力先フォルダを設定してください。");
  const existing = [];
  for (const file of files) {
    try { await handle.getFileHandle(file.name); existing.push(file.name); }
    catch (error) { if (error.name !== "NotFoundError") throw error; }
  }
  if (existing.length && !confirmOverwrite(existing)) return false;
  for (const file of files) {
    const entry = await handle.getFileHandle(file.name, { create: true });
    const writable = await entry.createWritable();
    try { await writable.write(file.bytes); await writable.close(); }
    catch (error) { await writable.abort().catch(() => {}); throw error; }
  }
  return true;
}
