import type { TextPainter } from "@/lib/pdf/pen";
import { LINE_HEIGHT } from "@/lib/pdf/layout";

const PIXELS_PER_POINT = 4; // About 288 dpi, sharp enough for print.
const FONTS = '"Noto Sans", "Nirmala UI", "Segoe UI", "Leelawadee UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

/** An ordinary canvas makes its PNG only when the page is idle, which can take a second in a background tab. */
const newCanvas = (): AnyCanvas =>
  typeof OffscreenCanvas === "undefined" ? document.createElement("canvas") : new OffscreenCanvas(1, 1);

async function toPng(canvas: AnyCanvas): Promise<Uint8Array> {
  const blob = await ("convertToBlob" in canvas
    ? canvas.convertToBlob({ type: "image/png" })
    : new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")));
  if (!blob) throw new Error("Could not draw text");
  return new Uint8Array(await blob.arrayBuffer());
}

/** Draws text with the browser's own fonts and shaping, for scripts the PDF font lacks. */
export const paintInBrowser: TextPainter = async ({ text, size, bold, color, maxWidth, align }) => {
  const canvas = newCanvas();
  const context = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const font = `${bold ? 700 : 400} ${size}px ${FONTS}`;
  context.font = font;
  const lines = wrap(text, maxWidth, (t) => context.measureText(t).width);
  const lineHeight = size * LINE_HEIGHT * 1.12; // These scripts reach further up and down.
  const width = Math.min(maxWidth, Math.ceil(Math.max(1, ...lines.map((l) => context.measureText(l).width)) + 2));
  const height = Math.ceil(lines.length * lineHeight);

  canvas.width = width * PIXELS_PER_POINT;
  canvas.height = height * PIXELS_PER_POINT;
  context.scale(PIXELS_PER_POINT, PIXELS_PER_POINT);
  context.font = font; // Resizing a canvas resets its settings.
  context.fillStyle = color;
  context.textBaseline = "alphabetic";
  context.textAlign = align;
  lines.forEach((line, i) => context.fillText(line, align === "right" ? width - 1 : 1, lineHeight * i + lineHeight * 0.74));

  return { png: await toPng(canvas), width, height };
};

/** Breaks at word boundaries the browser knows about, which matters for Thai and Chinese. */
function wrap(text: string, maxWidth: number, measure: (text: string) => number): string[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const { segment } of segmenter.segment(paragraph)) {
      if (line && measure(line + segment) > maxWidth) {
        lines.push(line.trimEnd());
        line = segment.trimStart();
      } else line += segment;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
