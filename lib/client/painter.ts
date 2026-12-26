import type { TextPainter } from "@/lib/pdf/pen";
import { LINE_HEIGHT } from "@/lib/pdf/layout";

const PIXELS_PER_POINT = 4; // About 288 dpi, sharp enough for print.
const FONTS = '"Noto Sans", "Nirmala UI", "Segoe UI", "Leelawadee UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';

/**
 * `toBlob` and `convertToBlob` wait for a moment when the browser has nothing else to do, up
 * to a second for every picture, and a sheet in Arabic has thirty of them. This one does not wait.
 */
function toFile(canvas: HTMLCanvasElement, type: "image/png" | "image/jpeg"): Uint8Array {
  const [head, data] = canvas.toDataURL(type, 0.95).split(",");
  if (!head!.startsWith(`data:${type}`) || !data) throw new Error("Could not draw text");
  const letters = atob(data);
  const bytes = new Uint8Array(letters.length);
  for (let i = 0; i < letters.length; i++) bytes[i] = letters.charCodeAt(i);
  return bytes;
}

/** Decides on which side the full stop goes, and the order of names in another alphabet. */
function directionFor(text: string, align: "left" | "right"): "ltr" | "rtl" {
  const isRightToLeft = align === "right" ? /[\p{Script=Arabic}\p{Script=Hebrew}]/u : /^\P{L}*[\p{Script=Arabic}\p{Script=Hebrew}]/u;
  return isRightToLeft.test(text) ? "rtl" : "ltr";
}

/** Draws text with the browser's own fonts and shaping, for scripts the PDF font lacks. */
export const paintInBrowser: TextPainter = async ({ text, size, bold, color, maxWidth, align, onWhite }) => {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const font = `${bold ? 700 : 400} ${size}px ${FONTS}`;
  context.font = font;
  const lines = wrap(text, maxWidth, (t) => context.measureText(t).width);
  // Hindi reaches far up and Urdu far down, so the font says how much room a line needs.
  const sizes = lines.map((line) => context.measureText(line));
  const above = Math.max(0, ...sizes.map((m) => m.actualBoundingBoxAscent)) + 0.5;
  const below = Math.max(0, ...sizes.map((m) => m.actualBoundingBoxDescent)) + 0.5;
  const lineHeight = Math.max(size * LINE_HEIGHT * 1.12, above + below);
  const baseline = Math.min(Math.max(lineHeight * 0.74, above), lineHeight - below);
  const width = Math.min(maxWidth, Math.ceil(Math.max(1, ...sizes.map((m) => m.width)) + 2));
  const height = Math.ceil(lines.length * lineHeight);

  canvas.width = width * PIXELS_PER_POINT;
  canvas.height = height * PIXELS_PER_POINT;
  if (onWhite) {
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.scale(PIXELS_PER_POINT, PIXELS_PER_POINT);
  context.font = font; // Resizing a canvas resets its settings.
  context.fillStyle = color;
  context.textBaseline = "alphabetic";
  context.textAlign = align;
  context.direction = directionFor(text, align);
  lines.forEach((line, i) => context.fillText(line, align === "right" ? width - 1 : 1, lineHeight * i + baseline));

  const picture = onWhite ? { jpeg: toFile(canvas, "image/jpeg") } : { png: toFile(canvas, "image/png") };
  canvas.width = canvas.height = 0; // Phones allow only so much memory for canvases.
  return { ...picture, width, height };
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
