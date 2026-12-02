const results = new Map();
let checking = false;

function formatPhotoFolder(value) {
  if (!value) return "未確認";
  if (value.unavailable) return "確認不可";
  if (!value.count) return "写真なし（0枚）";
  const size = value.bytes < 1024
    ? `${value.bytes} B`
    : value.bytes < 1024 * 1024
      ? `${(value.bytes / 1024).toFixed(1)} KB`
      : `${(value.bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${value.count}枚・${size}${value.saveFailed ? "（結果の保存に失敗）" : ""}`;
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
    cell.textContent = formatPhotoFolder(value);
    return !value?.count && (!value || Date.now() - value.checkedAt >= 60000);
  });
  if (!pending.length) return;
  checking = true;
  try {
    const idToken = await user.getIdToken();
    for (let offset = 0; offset < pending.length; offset += 15) {
      const batch = pending.slice(offset, offset + 15).filter((cell) => container.contains(cell));
      if (!batch.length) continue;
      const response = await callGasJson("checkProductPhotoFolders", {
        actorUid: user.uid,
        memberUid,
        idToken,
        productIds: batch.map((cell) => cell.dataset.photoProductId)
      });
      const byId = new Map((response.results || []).map((result) => [result.id, result]));
      for (const cell of batch) {
        const result = byId.get(cell.dataset.photoProductId);
        const value = result?.url === cell.dataset.photoFolderUrl ? result : { unavailable: true };
        results.set(keyFor(cell), { ...value, checkedAt: Date.now() });
        cell.textContent = formatPhotoFolder(value);
      }
    }
  } catch {
    for (const cell of pending) {
      results.set(keyFor(cell), { unavailable: true, checkedAt: Date.now() });
      cell.textContent = "確認不可";
    }
  } finally {
    checking = false;
  }
}
