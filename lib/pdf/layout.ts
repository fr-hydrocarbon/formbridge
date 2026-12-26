/** Placing text on a page. Pure arithmetic, no PDF library in here. */

export type Rotation = 0 | 90 | 180 | 270;

/**
 * Where a page image sits in PDF space. PDF counts from the bottom left and may store a
 * page sideways with a note to turn it. Everything else in the app thinks in distances
 * from the top left of the page as a person sees it.
 */
export type Frame = { x: number; y: number; width: number; height: number; rotation: Rotation };

export type Point = { x: number; y: number };

export const toRotation = (angle: number): Rotation => ((((Math.round(angle / 90) * 90) % 360) + 360) % 360) as Rotation;

export function seenSize(frame: Frame): { width: number; height: number } {
  const turned = frame.rotation === 90 || frame.rotation === 270;
  return turned ? { width: frame.height, height: frame.width } : { width: frame.width, height: frame.height };
}

/** A point measured from the top left of the page as seen, in PDF coordinates. */
export function toPdfPoint(frame: Frame, left: number, top: number): Point {
  switch (frame.rotation) {
    case 0:
      return { x: frame.x + left, y: frame.y + frame.height - top };
    case 90:
      return { x: frame.x + top, y: frame.y + left };
    case 180:
      return { x: frame.x + frame.width - left, y: frame.y + top };
    case 270:
      return { x: frame.x + frame.width - top, y: frame.y + frame.height - left };
  }
}

const LETTER = { width: 612, height: 792 };
const A4 = { width: 595.28, height: 841.89 };

/** Picks the paper that a photo or scan was most likely taken of, and centres it there. */
export function paperFor(image: { width: number; height: number }): { paper: { width: number; height: number }; frame: Frame } {
  const wide = image.width > image.height;
  const shape = image.width / image.height;
  const candidates = [LETTER, A4].map((p) => (wide ? { width: p.height, height: p.width } : p));
  const paper = candidates.reduce((best, p) =>
    Math.abs(p.width / p.height - shape) < Math.abs(best.width / best.height - shape) ? p : best,
  );
  const scale = Math.min(paper.width / image.width, paper.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    paper,
    frame: { x: (paper.width - width) / 2, y: (paper.height - height) / 2, width, height, rotation: 0 },
  };
}

export type Measure = (text: string, size: number) => number;

export const LINE_HEIGHT = 1.22;

/** Breaks text into lines that fit. A single word that is too long is split. */
export function wrapText(text: string, maxWidth: number, size: number, measure: Measure): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined, size) <= maxWidth) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      if (measure(word, size) <= maxWidth) {
        line = word;
        continue;
      }
      for (const char of word) {
        if (line && measure(line + char, size) > maxWidth) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

export const MIN_SIZE = 6.5;
export const MAX_SIZE = 12;

export type Fitted = { size: number; lines: string[] };

/**
 * The largest type size at which the text fits the space. Returns null if it would have to
 * be too small to read. Printing half an answer is worse than printing none.
 */
export function fitText(text: string, width: number, height: number, measure: Measure): Fitted | null {
  // Boxes on forms are drawn a little tighter than the space people really write in.
  const roomyHeight = height + 2;
  for (let size = MAX_SIZE; size >= MIN_SIZE; size -= 0.5) {
    if (size > roomyHeight) continue;
    const oneLine = !text.includes("\n") && measure(text, size) <= width;
    if (oneLine) return { size, lines: [text] };
    const lines = wrapText(text, width, size, measure);
    const brokeWord = lines.length > text.split(/\s+/).length;
    if (!brokeWord && lines.length * size * LINE_HEIGHT <= roomyHeight) return { size, lines };
  }
  return null;
}
