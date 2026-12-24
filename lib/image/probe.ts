import type { Size } from "./fit";

export type ImageType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";
export type Probe = Size & {
  type: ImageType;
  /** EXIF orientation, 1 when the pixels are already the right way up. */
  orientation: number;
};

/**
 * Reads the real type and size from the bytes. File names and Content-Type headers are
 * whatever the sender says they are, so neither is trusted.
 */
export function probeImage(bytes: Uint8Array): Probe | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    return probePng(bytes, view) ?? probeGif(bytes, view) ?? probeWebp(bytes, view) ?? probeJpeg(bytes, view);
  } catch {
    return null; // Ran off the end of a truncated file.
  }
}

/**
 * True if a PNG can have see-through parts. Some programs export black print on nothing at all,
 * and without a white sheet behind it a model may see black on black.
 */
export function maybeSeeThrough(bytes: Uint8Array): boolean {
  if (probeImage(bytes)?.type !== "image/png") return false;
  if (bytes[25] === 4 || bytes[25] === 6) return true; // The two kinds of PNG that store it for every dot.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 8 <= bytes.length; at += 12 + view.getUint32(at)) {
    const block = ascii(bytes, at + 4, 4);
    if (block === "tRNS") return true; // The others say so in a block of its own, before the picture.
    if (block === "IDAT") return false;
  }
  return false;
}

/** iPhone photos arrive as HEIC, which browsers other than Safari cannot open. */
export function isHeic(bytes: Uint8Array): boolean {
  return ascii(bytes, 4, 4) === "ftyp" && /^(heic|heix|hevc|hevx|mif1|msf1|heim|heis)$/.test(ascii(bytes, 8, 4));
}

export function isPdf(bytes: Uint8Array): boolean {
  return ascii(bytes, 0, 1024).includes("%PDF-");
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function probePng(bytes: Uint8Array, view: DataView): Probe | null {
  if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) return null;
  return { type: "image/png", width: view.getUint32(16), height: view.getUint32(20), orientation: 1 };
}

function probeGif(bytes: Uint8Array, view: DataView): Probe | null {
  if (!/^GIF8[79]a$/.test(ascii(bytes, 0, 6))) return null;
  return { type: "image/gif", width: view.getUint16(6, true), height: view.getUint16(8, true), orientation: 1 };
}

function probeWebp(bytes: Uint8Array, view: DataView): Probe | null {
  if (ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") return null;
  const base = { type: "image/webp" as const, orientation: 1 };
  switch (ascii(bytes, 12, 4)) {
    case "VP8X": {
      const u24 = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
      return { ...base, width: u24(24) + 1, height: u24(27) + 1 };
    }
    case "VP8L": {
      const bits = view.getUint32(21, true);
      return { ...base, width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    case "VP8 ":
      return { ...base, width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    default:
      return null;
  }
}

function probeJpeg(bytes: Uint8Array, view: DataView): Probe | null {
  if (view.getUint16(0) !== 0xffd8) return null;
  let orientation = 1;
  let at = 2;
  while (at < bytes.length) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at += 1; // Padding byte.
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      at += 2;
      continue;
    }
    const length = view.getUint16(at + 2);
    if (marker === 0xe1 && ascii(bytes, at + 4, 4) === "Exif") orientation = exifOrientation(view, at + 10);
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      return { type: "image/jpeg", height: view.getUint16(at + 5), width: view.getUint16(at + 7), orientation };
    }
    at += 2 + length;
  }
  return null;
}

function exifOrientation(view: DataView, tiff: number): number {
  const little = view.getUint16(tiff) === 0x4949;
  const directory = tiff + view.getUint32(tiff + 4, little);
  const entries = view.getUint16(directory, little);
  for (let i = 0; i < entries; i++) {
    const entry = directory + 2 + i * 12;
    if (view.getUint16(entry, little) === 0x0112) {
      const value = view.getUint16(entry + 8, little);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}
