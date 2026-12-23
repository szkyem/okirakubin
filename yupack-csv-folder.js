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

async function storedFolder(handle) {
  const db = await folderDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, handle ? "readwrite" : "readonly");
      const store = transaction.objectStore(storeName);
      const request = handle ? store.put(handle, folderKey) : store.get(folderKey);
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
