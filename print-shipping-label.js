export async function buildPrintLabel(file, numberings) {
  const numbers = String(numberings || "").trim();
  if (!numbers || numbers === "-") throw new Error("商品ナンバリングがありません。");
  const { PDFDocument, degrees } = await import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm");
  const pdf = await PDFDocument.load(await file.arrayBuffer());
  const page = pdf.getPage(0);
  const { x, y, width, height } = page.getCropBox();
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  const font = "bold 40px sans-serif";
  context.font = font;
  const numberWidth = context.measureText(numbers).width;
  context.font = "24px sans-serif";
  canvas.width = Math.min(540, Math.ceil(Math.max(numberWidth, context.measureText(file.name).width)) + 8);
  canvas.height = 93;
  context.font = font;
  context.fillStyle = "#111";
  context.textBaseline = "middle";
  context.fillText(numbers, 4, 26, canvas.width - 8);
  context.font = "24px sans-serif";
  context.fillText(file.name, 4, 67, canvas.width - 8);
  const image = await pdf.embedPng(canvas.toDataURL("image/png"));
  const scale = Math.min(0.25, 135 / image.width);
  const imageHeight = image.height * scale;
  const inset = 15;
  const origins = {
    0: [x + inset, y + height - inset - imageHeight],
    90: [x + inset + imageHeight, y + inset],
    180: [x + width - inset, y + inset + imageHeight],
    270: [x + width - inset - imageHeight, y + height - inset]
  };
  const [left, bottom] = origins[angle];
  page.drawImage(image, { x: left, y: bottom, width: image.width * scale, height: imageHeight, rotate: degrees(angle) });
  const prefix = numbers.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 70);
  return new File([await pdf.save()], `${prefix}__${file.name}`, { type: "application/pdf" });
}
