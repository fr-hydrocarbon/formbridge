import { describe, expect, it } from "vitest";
import type { FormField } from "@/lib/form/schema";
import { placeOnPaper, snapToPaper as snap, studyPaper, type Gray } from "@/lib/image/snap";
import { field } from "./helpers/forms";

const snapToPaper = (fields: readonly FormField[], picture: Gray) => snap(fields, studyPaper(picture));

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
const text = (id: string, x1: number, y1: number, x2: number, y2: number, more: Partial<FormField> = {}) => field({ id, box: at(x1, y1, x2, y2), ...more });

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

  it("moves the frame around the question along with its boxes", () => {
    const page = new Drawing();
    for (const x of [200, 400, 600]) page.square(x, 500).words(x + 32, x + 120, 502);
    const question = { ...choice([[196, 530], [396, 530], [596, 530]]), box: at(190, 526, 730, 560) };
    const [sex] = snapToPaper([question], page);
    const { left, top, right, bottom } = pixels(sex);
    expect(top).toBeLessThanOrEqual(500);
    expect(bottom).toBeGreaterThanOrEqual(524);
    expect(bottom - top).toBe(34); // As tall as before, only in the right place.
    expect([left, right]).toEqual([193, 733]);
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

  it("finds a line that touches a black heading bar, and one that is crossed by a table border", () => {
    const page = new Drawing().line(200, 1500, 500).fill(200, 500, 300, 536).line(200, 1500, 570).fill(900, 430, 903, 500);
    page.line(200, 1500, 800).fill(700, 700, 704, 900);
    const [right, crossed] = snapToPaper([text("province", 910, 460, 1490, 508), text("column", 712, 760, 1490, 790)], page);
    expect(Math.abs(pixels(right).bottom - 499)).toBeLessThanOrEqual(2);
    expect(Math.abs(pixels(crossed).bottom - 799)).toBeLessThanOrEqual(2);
  });

  it("gives every field a line of its own", () => {
    const page = new Drawing();
    for (const y of [372, 452, 532]) page.words(200, 330, y - 70).line(200, 900, y);
    const fields = [330, 408, 480].map((y2, i) => text(`f${i}`, 200, y2 - 36, 900, y2));
    expect(snapToPaper(fields, page).map((f) => Math.round((pixels(f).bottom - 370) / 80))).toEqual([0, 1, 2]);
  });

  it("gives three small fields their part of one long line, even if a wide field above could use it too", () => {
    const page = new Drawing().line(100, 1600, 470).line(100, 1600, 537).line(100, 1600, 570);
    const row = [text("country", 100, 498, 900, 536), text("province", 902, 498, 1402, 536), text("postcode", 1404, 498, 1600, 536)];
    const placed = snapToPaper([text("address", 100, 430, 1600, 468), ...row], page);
    expect(placed.map((f) => pixels(f).bottom)).toEqual([469, 536, 536, 536]);
  });

  it("writes on dashed and dotted lines, but not on the dots that lead to an amount", () => {
    const page = new Drawing().line(200, 1500, 700);
    for (let x = 400; x < 1200; x += 13) page.fill(x, 500, x + 9, 502); // - - - -
    for (let x = 400; x < 1200; x += 8) page.fill(x, 900, x + 3, 903); // ........
    for (let x = 400; x < 1200; x += 30) page.fill(x, 1300, x + 4, 1304); // .   .   .   .
    page.line(1250, 1500, 1330);
    const place = (y: number) => pixels(snapToPaper([text("f", 400, y - 40, 1200, y)], page)[0]).bottom;
    expect(Math.abs(place(490) - 499)).toBeLessThanOrEqual(2);
    expect(Math.abs(place(915) - 899)).toBeLessThanOrEqual(2);
    expect(place(1310)).toBe(1310); // Stays where it was.
  });

  it("follows a tilted line, and says how steep it is", () => {
    const guess = [text("home", 200, 380, 1200, 430)];
    for (const drop of [40, -40]) {
      const [home] = snapToPaper(guess, new Drawing().line(200, 1200, 400, drop));
      expect(Math.abs(pixels(home).bottom - (400 + drop / 2))).toBeLessThanOrEqual(2); // The middle of the line.
      expect((home!.tilt! * H) / W).toBeCloseTo(drop / 1000, 3);
    }
    expect(snapToPaper(guess, new Drawing().line(200, 1200, 400))[0]!.tilt).toBeUndefined();
  });

  it("takes the slope from the lines around it where a reflection hides the line", () => {
    const page = new Drawing();
    for (const y of [400, 480, 640, 720]) page.line(200, 1200, y, 50);
    const around = (y: number) => [200, y - 40, 1200, y + 50] as const; // An upright box around a tilted space.
    const fields = [400, 480, 560, 640, 720].map((y) => text(`y${y}`, ...around(y)));
    const hidden = snapToPaper(fields, page).find((f) => f.id === "y560")!;
    expect((hidden.tilt! * H) / W).toBeCloseTo(0.05, 3);
    expect(Math.abs(pixels(hidden).bottom - 585)).toBeLessThanOrEqual(2);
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

describe("a model whose places drift", () => {
  /** Rows 80 pixels apart, like the clinic form: two spaces, or one and a pair of tick boxes. Between them the line under a heading. */
  const rows = [372, 452, 532, 612, 772, 852, 932, 1012];
  const draw = () => {
    const page = new Drawing().words(200, 380, 664, 24).line(200, 1500, 692);
    rows.forEach((y, i) => {
      page.words(200, 330, y - 62).line(200, 800 - (i % 3) * 60, y);
      if (i % 2) page.words(860, 960, y - 62).line(860, 1500, y);
      else page.square(860, y - 24).words(894, 960, y - 22).square(1100, y - 24).words(1134, 1200, y - 22);
    });
    return page;
  };
  const read = (offAt: (y: number) => number) =>
    rows.flatMap((y, i) => {
      const down = Math.round(offAt(y));
      const left = text(`left${y}`, 203, y - 36 + down, 794 - (i % 3) * 60, y + down);
      if (i % 2) return [left, text(`right${y}`, 856, y - 36 + down, 1492, y + down)];
      const options = [860, 1100].map((x, n) => ({ label: `o${n}`, box: at(x, y - 24 + down, x + 24, y + down) }));
      return [left, field({ id: `tick${y}`, type: "choice_one", options })];
    });
  const missed = (fields: readonly FormField[]) =>
    fields.filter((f) => {
      const y = Number(f.id.replace(/\D+/, ""));
      return Math.abs((f.options[0]?.box ?? f.box)!.y2 * H - y) > 4;
    });

  it("finds every line when the whole page is most of a row too low, or too high", () => {
    for (const off of [74, -86]) expect(missed(snapToPaper(read(() => off), draw())).map((f) => f.id), String(off)).toEqual([]);
  });

  it("follows a drift that grows and shrinks down the page", () => {
    const wave = (y: number) => 78 * Math.sin(((y - 300) / 760) * Math.PI);
    expect(missed(snapToPaper(read(wave), draw())).map((f) => f.id)).toEqual([]);
  });

  it("does not take one place that is off for a drift", () => {
    const fields = read(() => 0).map((f) => (f.id === "right612" ? { ...f, box: at(856, 612 - 36 + 34, 1492, 612 + 34) } : f));
    expect(missed(snapToPaper(fields, draw())).map((f) => f.id)).toEqual([]);
  });

  it("moves the frame of what is already written along with everything around it", () => {
    const fields = read(() => 50).map((f) => (f.id === "right772" || f.id === "left772" ? { ...f, existingValue: "Rosa" } : f));
    const written = snapToPaper(fields, draw()).find((f) => f.id === "left772")!;
    expect(Math.abs(pixels(written).bottom - 772)).toBeLessThanOrEqual(8);
  });

  it("leaves writing on its line when the model is only off about the empty places", () => {
    const seen = new Set(["left372", "right452", "left772", "right1012"]);
    const right = read(() => 0);
    const fields = read(() => 50).map((f, i) => (seen.has(f.id) ? { ...right[i]!, existingValue: "Rosa" } : f));
    const placed = snapToPaper(fields, draw());
    expect(missed(placed).map((f) => f.id)).toEqual([]);
    for (const f of placed.filter((f) => seen.has(f.id))) expect(Math.abs(pixels(f).top - pixels(right.find((r) => r.id === f.id)).top)).toBeLessThanOrEqual(2);
  });

  it("puts the mark on writing down to its line, if the model ended it a little too high", () => {
    const written = text("a", 210, 316, 700, 352, { existingValue: "Rosa" });
    const [placed] = snapToPaper([written], new Drawing().line(200, 900, 372));
    expect(Math.abs(pixels(placed).bottom - 373)).toBeLessThanOrEqual(1);
    expect(pixels(placed).bottom - pixels(placed).top).toBe(36);
  });

  it("draws the mark on writing along its line on a tilted photo", () => {
    const page = new Drawing().line(200, 900, 380, -28);
    const written = text("a", 210, 330, 700, 372, { existingValue: "Rosa" });
    const [placed] = snapToPaper([written], page);
    expect(Math.abs(pixels(placed).bottom - 371)).toBeLessThanOrEqual(2); // The line is 371 pixels down in the middle of the writing.
    expect(placed!.tilt).toBeCloseTo((-28 / 700) * (W / H), 2);
  });
});

it("places the fields of both readers together, so that they never share a line", () => {
  const page = new Drawing().line(200, 900, 372).line(200, 900, 452);
  const box = at(200, 330, 900, 366);
  const read = { page: 1, title: null, issuer: null, language: "en", textAimedAtAi: [], fields: [field({ id: "a", box })] };
  const check = { checks: {}, missed: [field({ id: "b", box: at(200, 340, 900, 376) })], decoys: { planted: 1, caught: 1 } };
  const placed = placeOnPaper(read, check, studyPaper(page));
  const bottoms = [placed.read.fields[0], placed.check.missed[0]].map((f) => pixels(f).bottom);
  expect(Math.abs(bottoms[0]! - bottoms[1]!)).toBeGreaterThan(70);
  expect(placeOnPaper(read, undefined, studyPaper(page)).check).toBeUndefined();
});
