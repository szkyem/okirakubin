export async function buildPrintLabel(file) {
  const { PDFDocument, degrees } = await import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm");
  const pdf = await PDFDocument.load(await file.arrayBuffer());
  const page = pdf.getPage(0);
  const { x, y, width, height } = page.getCropBox();
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  const font = "bold 32px sans-serif";
  context.font = font;
  canvas.width = Math.ceil(context.measureText(file.name).width) + 8;
  canvas.height = 48;
  context.font = font;
  context.fillStyle = "#111";
  context.textBaseline = "middle";
  context.fillText(file.name, 4, 24);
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
  return new File([await pdf.save()], file.name, { type: "application/pdf" });
}
