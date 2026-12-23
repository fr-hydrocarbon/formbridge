import { degrees, rgb, type Color, type PDFDocument, type PDFFont, type PDFPage } from "pdf-lib";
import { seenSize, toPdfPoint, wrapText, LINE_HEIGHT, type Frame, type Measure } from "./layout";

/**
 * Draws text that the embedded font cannot. Arabic, Bengali, Hindi and Thai need real text
 * shaping, which a PDF library does not do, but every browser does it well. The browser
 * draws such text as a sharp picture and the picture goes on the page.
 */
export type TextPainter = (request: {
  text: string;
  size: number;
  bold: boolean;
  color: string;
  maxWidth: number;
  align: "left" | "right";
}) => Promise<{ png: Uint8Array; width: number; height: number }>;

export type Fonts = { regular: PDFFont; bold: PDFFont };

export const BLACK = "#111111";

const SHAPED_BY_FONT = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]*$/u;

export function toColor(hex: string): Color {
  const n = Number.parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Draws on one page, in points from the top left of the page as a person sees it. */
export class Pen {
  readonly width: number;
  readonly height: number;
  private readonly glyphs: ReadonlySet<number>;

  constructor(
    private readonly doc: PDFDocument,
    readonly page: PDFPage,
    private readonly frame: Frame,
    private readonly fonts: Fonts,
    private readonly paint: TextPainter,
    glyphs?: ReadonlySet<number>,
  ) {
    ({ width: this.width, height: this.height } = seenSize(frame));
    this.glyphs = glyphs ?? new Set(fonts.regular.getCharacterSet());
  }

  canType(text: string): boolean {
    return SHAPED_BY_FONT.test(text) && [...text].every((c) => c === "\n" || this.glyphs.has(c.codePointAt(0)!));
  }

  measure(bold = false): Measure {
    const font = bold ? this.fonts.bold : this.fonts.regular;
    return (text, size) => font.widthOfTextAtSize(text, size);
  }

  /** One line of text with its baseline at `top`. */
  type(text: string, left: number, top: number, size: number, options: { bold?: boolean; color?: string } = {}): void {
    if (!text) return;
    const { x, y } = toPdfPoint(this.frame, left, top);
    this.page.drawText(text, {
      x,
      y,
      size,
      font: options.bold ? this.fonts.bold : this.fonts.regular,
      color: toColor(options.color ?? BLACK),
      rotate: degrees(this.frame.rotation),
    });
  }

  async picture(png: Uint8Array, left: number, top: number, width: number, height: number): Promise<void> {
    const image = await this.doc.embedPng(png);
    const { x, y } = toPdfPoint(this.frame, left, top + height);
    this.page.drawImage(image, { x, y, width, height, rotate: degrees(this.frame.rotation) });
  }

  line(x1: number, y1: number, x2: number, y2: number, thickness: number, color = BLACK): void {
    this.page.drawLine({
      start: toPdfPoint(this.frame, x1, y1),
      end: toPdfPoint(this.frame, x2, y2),
      thickness,
      color: toColor(color),
    });
  }

  /** A paragraph in any script. Returns how much height it used. */
  async paragraph(
    text: string,
    left: number,
    top: number,
    options: { width: number; size: number; bold?: boolean; color?: string; align?: "left" | "right" },
  ): Promise<number> {
    const { width, size, bold = false, color = BLACK, align = "left" } = options;
    const clean = text.normalize("NFC");
    if (this.canType(clean)) {
      const measure = this.measure(bold);
      const lines = wrapText(clean, width, size, measure);
      lines.forEach((line, i) => {
        const indent = align === "right" ? width - measure(line, size) : 0;
        this.type(line, left + indent, top + size * (0.95 + i * LINE_HEIGHT), size, { bold, color });
      });
      return lines.length * size * LINE_HEIGHT;
    }
    const picture = await this.paint({ text: clean, size, bold, color, maxWidth: width, align });
    const indent = align === "right" ? width - picture.width : 0;
    await this.picture(picture.png, left + indent, top, picture.width, picture.height);
    return picture.height;
  }

  /** The height a paragraph would use, without drawing it. */
  async heightOf(text: string, options: { width: number; size: number; bold?: boolean }): Promise<number> {
    const clean = text.normalize("NFC");
    if (this.canType(clean)) {
      return wrapText(clean, options.width, options.size, this.measure(options.bold)).length * options.size * LINE_HEIGHT;
    }
    const picture = await this.paint({
      text: clean,
      size: options.size,
      bold: options.bold ?? false,
      color: BLACK,
      maxWidth: options.width,
      align: "left",
    });
    return picture.height;
  }
}
