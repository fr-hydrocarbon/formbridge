import { AppError } from "@/lib/errors";
import { fitForModel, fitsModel, renderSizeFor, type Size } from "@/lib/image/fit";
import type { Gray } from "@/lib/image/snap";
import { isHeic, isPdf, probeImage } from "@/lib/image/probe";

/**
 * Prepares pages in the browser: turns them upright, resizes them to exactly what the
 * model can read, and draws PDF pages as pictures. The original file never leaves the
 * device. Only these page images do.
 */
export type PageDraft = {
  id: string;
  name: string;
  /** Exactly the bytes the model will see. */
  bytes: Uint8Array;
  type: "image/png" | "image/jpeg";
  width: number;
  height: number;
  /** For showing the page on screen. */
  url: string;
  /** The PDF page it came from, so the print stays sharp. */
  pdf: { bytes: Uint8Array; index: number } | null;
  /** One of our own sample forms, which hold no real person's details. */
  sample?: boolean;
};

export const MAX_PAGES = 3;
const MAX_FILE_BYTES = 40_000_000;
/** Stays under the hosting limit for one request. */
const MAX_PAGE_BYTES = 4_000_000;

export async function pagesFromFile(file: File, roomFor: number): Promise<PageDraft[]> {
  if (file.size > MAX_FILE_BYTES) throw new AppError("file_too_big");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isPdf(bytes)) return pagesFromPdf(file.name, bytes, roomFor);
  if (roomFor < 1) throw new AppError("too_many_pages");

  const probe = probeImage(bytes);
  if (!probe && !isHeic(bytes)) throw new AppError("unsupported_file");
  if (
    probe &&
    (probe.type === "image/png" || probe.type === "image/jpeg") &&
    probe.orientation === 1 &&
    fitsModel(probe) &&
    bytes.length <= MAX_PAGE_BYTES
  ) {
    // Already right. Leaving it untouched also means the same photo always has the same hash.
    (await openPicture(file, bytes)).close(); // But it still has to open: half a download has the right size too.
    return [makeDraft(file.name, bytes, probe.type, probe, null)];
  }

  const picture = await openPicture(file, bytes);
  try {
    const canvas = drawSmaller(picture, fitForModel(picture));
    return [await draftFromCanvas(file.name, canvas, probe?.type === "image/png", null)];
  } finally {
    picture.close();
  }
}

/** A PDF sample whose pages were drawn in advance, so that everyone sends the same bytes. */
export function pagesFromSample(name: string, pdf: Uint8Array, images: readonly Uint8Array[]): PageDraft[] {
  return images.map((bytes, index) => {
    const probe = probeImage(bytes);
    if (probe?.type !== "image/png") throw new AppError("broken_file");
    return makeDraft(`${name} (${index + 1})`, bytes, probe.type, probe, { bytes: pdf, index });
  });
}

async function openPicture(file: Blob, bytes: Uint8Array): Promise<ImageBitmap> {
  try {
    // "from-image" applies the camera's orientation note, so the pixels end up upright.
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new AppError(isHeic(bytes) ? "heic_photo" : "broken_file");
  }
}

async function pagesFromPdf(name: string, bytes: Uint8Array, roomFor: number): Promise<PageDraft[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  // pdf.js takes ownership of the buffer it is given, so it gets a copy.
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    wasmUrl: "/pdfjs/wasm/",
  });
  try {
    const doc = await task.promise.catch((error: { name?: string }) => {
      throw new AppError(error.name === "PasswordException" ? "locked_pdf" : "broken_file");
    });
    if (doc.numPages > roomFor) throw new AppError("too_many_pages", String(doc.numPages));

    const drafts: PageDraft[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const natural = page.getViewport({ scale: 1 });
      const size = renderSizeFor(natural);
      const canvas = newCanvas(size);
      const viewport = page.getViewport({ scale: size.width / natural.width });
      await page.render({ canvas, viewport, background: "white" }).promise;
      const label = doc.numPages > 1 ? `${name} (${number})` : name;
      drafts.push(await draftFromCanvas(label, canvas, true, { bytes, index: number - 1 }));
    }
    return drafts;
  } finally {
    await task.destroy();
  }
}

/** Turns a page clockwise. The PDF original is dropped, because it still faces the old way. */
export async function turnPage(page: PageDraft, degrees: 90 | 180 | 270): Promise<PageDraft> {
  const picture = await createImageBitmap(new Blob([page.bytes as BlobPart], { type: page.type }));
  const sideways = degrees !== 180;
  const canvas = newCanvas(sideways ? { width: page.height, height: page.width } : page);
  const context = canvas.getContext("2d")!;
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((degrees * Math.PI) / 180);
  context.drawImage(picture, -page.width / 2, -page.height / 2);
  picture.close();
  return { ...(await draftFromCanvas(page.name, canvas, page.type === "image/png", null)), sample: page.sample };
}

/** The page as plain brightness, to look for printed lines and tick boxes. */
export async function grayOf(page: PageDraft): Promise<Gray> {
  const picture = await createImageBitmap(new Blob([page.bytes as BlobPart], { type: page.type }));
  const canvas = newCanvas(page);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(picture, 0, 0);
  picture.close();
  const { width, height } = canvas;
  const colours = context.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = (colours[i * 4]! * 77 + colours[i * 4 + 1]! * 150 + colours[i * 4 + 2]! * 29) >> 8;
  return { width, height, data };
}

function newCanvas({ width, height }: Size): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  return canvas;
}

/** Halves the picture until it is close, then does the last step. One big jump loses thin lines. */
function drawSmaller(picture: ImageBitmap, target: Size): HTMLCanvasElement {
  let source: CanvasImageSource = picture;
  let size: Size = { width: picture.width, height: picture.height };
  while (size.width > target.width * 2) {
    const half = { width: Math.round(size.width / 2), height: Math.round(size.height / 2) };
    source = drawAt(source, half);
    size = half;
  }
  return drawAt(source, target);
}

function drawAt(source: CanvasImageSource, size: Size): HTMLCanvasElement {
  const canvas = newCanvas(size);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white"; // Transparent areas would turn black in a JPEG.
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function draftFromCanvas(
  name: string,
  canvas: HTMLCanvasElement,
  preferPng: boolean,
  pdf: PageDraft["pdf"],
): Promise<PageDraft> {
  const attempts: [PageDraft["type"], number?][] = [
    ...(preferPng ? ([["image/png"]] as [PageDraft["type"]][]) : []),
    ["image/jpeg", 0.92],
    ["image/jpeg", 0.85],
    ["image/jpeg", 0.75],
  ];
  for (const [type, quality] of attempts) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    if (!blob) throw new AppError("broken_file");
    if (blob.size > MAX_PAGE_BYTES) continue;
    return makeDraft(name, new Uint8Array(await blob.arrayBuffer()), type, canvas, pdf);
  }
  throw new AppError("file_too_big");
}

function makeDraft(
  name: string,
  bytes: Uint8Array,
  type: PageDraft["type"],
  { width, height }: Size,
  pdf: PageDraft["pdf"],
): PageDraft {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  return { id: crypto.randomUUID(), name, bytes, type, width, height, url, pdf };
}
