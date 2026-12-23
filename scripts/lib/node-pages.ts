import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import { fitForModel, fitsModel, renderSizeFor, type Size } from "@/lib/image/fit";
import { isPdf, probeImage } from "@/lib/image/probe";
import type { Gray } from "@/lib/image/snap";

/**
 * The same page preparation the browser does, for scripts that run in Node. Sizes come
 * from the same functions. Only the resampling filter differs, so pixels are not identical.
 */
export type NodePage = Size & { bytes: Uint8Array; type: "image/png" | "image/jpeg" };

const pdfjs = path.resolve(import.meta.dirname, "../../node_modules/pdfjs-dist");

export async function pdfToPages(bytes: Uint8Array, only?: readonly number[]): Promise<NodePage[]> {
  const task = getDocument({
    data: bytes.slice(),
    standardFontDataUrl: `${path.join(pdfjs, "standard_fonts")}/`,
    cMapUrl: `${path.join(pdfjs, "cmaps")}/`,
    cMapPacked: true,
    wasmUrl: `${path.join(pdfjs, "wasm")}/`,
    verbosity: 0,
  });
  const doc = await task.promise;
  try {
    const pages: NodePage[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      if (only && !only.includes(number)) continue;
      const page = await doc.getPage(number);
      const natural = page.getViewport({ scale: 1 });
      const size = renderSizeFor(natural);
      const canvas = createCanvas(size.width, size.height);
      await page.render({
        canvas: canvas as never,
        viewport: page.getViewport({ scale: size.width / natural.width }),
        background: "white",
      }).promise;
      pages.push({ ...size, bytes: new Uint8Array(canvas.toBuffer("image/png")), type: "image/png" });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

export async function grayOf(page: Pick<NodePage, "bytes">): Promise<Gray> {
  const { data, info } = await sharp(page.bytes).greyscale().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
}

export async function fileToPages(bytes: Uint8Array): Promise<NodePage[]> {
  if (isPdf(bytes)) return pdfToPages(bytes);
  const probe = probeImage(bytes);
  if (!probe) throw new Error("Not an image or a PDF");
  const ready = (probe.type === "image/png" || probe.type === "image/jpeg") && probe.orientation === 1 && fitsModel(probe);
  if (ready) return [{ width: probe.width, height: probe.height, bytes, type: probe.type as NodePage["type"] }];

  const upright = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true });
  const size = fitForModel(upright.info);
  const out = await sharp(upright.data).resize(size.width, size.height).flatten({ background: "white" }).jpeg({ quality: 92 }).toBuffer();
  return [{ ...size, bytes: new Uint8Array(out), type: "image/jpeg" }];
}
