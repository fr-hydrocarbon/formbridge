import { describe, expect, it } from "vitest";
import type { FormField } from "@/lib/form/schema";
import { placeOnPaper, snapToPaper, type Gray } from "@/lib/image/snap";
import { field } from "./helpers/forms";

/** A white page to draw on. All numbers are pixels on a page of 1700 x 2200. */
const W = 1700;
const H = 2200;
class Drawing implements Gray {
  readonly width = W;
  readonly height = H;
  readonly data = new Uint8Array(W * H).fill(250);

  fill(x1: number, y1: number, x2: number, y2: number, value = 20): this {
    for (let y = Math.round(y1); y < y2; y++) for (let x = Math.round(x1); x < x2; x++) this.data[y * W + x] = value;
    return this;
  }
  /** Two pixels thick. `drop` is how much lower the right end is. */
  line(x1: number, x2: number, y: number, drop = 0): this {
    for (let x = x1; x < x2; x++) this.fill(x, y + (drop * (x - x1)) / (x2 - x1), x + 1, y + 2 + (drop * (x - x1)) / (x2 - x1));
    return this;
  }
  square(x: number, y: number, size = 24): this {
    return this.fill(x, y, x + size, y + 2).fill(x, y + size - 2, x + size, y + size).fill(x, y, x + 2, y + size).fill(x + size - 2, y, x + size, y + size);
  }
  /** Something with the rhythm of printed words: upright strokes with gaps. */
  words(x1: number, x2: number, y: number, height = 20): this {
    for (let x = x1; x < x2; x += 9) this.fill(x, y, x + 3, y + height);
    return this;
  }
}

const at = (x1: number, y1: number, x2: number, y2: number) => ({ x1: x1 / W, y1: y1 / H, x2: x2 / W, y2: y2 / H });
const pixels = (f: FormField | undefined) => {
  const { x1, y1, x2, y2 } = f!.box!;
  return { left: Math.round(x1 * W), top: Math.round(y1 * H), right: Math.round(x2 * W), bottom: Math.round(y2 * H) };
};

describe("tick boxes", () => {
  const choice = (boxes: [number, number][], id = "sex") =>
    field({ id, type: "choice_one", options: boxes.map(([x, y], i) => ({ label: `o${i}`, box: at(x, y, x + 26, y + 26) })) });
  const found = (f: FormField | undefined) => f!.options.map((o) => [Math.round(o.box!.x1 * W), Math.round(o.box!.y1 * H)]);

  it("puts every choice back into its printed box, even from a line away", () => {
    const page = new Drawing();
    for (const x of [200, 400, 600]) page.square(x, 500).words(x + 32, x + 120, 502);
    const [sex] = snapToPaper([choice([[196, 464], [397, 465], [598, 463]])], page);
    expect(found(sex)).toEqual([[200, 500], [400, 500], [600, 500]]);
  });

  it("does not mix up two questions that are both off", () => {
    const page = new Drawing();
    for (const y of [500, 580]) for (const x of [200, 400]) page.square(x, y).words(x + 32, x + 100, y + 2);
    const [first, second] = snapToPaper([choice([[200, 468], [400, 468]], "a"), choice([[200, 552], [400, 552]], "b")], page);
    expect(found(first)).toEqual([[200, 500], [400, 500]]);
    expect(found(second)).toEqual([[200, 580], [400, 580]]);
  });

  it("knows a printed box from the letter O, and leaves the choice alone if there is no box", () => {
    const page = new Drawing();
    // A round letter with neighbours, as in "NO".
    for (let a = 0; a < 360; a++) {
      const [x, y] = [612 + 11 * Math.cos((a * Math.PI) / 180), 512 + 11 * Math.sin((a * Math.PI) / 180)];
      page.fill(x, y, x + 3, y + 3);
    }
    page.words(560, 598, 502).words(629, 700, 502);
    const guess = choice([[600, 490], [800, 490]]);
    expect(snapToPaper([guess], page)[0]).toEqual(guess);
  });

  it("works in a dark, grainy corner of a photo", () => {
    const page = new Drawing().square(1200, 1700).words(1240, 1330, 1702);
    let seed = 5;
    for (let i = 0; i < page.data.length; i++) {
      seed = (seed * 16807) % 2147483647;
      page.data[i] = Math.max(0, Math.min(255, page.data[i]! * 0.42 + (seed % 17) - 8));
    }
    const [box] = snapToPaper([field({ id: "ok", type: "checkbox", box: at(1190, 1674, 1214, 1698) })], page);
    expect(pixels(box)).toEqual({ left: 1200, top: 1700, right: 1224, bottom: 1724 });
  });
});

describe("lines to write on", () => {
  const text = (id: string, x1: number, y1: number, x2: number, y2: number, more: Partial<FormField> = {}) => field({ id, box: at(x1, y1, x2, y2), ...more });

  it("puts an answer between its label and its line", () => {
    const page = new Drawing().words(200, 330, 300).line(200, 900, 372);
    const { left, right, top, bottom } = pixels(snapToPaper([text("name", 196, 290, 890, 330)], page)[0]);
    expect([left, right]).toEqual([200, 900]);
    expect(bottom).toBeGreaterThanOrEqual(369);
    expect(bottom).toBeLessThanOrEqual(372);
    expect(top).toBeGreaterThanOrEqual(319); // Below the label.
  });

  it("does not write on the line under a heading, although it is closer", () => {
    const page = new Drawing().words(200, 420, 222, 26).line(200, 1500, 252).words(700, 800, 300).line(700, 1100, 372);
    expect(pixels(snapToPaper([text("first", 700, 262, 1100, 298)], page)[0]).bottom).toBeGreaterThan(365);
  });

  it("gives every field a line of its own", () => {
    const page = new Drawing();
    for (const y of [372, 452, 532]) page.words(200, 330, y - 70).line(200, 900, y);
    const fields = [330, 408, 480].map((y2, i) => text(`f${i}`, 200, y2 - 36, 900, y2));
    expect(snapToPaper(fields, page).map((f) => Math.round((pixels(f).bottom - 370) / 80))).toEqual([0, 1, 2]);
  });

  it("follows a tilted line to where the writing begins", () => {
    const page = new Drawing().line(200, 1200, 400, 40);
    const guess = [text("home", 200, 380, 1200, 430)];
    expect(pixels(snapToPaper(guess, page)[0]).bottom).toBeLessThan(406);
    expect(pixels(snapToPaper(guess, page, true)[0]).bottom).toBeGreaterThan(432); // Arabic begins at the right.
  });

  it("finds a row of letter boxes with a slash in between, and keeps its width", () => {
    const page = new Drawing();
    const group = (from: number, cells: number) => {
      page.line(from, from + cells * 44, 640);
      for (let i = 0; i <= cells; i++) page.fill(from + i * 44, 604, from + i * 44 + 2, 642);
    };
    group(300, 2);
    group(424, 4);
    page.fill(404, 606, 409, 640).line(200, 1500, 660); // The slash, and the border of the row below.
    const { left, right, bottom, top } = pixels(snapToPaper([text("date", 300, 578, 602, 616, { type: "date", cells: 6 })], page)[0]);
    expect([left, right]).toEqual([300, 602]);
    expect(Math.abs(bottom - 640)).toBeLessThanOrEqual(2);
    expect(bottom - top).toBe(38);
  });

  it("changes nothing where there is no line, or where something is already written", () => {
    const empty = text("a", 200, 300, 900, 340);
    expect(snapToPaper([empty], new Drawing())[0]).toEqual(empty);
    const written = text("b", 200, 300, 900, 340, { existingValue: "Rosa" });
    expect(snapToPaper([written], new Drawing().line(200, 900, 372))[0]).toEqual(written);
  });
});

it("places the fields of both readers together, so that they never share a line", () => {
  const page = new Drawing().line(200, 900, 372).line(200, 900, 452);
  const box = at(200, 330, 900, 366);
  const read = { page: 1, title: null, issuer: null, language: "en", textAimedAtAi: [], fields: [field({ id: "a", box })] };
  const check = { checks: {}, missed: [field({ id: "b", box: at(200, 340, 900, 376) })], decoys: { planted: 1, caught: 1 } };
  const placed = placeOnPaper(read, check, page);
  const bottoms = [placed.read.fields[0], placed.check.missed[0]].map((f) => pixels(f).bottom);
  expect(Math.abs(bottoms[0]! - bottoms[1]!)).toBeGreaterThan(70);
  expect(placeOnPaper(read, undefined, page).check).toBeUndefined();
});
