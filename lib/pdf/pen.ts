import { degrees, rgb, type Color, type PDFDocument, type PDFFont, type PDFPage } from "pdf-lib";
import { seenSize, toPdfPoint, wrapText, LINE_HEIGHT, type Frame, type Measure, type Point } from "./layout";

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
  /** Nothing is printed behind this text. A JPEG will do then, and it goes into the PDF as it is. A PNG is unpacked and packed again. */
  onWhite?: boolean;
}) => Promise<({ png: Uint8Array } | { jpeg: Uint8Array }) & { width: number; height: number }>;

export type Fonts = { regular: PDFFont; bold: PDFFont };
export type ParagraphStyle = { width: number; size: number; bold?: boolean; color?: string; align?: "left" | "right" };

export const BLACK = "#111111";

const SHAPED_BY_FONT = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]*$/u;

export function toColor(hex: string): Color {
  const n = Number.parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** How wide each word is at size 1. Asking the font takes long on a cheap phone, and the same words come again and again. */
const widths = new WeakMap<PDFFont, Map<string, number>>();

function widthOf(font: PDFFont, text: string): number {
  const known = widths.get(font) ?? new Map<string, number>();
  widths.set(font, known);
  const of = (word: string): number => {
    const width = known.get(word) ?? font.widthOfTextAtSize(word, 1);
    known.set(word, width);
    return width;
  };
  const words = text.split(" ");
  return words.reduce((sum, word) => sum + of(word), (words.length - 1) * of(" "));
}

let lastBreath = 0;
/**
 * Lets the browser draw and react now and then. On a cheap phone, the PDF takes some seconds, and the page would be
 * frozen all the time. A timer would do as well, but in a tab that is not in front, each one waits for a second.
 */
export async function breathe(): Promise<void> {
  if (performance.now() - lastBreath < 50) return;
  await new Promise<void>((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(null);
  });
  lastBreath = performance.now();
}

/** Draws on one page, in points from the top left of the page as a person sees it. */
export class Pen {
  readonly width: number;
  readonly height: number;
  /** Everything is turned around this point while `along` is at work. */
  private slant: { angle: number; left: number; top: number } | null = null;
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

  /**
   * Writes along a line that is not level, as in a photo of a form. `fall` is how far the line
   * sinks for each step to the right, and it goes through the given point.
   */
  async along<T>(fall: number, left: number, top: number, write: () => Promise<T>): Promise<T> {
    this.slant = { angle: Math.atan(fall), left, top };
    try {
      return await write();
    } finally {
      this.slant = null;
    }
  }

  private at(left: number, top: number): Point {
    if (!this.slant) return toPdfPoint(this.frame, left, top);
    const [cos, sin] = [Math.cos(this.slant.angle), Math.sin(this.slant.angle)];
    const [right, down] = [left - this.slant.left, top - this.slant.top];
    return toPdfPoint(this.frame, this.slant.left + right * cos - down * sin, this.slant.top + right * sin + down * cos);
  }

  /** PDF turns counterclockwise. A line that sinks to the right is turned clockwise. */
  private get turn() {
    return degrees(this.frame.rotation - ((this.slant?.angle ?? 0) * 180) / Math.PI);
  }

  canType(text: string): boolean {
    return SHAPED_BY_FONT.test(text) && [...text].every((c) => c === "\n" || this.glyphs.has(c.codePointAt(0)!));
  }

  measure(bold = false): Measure {
    const font = bold ? this.fonts.bold : this.fonts.regular;
    return (text, size) => widthOf(font, text) * size;
  }

  /** One line of text with its baseline at `top`. */
  type(text: string, left: number, top: number, size: number, options: { bold?: boolean; color?: string } = {}): void {
    if (!text) return;
    const { x, y } = this.at(left, top);
    this.page.drawText(text, {
      x,
      y,
      size,
      font: options.bold ? this.fonts.bold : this.fonts.regular,
      color: toColor(options.color ?? BLACK),
      rotate: this.turn,
    });
  }

  private async picture(painted: Awaited<ReturnType<TextPainter>>, left: number, top: number): Promise<void> {
    const { width, height } = painted;
    const image = await ("png" in painted ? this.doc.embedPng(painted.png) : this.doc.embedJpg(painted.jpeg));
    const { x, y } = this.at(left, top + height);
    this.page.drawImage(image, { x, y, width, height, rotate: this.turn });
  }

  line(x1: number, y1: number, x2: number, y2: number, thickness: number, color = BLACK): void {
    this.page.drawLine({
      start: this.at(x1, y1),
      end: this.at(x2, y2),
      thickness,
      color: toColor(color),
    });
  }

  /** A paragraph in any script. Returns how much height it used. */
  async paragraph(
    text: string,
    left: number,
    top: number,
    options: ParagraphStyle,
  ): Promise<number> {
    await breathe();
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
    await this.picture(picture, left + indent, top);
    return picture.height;
  }

  /** The height a paragraph would use, without drawing it. */
  async heightOf(text: string, options: ParagraphStyle): Promise<number> {
    await breathe();
    const { width, size, bold = false, color = BLACK, align = "left" } = options;
    const clean = text.normalize("NFC");
    if (this.canType(clean)) return wrapText(clean, width, size, this.measure(bold)).length * size * LINE_HEIGHT;
    return (await this.paint({ text: clean, size, bold, color, maxWidth: width, align })).height;
  }
}
