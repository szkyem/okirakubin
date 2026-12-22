export async function buildPrintLabel(file, numberings) {
  const numbers = String(numberings || "").trim();
  if (!numbers || numbers === "-") throw new Error("商品ナンバリングがありません。");
  const { PDFDocument, degrees, rgb } = await import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm");
  const pdf = await PDFDocument.load(await file.arrayBuffer());
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  const font = "bold 40px sans-serif";
  context.font = font;
  const numberWidth = Math.min(260, Math.ceil(context.measureText(numbers).width));
  const fileFont = "24px sans-serif";
  const fileX = 4 + numberWidth + 20;
  context.font = fileFont;
  canvas.width = Math.min(540, fileX + Math.ceil(context.measureText(file.name).width) + 4);
  canvas.height = 52;
  context.fillStyle = "#111";
  context.font = font;
  context.fillText(numbers, 4, 40, numberWidth);
  context.font = fileFont;
  context.fillText(file.name, fileX, 40, canvas.width - fileX - 4);
  const image = await pdf.embedPng(canvas.toDataURL("image/png"));
  const inset = 12;
  const headerHeight = 28;
  for (const page of pdf.getPages()) {
    const { x, y, width, height } = page.getCropBox();
    const angle = ((page.getRotation().angle % 360) + 360) % 360;
    const visibleWidth = angle === 90 || angle === 270 ? height : width;
    const scale = Math.min(0.25, 135 / image.width, (visibleWidth - 2 * inset) / image.width);
    if (scale <= 0) throw new Error("PDFの用紙サイズが小さすぎます。");
    const imageHeight = image.height * scale;

    // Add a dedicated header outside the original visible page, keeping label and barcode content intact.
    const headers = {
      0: { x, y: y + height, width, height: headerHeight },
      90: { x: x - headerHeight, y, width: headerHeight, height },
      180: { x, y: y - headerHeight, width, height: headerHeight },
      270: { x: x + width, y, width: headerHeight, height }
    };
    const header = headers[angle];
    if (!header) throw new Error("PDFの回転方向に対応できません。");
    const crop = {
      x: Math.min(x, header.x), y: Math.min(y, header.y),
      right: Math.max(x + width, header.x + header.width),
      top: Math.max(y + height, header.y + header.height)
    };
    const media = page.getMediaBox();
    const left = Math.min(media.x, crop.x);
    const bottom = Math.min(media.y, crop.y);
    page.setMediaBox(left, bottom, Math.max(media.x + media.width, crop.right) - left,
      Math.max(media.y + media.height, crop.top) - bottom);
    page.setCropBox(crop.x, crop.y, crop.right - crop.x, crop.top - crop.y);
    page.drawRectangle({ ...header, color: rgb(1, 1, 1), borderWidth: 0 });

    const origins = {
      0: [x + inset, y + height + headerHeight - inset - imageHeight],
      90: [x - headerHeight + inset + imageHeight, y + inset],
      180: [x + width - inset, y - headerHeight + inset + imageHeight],
      270: [x + width + headerHeight - inset - imageHeight, y + height - inset]
    };
    const [stampX, stampY] = origins[angle];
    page.drawImage(image, { x: stampX, y: stampY, width: image.width * scale, height: imageHeight, rotate: degrees(angle) });
  }
  const prefix = numbers.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 70);
  return new File([await pdf.save()], `${prefix}__${file.name}`, { type: "application/pdf" });
}


export async function overseasLabelRequestId(file, uid, productIds, numberings, scheduledDate) {
  const asHex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const fileDigest = asHex(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  const identity = JSON.stringify([uid, productIds.slice().sort(), numberings, scheduledDate, file.name, fileDigest]);
  const digest = asHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity)));
  return "drive_overseas_label_" + digest;
}

export async function saveDriveLabel({ file, numberings, requestId, memberFolder, build, save, encode }) {
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const storageKey = "okirakubin-label-upload-" + requestId;
  let registeredDate = today;
  try {
    const previous = localStorage.getItem(storageKey);
    if (/^\d{4}-\d{2}-\d{2}$/.test(previous || "")) registeredDate = previous;
    else localStorage.setItem(storageKey, today);
  } catch {
    // The date is still sent when browser storage is unavailable.
  }
  const printFile = await build(file, numberings);
  const saved = await save({
    fileName: printFile.name,
    fileBase64: await encode(printFile),
    memberFolder,
    scheduledDate: registeredDate,
    registeredDate,
    shipmentRequestId: requestId,
    requestId: `print_${requestId}`
  });
  const expectedUrl = /^https:\/\/drive\.google\.com\//;
  if (!saved?.ok || !/^[A-Za-z0-9_-]+$/.test(saved.fileId || "") || !expectedUrl.test(saved.fileUrl || "")) {
    throw new Error(saved?.error || "印刷用PDFをDriveに保存できませんでした。");
  }
  return { fileId: saved.fileId, fileUrl: saved.fileUrl, requestId, delivery: "drive", registeredDate: saved.registeredDate || registeredDate };
}


export async function mergeShippingLabelPdfs(files) {
  const { PDFDocument } = await import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm");
  const merged = await PDFDocument.create();
  for await (const file of files) {
    const source = await PDFDocument.load(file);
    const pages = await merged.copyPages(source, source.getPageIndices());
    pages.forEach((page) => merged.addPage(page));
  }
  return merged.save();
}


export async function saveSourceDriveLabel({ file, requestId, save, encode }) {
  const saved = await save({
    fileName: file.name,
    fileBase64: await encode(file),
    requestId: "source_" + requestId
  });
  if (!saved?.ok || !/^[A-Za-z0-9_-]+$/.test(saved.fileId || "") || !/^https:\/\/drive\.google\.com\//.test(saved.fileUrl || "")) {
    throw new Error(saved?.error || "元のPDFをDriveに保存できませんでした。");
  }
  return { fileId: saved.fileId, fileUrl: saved.fileUrl, requestId, registeredDate: saved.registeredDate, delivery: "drive", kind: "source" };
}
