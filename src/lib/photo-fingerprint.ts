import { createHash } from "node:crypto";
import sharp from "sharp";

/**
 * Fingerprints for maintenance-point photos (server only).
 * - sha256: exact copy of the same file.
 * - dHash: 64-bit "difference hash" of a 9×8 greyscale thumbnail. Re-saved, resized or slightly re-compressed copies of
 *   the same picture differ by only a few bits, so near-copies are caught too.
 */
export function sha256Hex(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export async function dHashHex(buf: Buffer): Promise<string> {
  const px = await sharp(buf).rotate().greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? "1" : "0";
  let hex = "";
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export function hamming(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

/**
 * True when the file carries camera metadata (EXIF make/model/date) — i.e. it is a saved photo from a gallery or file,
 * not a frame from the app's live camera (canvas images have no EXIF).
 */
export async function looksLikeSavedPhoto(buf: Buffer): Promise<boolean> {
  const m = await sharp(buf).metadata();
  return !!m.exif;
}
