/** Vercel refuses request bodies over about 4.5 MB, and base64 adds a third to the file. */
const UPLOAD_BYTES = 3_000_000;

/** Returns the file itself when small enough, else a smaller copy made in the browser. */
export async function shrinkImage(file: File): Promise<Blob> {
  if (file.size <= UPLOAD_BYTES) return file;
  const source = await createImageBitmap(file);
  try {
    // JPEG has no transparency, so the other formats become WebP.
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp";
    for (const side of [2400, 1800, 1200]) {
      const scale = Math.min(1, side / Math.max(source.width, source.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(source.width * scale);
      canvas.height = Math.round(source.height * scale);
      canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
      if (blob && blob.size <= UPLOAD_BYTES) return blob;
    }
  } finally {
    source.close();
  }
  throw new Error("Không thu nhỏ được ảnh xuống dưới 3 MB. Hãy giảm kích thước ảnh rồi thử lại.");
}
