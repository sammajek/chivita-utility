import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { dHashHex, hamming, looksLikeSavedPhoto, sha256Hex } from "./photo-fingerprint";

// A synthetic "photo": a gradient with a dark blob (like a strainer) at a given position.
async function picture(blobX: number, w = 640, h = 480): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#ddd"/><stop offset="1" stop-color="#555"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/><circle cx="${blobX}" cy="${h / 2}" r="${h / 4}" fill="#111"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

describe("photo fingerprints", () => {
  it("catches a re-saved, resized copy of the same picture (near-copy)", async () => {
    const a = await picture(200);
    const copy = await sharp(a).resize(320).jpeg({ quality: 60 }).toBuffer();
    expect(sha256Hex(a)).not.toBe(sha256Hex(copy));                 // not an exact copy …
    expect(hamming(await dHashHex(a), await dHashHex(copy))).toBeLessThanOrEqual(6);   // … but the same picture
  });
  it("tells different pictures apart", async () => {
    const a = await picture(150), b = await picture(500);
    expect(hamming(await dHashHex(a), await dHashHex(b))).toBeGreaterThan(6);
  });
  it("spots a saved photo with camera metadata, but not a plain live-camera frame", async () => {
    const plain = await picture(200);
    const withExif = await sharp(plain).withMetadata({ exif: { IFD0: { Make: "Phone", Model: "X" } } }).jpeg().toBuffer();
    expect(await looksLikeSavedPhoto(plain)).toBe(false);
    expect(await looksLikeSavedPhoto(withExif)).toBe(true);
  });
});
