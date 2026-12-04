// Draw at maxSide, then walk JPEG quality down to the byte budget.
// QR thumbnails have a small budget; receipts stay sharper for OCR.
export async function compressImage(
  file: File,
  maxSide: number,
  maxBytes: number,
): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let quality = 0.85;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  while (dataUrl.length > maxBytes * 1.37 && quality > 0.3) {
    quality -= 0.15;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }
  return dataUrl;
}

export const compressQrImage = (file: File) => compressImage(file, 800, 150_000);
export const compressReceiptImage = (file: File) => compressImage(file, 1400, 900_000);
