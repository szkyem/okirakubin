const results = new Map();
let checking = false;

function formatPhotoFolder(value) {
  if (!value) return "未確認";
  if (value.errorLabel) return value.errorLabel;
  if (value.unavailable) return "確認不可";
  if (!value.count) return "写真なし（0枚）";
  const size = value.bytes < 1024
    ? `${value.bytes} B`
    : value.bytes < 1024 * 1024
      ? `${(value.bytes / 1024).toFixed(1)} KB`
      : `${(value.bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${value.count}枚・${size}${value.saveFailed ? "（結果の保存に失敗）" : ""}`;
}

function showPhotoFolderStatus(cell, value) {
  cell.textContent = formatPhotoFolder(value);
  const empty = value?.count === 0 && !value.unavailable && !value.errorLabel;
  cell.style.backgroundColor = empty ? "#fef3c7" : "";
  cell.style.color = empty ? "#78350f" : "";
}

export function photoFolderCell(product, escapeAttr) {
  const url = String(product.photoUrl || "").trim();
  const saved = product.photoFolderStatus;
  if (url && saved?.url === url && Number.isInteger(saved.count) && saved.count > 0 && Number.isFinite(saved.bytes) && saved.bytes > 0) {
    return `<td>${formatPhotoFolder({ count: saved.count, bytes: saved.bytes })}</td>`;
  }
  return url
    ? `<td data-photo-folder-url="${escapeAttr(url)}" data-photo-product-id="${escapeAttr(product.id)}">未確認</td>`
    : "<td>－</td>";
}

export async function refreshPhotoFolders(container, memberUid, user, callGasJson) {
  if (checking || !user || document.hidden) return;
  const cells = Array.from(container.querySelectorAll("[data-photo-folder-url]"));
  if (!cells.length) return;
  const keyFor = (cell) => JSON.stringify([user.uid, memberUid, cell.dataset.photoProductId, cell.dataset.photoFolderUrl]);
  const pending = cells.filter((cell) => {
    const value = results.get(keyFor(cell));
    showPhotoFolderStatus(cell, value);
    return !value?.count && (!value || Date.now() - value.checkedAt >= 60000);
  });
  if (!pending.length) return;
  checking = true;
  try {
    const idToken = await user.getIdToken();
    for (let offset = 0; offset < pending.length; offset += 5) {
      const batch = pending.slice(offset, offset + 5).filter((cell) => container.contains(cell));
      if (!batch.length) continue;
      batch.forEach((cell) => {
        if (results.get(keyFor(cell))?.count !== 0) cell.textContent = "確認中…";
      });
      const response = await callGasJson("checkProductPhotoFolders", {
        actorUid: user.uid,
        memberUid,
        idToken,
        productIds: batch.map((cell) => cell.dataset.photoProductId)
      }, { maxAttempts: 1, signal: AbortSignal.timeout(30000) });
      if (!response?.ok) {
        const reason = String(response?.error || "");
        const error = new Error("Photo folder request failed");
        error.photoLabel = /unsupported GAS action/i.test(reason) ? "確認不可（Apps Script未更新）"
          : /Administrator access required|token mismatch/i.test(reason) ? "確認不可（認証エラー）"
          : "確認不可（Apps Script応答エラー）";
        throw error;
      }
      const byId = new Map((response.results || []).map((result) => [result.id, result]));
      for (const cell of batch) {
        const result = byId.get(cell.dataset.photoProductId);
        const value = result?.url === cell.dataset.photoFolderUrl ? result : { unavailable: true };
        results.set(keyFor(cell), { ...value, checkedAt: Date.now() });
        showPhotoFolderStatus(cell, value);
      }
    }
  } catch (error) {
    const errorLabel = error.photoLabel || (error.name === "TimeoutError"
      ? "確認不可（応答待ちタイムアウト）" : "確認不可（通信エラー）");
    for (const cell of pending) {
      if (results.get(keyFor(cell))?.count) continue;
      results.set(keyFor(cell), { errorLabel, checkedAt: Date.now() });
      showPhotoFolderStatus(cell, { errorLabel });
    }
  } finally {
    checking = false;
  }
}
