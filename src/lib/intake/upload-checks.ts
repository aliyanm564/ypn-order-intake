/**
 * Pure checks for uploads. Shared by the upload card (browser) and the
 * upload-url / process routes (server). No I/O.
 */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const PDF_MIME = "application/pdf";
const MAX_FILENAME_LENGTH = 200;

export type UploadRequest = { filename: unknown; size: unknown; type: unknown };
export type UploadCheck = { ok: true; filename: string; size: number } | { ok: false; error: string };

/** Strips any folder part and control characters; keeps the name readable. */
export function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned.length > MAX_FILENAME_LENGTH ? cleaned.slice(cleaned.length - MAX_FILENAME_LENGTH) : cleaned;
}

/**
 * Type and size check from the file's metadata, before anything is stored.
 * The real content check (magic bytes) happens in the process route,
 * because the browser can claim any type.
 */
export function checkUploadRequest(req: UploadRequest): UploadCheck {
  if (typeof req.filename !== "string" || typeof req.size !== "number" || typeof req.type !== "string") {
    return { ok: false, error: "Missing file name, size or type." };
  }
  const filename = cleanFilename(req.filename);
  if (!filename) return { ok: false, error: "Missing file name." };
  // Some browsers report an empty type; then the extension must say PDF.
  const isPdfType = req.type === PDF_MIME || (req.type === "" && /\.pdf$/i.test(filename));
  if (!isPdfType) return { ok: false, error: "Only PDF files can be uploaded." };
  if (!Number.isInteger(req.size) || req.size <= 0) return { ok: false, error: "The file is empty." };
  if (req.size > MAX_UPLOAD_BYTES) return { ok: false, error: "The file is larger than 10 MB." };
  return { ok: true, filename, size: req.size };
}

/** True when the bytes start with the PDF signature "%PDF-". */
export function isPdfMagic(bytes: Uint8Array): boolean {
  const sig = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  return bytes.length >= sig.length && sig.every((b, i) => bytes[i] === b);
}
