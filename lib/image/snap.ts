import type { PageCheck, PageRead } from "@/lib/form/merge";
import type { Box, FormField } from "@/lib/form/schema";
import { directionOf } from "@/lib/i18n/languages";

/**
 * A model knows roughly where an answer goes. That is not good enough for ink: the stand-by
 * readers are often a whole line off, and then a cross lands next to its box. So the model
 * says what to look for and where to start looking, and this file finds the printed line or
 * tick box in the picture. Plain image processing, no model, runs on the person's device.
 */

/** A page as brightness, 0 is black and 255 is white, row by row. */
export type Gray = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

/** Both readers in one go, so that no two fields end up on the same line. */
export function placeOnPaper<C extends PageCheck | undefined>(read: PageRead, check: C, picture: Gray): { read: PageRead; check: C } {
  const missed = check?.missed ?? [];
  const placed = snapToPaper([...read.fields, ...missed], picture, directionOf(read.language) === "rtl");
  return {
    read: { ...read, fields: placed.slice(0, read.fields.length) },
    check: check && { ...check, missed: placed.slice(read.fields.length) },
  };
}

/** Moves every field to the line or tick box it belongs to. What cannot be found stays where the model put it. */
export function snapToPaper(fields: readonly FormField[], picture: Gray, rightToLeft = false): FormField[] {
  const ink = inkOf(picture);
  const ticks = snapTicks(fields, findTickBoxes(ink), ink);
  const spaces = snapSpaces(fields, findRules(ink), ink, rightToLeft);
  return fields.map((field) => ({
    ...field,
    box: spaces.get(field.id) ?? ticks.get(field.id) ?? field.box,
    options: field.options.map((option, i) => ({ ...option, box: ticks.get(`${field.id}/${i}`) ?? option.box })),
  }));
}

// ---------------------------------------------------------------------------
// Ink
// ---------------------------------------------------------------------------

type Ink = { width: number; height: number; at: Uint8Array };
type Rect = { left: number; top: number; right: number; bottom: number };

/** A pixel is ink if it is clearly darker than its surroundings. That copes with shadows and glare. */
function inkOf({ width, height, data }: Gray): Ink {
  const stride = width + 1;
  const sums = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += data[y * width + x]!;
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1]! + row;
    }
  }
  const reach = Math.round(width / 70);
  const dark = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - reach) * stride;
    const bottom = Math.min(height, y + reach + 1) * stride;
    const rows = (bottom - top) / stride;
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - reach);
      const right = Math.min(width, x + reach + 1);
      const sum = sums[bottom + right]! - sums[top + right]! - sums[bottom + left]! + sums[top + left]!;
      const mean = sum / (rows * (right - left));
      const value = data[y * width + x]!;
      if (value < mean * 0.9 - 3 || value < 50) dark[y * width + x] = 1;
    }
  }
  // Single dark pixels are grain in the photo, not ink.
  const at = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (!dark[i]) continue;
      const near =
        dark[i - 1]! + dark[i + 1]! + dark[i - width]! + dark[i + width]! +
        dark[i - width - 1]! + dark[i - width + 1]! + dark[i + width - 1]! + dark[i + width + 1]!;
      if (near >= 2) at[i] = 1;
    }
  }
  return { width, height, at };
}

type Run = { y: number; from: number; to: number; shape: number };

/** Groups touching stretches of ink into shapes. `shortest` leaves out everything but long flat strokes. */
function shapesOf({ width, height, at }: Ink, shortest: number): Run[][] {
  const runs: Run[] = [];
  const parent: number[] = [];
  const rootOf = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  let above: Run[] = [];
  for (let y = 0; y < height; y++) {
    const row: Run[] = [];
    let first = 0; // Both rows are sorted, so the search never has to go back.
    for (let x = 0; x < width; x++) {
      if (!at[y * width + x]) continue;
      const from = x;
      while (x + 1 < width && at[y * width + x + 1]) x++;
      if (x - from + 1 < shortest) continue;
      const run: Run = { y, from, to: x, shape: parent.length };
      parent.push(run.shape);
      while (first < above.length && above[first]!.to < from - 1) first++;
      for (let i = first; i < above.length && above[i]!.from <= x + 1; i++) parent[rootOf(run.shape)] = rootOf(above[i]!.shape);
      row.push(run);
      runs.push(run);
    }
    above = row;
  }
  const shapes = new Map<number, Run[]>();
  for (const run of runs) {
    const root = rootOf(run.shape);
    const shape = shapes.get(root);
    if (shape) shape.push(run);
    else shapes.set(root, [run]);
  }
  return [...shapes.values()];
}

// ---------------------------------------------------------------------------
// Tick boxes
// ---------------------------------------------------------------------------

/** Small empty squares and circles. An O inside a word is neither: it has no corners and stands close to its neighbours. */
function findTickBoxes(ink: Ink): Rect[] {
  const smallest = ink.width * 0.009;
  const largest = ink.width * 0.04;
  const found: Rect[] = [];
  for (const runs of shapesOf(ink, 1)) {
    let [left, right] = [Infinity, -Infinity];
    for (const run of runs) {
      left = Math.min(left, run.from);
      right = Math.max(right, run.to);
    }
    const box = { left, right, top: runs[0]!.y, bottom: runs.at(-1)!.y };
    const [w, h] = [right - left + 1, box.bottom - box.top + 1];
    if (w < smallest || w > largest || h < w * 0.72 || h > w * 1.38) continue;
    if (isHollow(ink, box) && (hasCorners(ink, box) || standsAlone(ink, box))) found.push(box);
  }
  return found;
}

const isInk = ({ width, height, at }: Ink, x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < width && y < height && at[y * width + x] === 1;

function isHollow(ink: Ink, { left, right, top, bottom }: Rect): boolean {
  const [w, h] = [right - left + 1, bottom - top + 1];
  let inside = 0;
  let filled = 0;
  for (let y = Math.round(top + h * 0.28); y <= bottom - h * 0.28; y++) {
    for (let x = Math.round(left + w * 0.28); x <= right - w * 0.28; x++) {
      inside++;
      if (isInk(ink, x, y)) filled++;
    }
  }
  if (filled > inside * 0.1) return false;
  // Every side has to be closed. That tells a box from a U or an n.
  const depth = Math.max(2, Math.round(Math.min(w, h) * 0.22));
  const closed = (length: number, isDark: (along: number, deep: number) => boolean) => {
    let count = 0;
    for (let i = 0; i < length; i++) {
      for (let d = 0; d < depth; d++) {
        if (isDark(i, d)) {
          count++;
          break;
        }
      }
    }
    return count >= length * 0.72;
  };
  return (
    closed(w, (i, d) => isInk(ink, left + i, top + d)) &&
    closed(w, (i, d) => isInk(ink, left + i, bottom - d)) &&
    closed(h, (i, d) => isInk(ink, left + d, top + i)) &&
    closed(h, (i, d) => isInk(ink, right - d, top + i))
  );
}

function hasCorners(ink: Ink, { left, right, top, bottom }: Rect): boolean {
  const size = Math.max(2, Math.round((right - left + 1) * 0.12));
  const isDark = (x: number, y: number) => {
    for (let i = 0; i < size * size; i++) if (isInk(ink, x + (i % size), y + Math.floor(i / size))) return true;
    return false;
  };
  const [farX, farY] = [right - size + 1, bottom - size + 1];
  return isDark(left, top) && isDark(farX, top) && isDark(left, farY) && isDark(farX, farY);
}

function standsAlone(ink: Ink, { left, right, top, bottom }: Rect): boolean {
  const gap = Math.max(3, Math.round((right - left + 1) * 0.25));
  for (let y = top; y <= bottom; y++) {
    for (let d = 1; d <= gap; d++) if (isInk(ink, left - d, y) || isInk(ink, right + d, y)) return false;
  }
  return true;
}

type Wanted = { key: string; box: Box };

/**
 * The choices of one question are moved together: their distance to each other is usually right
 * even when their place on the page is not. Questions that fit best choose first.
 */
function snapTicks(fields: readonly FormField[], boxes: readonly Rect[], { width, height }: Ink): Map<string, Box> {
  const middle = (r: Rect) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
  const centres = boxes.map(middle);
  const groups = fields.flatMap((field): Wanted[][] => {
    if (field.type === "checkbox") return field.box ? [[{ key: field.id, box: field.box }]] : [];
    const options = field.options.flatMap((o, i) => (o.box ? [{ key: `${field.id}/${i}`, box: o.box }] : []));
    return options.length ? [options] : [];
  });

  type Fit = { group: Wanted[]; matches: Map<string, number>; distance: number };
  const fits = groups.flatMap((group): Fit[] => {
    const wanted = group.map(({ box }) => ({ x: ((box.x1 + box.x2) / 2) * width, y: ((box.y1 + box.y2) / 2) * height }));
    return wanted.flatMap((from) =>
      centres.flatMap((to): Fit[] => {
        const [dx, dy] = [to.x - from.x, to.y - from.y];
        if (Math.abs(dx) > width * 0.03 || Math.abs(dy) > height * 0.035) return [];
        const matches = new Map<string, number>();
        wanted.forEach((point, i) => {
          const near = centres.findIndex((c) => Math.abs(c.x - point.x - dx) < width * 0.007 && Math.abs(c.y - point.y - dy) < height * 0.006);
          if (near >= 0) matches.set(group[i]!.key, near);
        });
        return [{ group, matches, distance: Math.hypot(dx * 1.5, dy) }];
      }),
    );
  });
  fits.sort((a, b) => b.matches.size / b.group.length - a.matches.size / a.group.length || a.distance - b.distance);

  const placed = new Map<string, Box>();
  const used = new Set<number>();
  for (const { group, matches } of fits) {
    if (group.some((g) => placed.has(g.key)) || [...matches.values()].some((i) => used.has(i))) continue;
    for (const [key, i] of matches) {
      used.add(i);
      const { left, top, right, bottom } = boxes[i]!;
      placed.set(key, { x1: left / width, y1: top / height, x2: (right + 1) / width, y2: (bottom + 1) / height });
    }
  }
  return placed;
}

// ---------------------------------------------------------------------------
// Lines to write on
// ---------------------------------------------------------------------------

/** A printed line. In a photo it can be a little tilted. `parts` is set if it is made of several short ones. */
type Rule = { left: number; right: number; yAt: (x: number) => number; thickness: number; parts?: readonly Rule[] };

function findRules(ink: Ink): Rule[] {
  const rules: Rule[] = [];
  for (const runs of shapesOf(ink, Math.round(ink.width * 0.008))) {
    let [left, right, pixels, sumX, sumY] = [Infinity, -Infinity, 0, 0, 0];
    for (const { from, to, y } of runs) {
      const n = to - from + 1;
      left = Math.min(left, from);
      right = Math.max(right, to + 1);
      pixels += n;
      sumX += (n * (from + to)) / 2;
      sumY += n * y;
    }
    const length = right - left;
    const thickness = pixels / length;
    if (length < ink.width * 0.02 || thickness > ink.height * 0.005) continue;
    const [meanX, meanY] = [sumX / pixels, sumY / pixels];
    let [together, spread] = [0, 0];
    for (const { from, to, y } of runs) {
      const n = to - from + 1;
      const x = (from + to) / 2 - meanX;
      together += n * x * (y - meanY);
      spread += n * (x * x + (n * n - 1) / 12);
    }
    const slope = together / spread;
    const tall = runs.at(-1)!.y - runs[0]!.y;
    if (Math.abs(slope) > 0.12 || tall > Math.abs(slope) * length + thickness * 2 + 4) continue;
    rules.push({ left, right, thickness, yAt: (x) => meanY + slope * (x - meanX) });
  }
  return rules;
}

/** How much empty paper there is above a line, between two columns. The very ends are left out, because a table has borders there. */
function emptyAbove(ink: Ink, rule: Rule, from: number, to: number): number {
  const most = Math.round(ink.height * 0.2);
  const heights: number[] = [];
  const border = Math.min(ink.width * 0.008, (to - from) * 0.1);
  for (let x = Math.ceil(from + border); x < to - border; x++) {
    let y = Math.round(rule.yAt(x) + rule.thickness / 2);
    for (let n = 0; n < rule.thickness + 5 && (n < rule.thickness || isInk(ink, x, y)); n++) y--;
    let empty = 0;
    while (empty < most && y - empty > 0 && !isInk(ink, x, y - empty)) empty++;
    heights.push(empty);
  }
  let least = most;
  for (let i = 3; i < heights.length - 3; i++) {
    // A speck of one or two pixels is not a letter.
    const seven = heights.slice(i - 3, i + 4).sort((a, b) => a - b);
    least = Math.min(least, seven[2]!);
  }
  return least;
}

type Candidate = { field: FormField; rule: Rule; from: number; to: number; empty: number; cost: number };

function snapSpaces(fields: readonly FormField[], rules: readonly Rule[], ink: Ink, rightToLeft: boolean): Map<string, Box> {
  const wanted = fields.flatMap((field) => {
    // Nothing gets printed where something is already written.
    if (!field.box || field.type === "checkbox" || field.options.length || field.existingValue !== null) return [];
    const candidates = linesFor(field, field.box, rules, ink);
    return candidates.length ? [candidates] : [];
  });
  const placed = new Map<string, Box>();
  for (const { field, rule, empty } of assign(wanted, ink.height * 0.045)) placed.set(field.id, boxAbove(field, rule, empty, ink, rightToLeft));
  return placed;
}

/** The printed lines that could belong to a field, the likeliest first. */
function linesFor(field: FormField, box: Box, rules: readonly Rule[], ink: Ink): Candidate[] {
  const { width, height } = ink;
  const [left, right, bottom] = [box.x1 * width, box.x2 * width, box.y2 * height];
  const wide = right - left;
  const middle = (left + right) / 2;
  const candidates: Candidate[] = [];
  const grid = field.cells ? gridLines(rules, left, right, middle, ink) : [];
  for (const rule of grid.length ? grid : rules) {
    const [from, to] = [Math.max(left, rule.left), Math.min(right, rule.right)];
    if (to - from < Math.min(wide, rule.right - rule.left) * 0.6 || to - from < wide * 0.4) continue;
    const off = rule.yAt((from + to) / 2) - bottom;
    if (off < -height * 0.03 || off > height * 0.037) continue;
    const empty = rule.parts ? 0 : emptyAbove(ink, rule, from, to);
    if (!rule.parts && empty < height * 0.0075) continue; // A line under a heading, not a line to write on.
    // A line that begins and ends where the field does is very likely the right one.
    const ends = Math.min(Math.abs(rule.left - left), width * 0.05) + Math.min(Math.abs(rule.right - right), width * 0.05);
    const cost = ends < width * 0.025 ? Math.abs(off) * 0.4 : Math.abs(off) + ends * 0.15;
    candidates.push({ field, rule, from, to, empty, cost });
  }
  return candidates.sort((a, b) => a.cost - b.cost);
}

/**
 * The bottom of "SSN |_|_|_| - |_|_| - |_|_|_|_|". It can be several short lines, which count as
 * one. The upright strokes that rise from it tell it from the top of the boxes.
 */
function gridLines(rules: readonly Rule[], left: number, right: number, middle: number, ink: Ink): Rule[] {
  const slack = (right - left) * 0.06;
  const inside = rules.filter((r) => r.left > left - slack && r.right < right + slack);
  return inside.flatMap((first): Rule[] => {
    const parts = inside.filter((p) => Math.abs(p.yAt(middle) - first.yAt(middle)) < 4);
    if (parts[0] !== first) return []; // Each row of lines once.
    const strokes = parts.reduce((n, part) => n + strokesOn(part, ink), 0);
    if (strokes < 2) return [];
    return [{ ...first, left: Math.min(...parts.map((p) => p.left)), right: Math.max(...parts.map((p) => p.right)), parts }];
  });
}

/** Upright strokes that stand on a line, not counting its two ends. */
function strokesOn(rule: Rule, ink: Ink): number {
  let count = 0;
  let wasInk = true;
  for (let x = rule.left + 4; x <= rule.right - 4; x++) {
    const now = isInk(ink, x, Math.round(rule.yAt(x) - rule.thickness / 2 - 5));
    if (now && !wasInk) count++;
    wasInk = now;
  }
  return count;
}
/**
 * Gives each field one line, and each stretch of line to one field, at the lowest cost in all.
 * Taking the nearest line for each field in turn would let one field take its neighbour's.
 */
function assign(wanted: readonly Candidate[][], unplaced: number): Candidate[] {
  if (wanted.length === 0) return [];
  // A long line under several columns has a slot for each of them.
  const slots: Candidate[] = [];
  const slotOf = (c: Candidate): number => {
    const same = slots.findIndex(
      (s) => Math.abs(s.rule.yAt(c.from) - c.rule.yAt(c.from)) < 2 && Math.min(s.to, c.to) - Math.max(s.from, c.from) > Math.min(s.to - s.from, c.to - c.from) * 0.3,
    );
    return same >= 0 ? same : slots.push(c) - 1;
  };
  const choices = wanted.map((candidates) => {
    const best = new Map<number, Candidate>();
    for (const c of candidates) {
      const slot = slotOf(c);
      if (!best.has(slot)) best.set(slot, c); // They come with the cheapest first.
    }
    return best;
  });
  // Each field also has a slot of its own that means "leave it where it is".
  const costs = choices.map((best, i) => [
    ...slots.map((_, slot) => best.get(slot)?.cost ?? 1e6),
    ...choices.map((_, j) => (i === j ? unplaced : 1e6)),
  ]);
  return cheapest(costs).flatMap((slot, i) => choices[i]!.get(slot) ?? []);
}

/** The Hungarian method: a different column for each row, with the smallest sum. Needs at least as many columns as rows. */
function cheapest(cost: readonly (readonly number[])[]): number[] {
  const [rows, columns] = [cost.length, cost[0]!.length];
  const zeros = (n: number) => Array.from({ length: n + 1 }, () => 0);
  const [rowPrice, columnPrice, rowOf, cameFrom] = [zeros(rows), zeros(columns), zeros(columns), zeros(columns)];
  for (let row = 1; row <= rows; row++) {
    const least = zeros(columns).fill(Infinity);
    const visited = new Set<number>();
    let column = 0; // Column 0 does not exist. It holds the row that is looking for a place.
    rowOf[0] = row;
    do {
      visited.add(column);
      const current = rowOf[column]!;
      let [step, next] = [Infinity, 0];
      for (let c = 1; c <= columns; c++) {
        if (visited.has(c)) continue;
        const price = cost[current - 1]![c - 1]! - rowPrice[current]! - columnPrice[c]!;
        if (price < least[c]!) [least[c], cameFrom[c]] = [price, column];
        if (least[c]! < step) [step, next] = [least[c]!, c];
      }
      for (let c = 0; c <= columns; c++) {
        if (visited.has(c)) {
          rowPrice[rowOf[c]!]! += step;
          columnPrice[c]! -= step;
        } else least[c]! -= step;
      }
      column = next;
    } while (rowOf[column] !== 0);
    // Everybody on the way moves up by one.
    while (column) {
      rowOf[column] = rowOf[cameFrom[column]!]!;
      column = cameFrom[column]!;
    }
  }
  const result = zeros(rows - 1);
  for (let c = 1; c <= columns; c++) if (rowOf[c]) result[rowOf[c]! - 1] = c - 1;
  return result;
}
function boxAbove(field: FormField, rule: Rule, empty: number, { width, height }: Ink, rightToLeft: boolean): Box {
  const { x1, x2, y1, y2 } = field.box!;
  const near = width * 0.03;
  const [left, right] = [x1 * width, x2 * width];
  // Letter boxes are divided evenly, so their width has to stay as it was read.
  const from = field.cells ? left : Math.abs(rule.left - left) < near ? rule.left : Math.max(left, rule.left);
  const to = field.cells ? right : Math.abs(rule.right - right) < near ? rule.right : Math.min(right, rule.right);
  // On a tilted line, what counts is the end where the writing begins.
  const start = Math.min(to - from, width * 0.12) / 2;
  const bottom = rule.yAt(rightToLeft ? to - start : from + start) - rule.thickness / 2 - 1;
  const read = (y2 - y1) * height;
  const oneLine = height * 0.024;
  const tall = field.cells ? read : Math.min(empty, ["long_text", "address"].includes(field.type) ? Math.max(read, oneLine) : oneLine);
  return { x1: from / width, x2: to / width, y1: Math.max(0, bottom - tall) / height, y2: bottom / height };
}
