import type { PageCheck, PageRead } from "@/lib/form/merge";
import type { Box, FormField } from "@/lib/form/schema";

/**
 * A model knows roughly where an answer goes. That is not good enough for ink: the stand-by
 * readers are often a whole line off, and then a cross lands next to its box. So the model
 * says what to look for and where to start looking, and this file finds the printed line or
 * tick box in the picture. First it works out how far off the model is in each part of the page,
 * from everything it knows there. Plain image processing, no model, runs on the person's device.
 */

/** A page as brightness, 0 is black and 255 is white, row by row. */
export type Gray = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

/**
 * What the finder knows about a page before it looks at any field. This is the slow part: every
 * pixel counts, and on a cheap phone that takes seconds.
 */
export type Paper = { ink: Ink; boxes: Rect[]; rules: Rule[] };

export function studyPaper(picture: Gray): Paper {
  const ink = inkOf(picture);
  return { ink, boxes: findTickBoxes(ink), rules: findRules(ink) };
}

/** Both readers in one go, so that no two fields end up on the same line. */
export function placeOnPaper<C extends PageCheck | undefined>(read: PageRead, check: C, paper: Paper): { read: PageRead; check: C } {
  const missed = check?.missed ?? [];
  const placed = snapToPaper([...read.fields, ...missed], paper);
  return {
    read: { ...read, fields: placed.slice(0, read.fields.length) },
    check: check && { ...check, missed: placed.slice(read.fields.length) },
  };
}

/** Moves every field to the line or tick box it belongs to. What cannot be found stays where the model put it. */
export function snapToPaper(fields: readonly FormField[], { ink, boxes, rules }: Paper): FormField[] {
  const drift = driftOf(fields, { ink, boxes, rules });
  const ticks = snapTicks(fields, boxes, ink, drift);
  const spaces = snapSpaces(fields, rules, ink, drift);
  return fields.map((field) => {
    const options = field.options.map((option, i) => ({ ...option, box: ticks.get(`${field.id}/${i}`) ?? option.box }));
    const written = field.existingValue !== null && field.box && !options.length && field.type !== "checkbox";
    if (written) return { ...field, ...placeOfWriting(field.box!, drift(((field.box!.y1 + field.box!.y2) / 2) * ink.height), rules, ink) };
    return { ...field, box: ticks.get(field.id) ?? frameAround(field, options), ...spaces.get(field.id), options };
  });
}

/** The frame around a question goes where its tick boxes went, and has room for all of them. */
function frameAround({ box, options: before }: FormField, options: FormField["options"]): Box | null {
  const moves = options.flatMap(({ box: now }, i) => {
    const old = before[i]!.box;
    return now && old && now !== old ? [{ x: (now.x1 + now.x2 - old.x1 - old.x2) / 2, y: (now.y1 + now.y2 - old.y1 - old.y2) / 2 }] : [];
  });
  if (!box || moves.length === 0) return box;
  const x = moves.reduce((sum, m) => sum + m.x, 0) / moves.length;
  const y = moves.reduce((sum, m) => sum + m.y, 0) / moves.length;
  const inside = options.flatMap((o) => (o.box ? [o.box] : []));
  return {
    x1: Math.max(0, Math.min(box.x1 + x, ...inside.map((b) => b.x1))),
    y1: Math.max(0, Math.min(box.y1 + y, ...inside.map((b) => b.y1))),
    x2: Math.min(1, Math.max(box.x2 + x, ...inside.map((b) => b.x2))),
    y2: Math.min(1, Math.max(box.y2 + y, ...inside.map((b) => b.y2))),
  };
}

// ---------------------------------------------------------------------------
// Ink
// ---------------------------------------------------------------------------

type Ink = { width: number; height: number; at: Uint8Array };
type Rect = { left: number; top: number; right: number; bottom: number };

/** A pixel is ink if it is clearly darker than its surroundings. That copes with shadows and glare. */
function inkOf({ width, height, data }: Gray): Ink {
  const reach = Math.round(width / 70);
  const dark = new Uint8Array(width * height);
  // The sum of each column over the rows in reach. It moves down with the row, so no pixel is added up again.
  const columns = new Uint32Array(width);
  const addRow = (y: number, sign: 1 | -1) => {
    const row = y * width;
    for (let x = 0; x < width; x++) columns[x]! += sign * data[row + x]!;
  };
  for (let y = 0; y < Math.min(reach, height); y++) addRow(y, 1);
  for (let y = 0; y < height; y++) {
    if (y + reach < height) addRow(y + reach, 1);
    if (y > reach) addRow(y - reach - 1, -1);
    const row = y * width;
    const rows = Math.min(height, y + reach + 1) - Math.max(0, y - reach);
    let sum = 0;
    for (let x = 0; x < Math.min(reach, width); x++) sum += columns[x]!;
    for (let x = 0; x < width; x++) {
      const from = x - reach;
      const to = x + reach;
      if (to < width) sum += columns[to]!;
      if (from > 0) sum -= columns[from - 1]!;
      const value = data[row + x]!;
      if (value >= 227) continue; // Too bright, whatever is around it.
      const count = rows * ((to < width ? to + 1 : width) - (from > 0 ? from : 0));
      if (value < 50 || value < (sum / count) * 0.9 - 3) dark[row + x] = 1;
    }
  }
  // Single dark pixels are grain in the photo, not ink.
  const at = new Uint8Array(width * height);
  forEachRun({ width, height, at: dark }, (y, first, last) => {
    if (y === 0 || y === height - 1) return;
    for (let x = Math.max(1, first); x <= Math.min(width - 2, last); x++) {
      const i = y * width + x;
      const near =
        dark[i - 1]! + dark[i + 1]! + dark[i - width]! + dark[i + width]! +
        dark[i - width - 1]! + dark[i - width + 1]! + dark[i + width - 1]! + dark[i + width + 1]!;
      if (near >= 2) at[i] = 1;
    }
  });
  return { width, height, at };
}

/** Every unbroken stretch of ink in every row. Most of a page is white, and `indexOf` jumps over that. */
function forEachRun({ width, at }: Ink, visit: (y: number, from: number, to: number) => void): void {
  for (let i = at.indexOf(1); i >= 0; ) {
    const y = Math.floor(i / width);
    const row = y * width;
    let end = i + 1;
    while (end < row + width && at[end]) end++;
    visit(y, i - row, end - row - 1);
    i = at.indexOf(1, end);
  }
}

type Run = { y: number; from: number; to: number; shape: number };

/** Groups touching stretches of ink into shapes. `shortest` leaves out everything but long flat strokes. */
function shapesOf(ink: Ink, shortest: number): Run[][] {
  const runs: Run[] = [];
  const parent: number[] = [];
  const rootOf = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  let above: Run[] = [];
  let row: Run[] = [];
  let first = 0; // Both rows are sorted, so the search never has to go back.
  let current = -1;
  forEachRun(ink, (y, from, to) => {
    if (to - from + 1 < shortest) return;
    if (y !== current) {
      above = y === current + 1 ? row : [];
      row = [];
      first = 0;
      current = y;
    }
    const run: Run = { y, from, to, shape: parent.length };
    parent.push(run.shape);
    while (first < above.length && above[first]!.to < from - 1) first++;
    for (let i = first; i < above.length && above[i]!.from <= to + 1; i++) parent[rootOf(run.shape)] = rootOf(above[i]!.shape);
    row.push(run);
    runs.push(run);
  });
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
type Fit = { group: readonly Wanted[]; matches: Map<string, number>; dx: number; dy: number; distance: number };

/** The choices of each question that have a place on the page. */
const tickGroups = (fields: readonly FormField[]): Wanted[][] =>
  fields.flatMap((field): Wanted[][] => {
    if (field.type === "checkbox") return field.box ? [[{ key: field.id, box: field.box }]] : [];
    const options = field.options.flatMap((o, i) => (o.box ? [{ key: `${field.id}/${i}`, box: o.box }] : []));
    return options.length ? [options] : [];
  });

/** Every way to lay the choices of one question over the printed boxes, at most `reach` above or below where they should be. */
function tickFits(group: readonly Wanted[], boxes: readonly Rect[], { width, height }: Ink, reach: number, drift: number): Fit[] {
  const centres = boxes.map((r) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }));
  const wanted = group.map(({ box }) => ({ x: ((box.x1 + box.x2) / 2) * width, y: ((box.y1 + box.y2) / 2) * height + drift }));
  return wanted.flatMap((from) =>
    centres.flatMap((to): Fit[] => {
      const [dx, dy] = [to.x - from.x, to.y - from.y];
      if (Math.abs(dx) > width * 0.03 || Math.abs(dy) > reach) return [];
      const matches = new Map<string, number>();
      wanted.forEach((point, i) => {
        const near = centres.findIndex((c) => Math.abs(c.x - point.x - dx) < width * 0.007 && Math.abs(c.y - point.y - dy) < height * 0.006);
        if (near >= 0) matches.set(group[i]!.key, near);
      });
      return [{ group, matches, dx, dy, distance: Math.hypot(dx * 1.5, dy) }];
    }),
  );
}

/**
 * The choices of one question are moved together: their distance to each other is usually right
 * even when their place on the page is not. Questions that fit best choose first.
 */
function snapTicks(fields: readonly FormField[], boxes: readonly Rect[], ink: Ink, drift: Drift): Map<string, Box> {
  const { width, height } = ink;
  const fits = tickGroups(fields).flatMap((group) => tickFits(group, boxes, ink, height * 0.035, drift(middleOf(group) * height)));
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

/** A printed line. In a photo it can be a little tilted. `isGrid` is set for the bottom of a row of letter boxes. */
type Rule = { left: number; right: number; slope: number; yAt: (x: number) => number; thickness: number; isGrid?: boolean };

function findRules(ink: Ink): Rule[] {
  const thin = withoutBlocks(ink);
  const rules = dashedRules(thin);
  for (const runs of shapesOf(thin, Math.round(ink.width * 0.008))) {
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
    rules.push({ left, right, slope, thickness, yAt: (x) => meanY + slope * (x - meanX) });
  }
  return rules;
}

/** "- - - - -" and "........" are lines to write on, too. The dots that lead to an amount are farther apart. */
function dashedRules(ink: Ink): Rule[] {
  const dashes = shapesOf(ink, 2).flatMap((runs): Rule[] => {
    const left = Math.min(...runs.map((r) => r.from));
    const right = Math.max(...runs.map((r) => r.to)) + 1;
    const thickness = runs.at(-1)!.y - runs[0]!.y + 1;
    if (right - left > ink.width * 0.016 || thickness > ink.height * 0.0025) return [];
    const y = (runs[0]!.y + runs.at(-1)!.y) / 2;
    return [{ left, right, slope: 0, thickness, yAt: () => y }];
  });
  dashes.sort((a, b) => a.left - b.left);
  const rows: Rule[][] = [];
  const open = new Map<number, Rule[]>(); // The row that ended last at each height.
  for (const dash of dashes) {
    const y = Math.round(dash.yAt(0));
    const row = [0, -1, 1, -2, 2].map((d) => open.get(y + d)).find((r) => {
      const last = r?.at(-1);
      return last && dash.left > last.right && dash.left - last.right < ink.width * 0.008 && Math.abs(dash.right - dash.left - last.right + last.left) < 5;
    });
    if (row) row.push(dash);
    else rows.push([dash]);
    open.set(y, row ?? rows.at(-1)!);
  }
  return rows
    .filter((row) => row.length >= 8)
    .map((row) => ({ ...through(row), left: row[0]!.left, right: row.at(-1)!.right }))
    .filter((r) => Math.abs(r.slope) <= 0.12);
}

/** The ink without solid areas such as a black heading bar. A line that touches one would otherwise be taken for a part of it. */
function withoutBlocks(ink: Ink): Ink {
  const { width, height, at } = ink;
  const most = height * 0.005;
  const thin = at.slice();
  // For each column, the first and last row of the stretch of ink that was seen last.
  const start = new Int32Array(width);
  const last = new Int32Array(width).fill(-2);
  const finish = (x: number) => {
    if (last[x]! - start[x]! + 1 > most) for (let y = start[x]!; y <= last[x]!; y++) thin[y * width + x] = 0;
  };
  forEachRun(ink, (y, from, to) => {
    for (let x = from; x <= to; x++) {
      if (last[x] !== y - 1) {
        finish(x);
        start[x] = y;
      }
      last[x] = y;
    }
  });
  for (let x = 0; x < width; x++) finish(x);
  // An upright stroke that only crosses a line leaves a small gap in it, which is closed again.
  forEachRun(ink, (y, from, to) => {
    const row = y * width;
    let seen = -Infinity;
    for (let x = from; x <= to; x++) {
      if (!thin[row + x]) continue;
      if (x - seen > 1 && x - seen <= 9) thin.fill(1, row + seen + 1, row + x);
      seen = x;
    }
  });
  return { width, height, at: thin };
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

type Candidate = { field: FormField; rule: Rule; from: number; to: number; empty: number; cost: number; off: number; ends: number; fits: boolean };
type Space = Pick<FormField, "box" | "tilt">;

/** Nothing gets printed where something is already written. */
const blankSpaces = (fields: readonly FormField[]) => fields.filter((f) => f.box && f.type !== "checkbox" && f.options.length === 0 && f.existingValue === null);

function snapSpaces(fields: readonly FormField[], rules: readonly Rule[], ink: Ink, drift: Drift): Map<string, Space> {
  const blank = blankSpaces(fields);
  const driftAt = ({ y1, y2 }: Box) => drift(((y1 + y2) / 2) * ink.height);
  const wanted = blank.map((field) => linesFor(field, field.box!, rules, ink, driftAt(field.box!))).filter((candidates) => candidates.length > 0);
  const found = new Map(assign(wanted, ink.height * 0.045).map(({ field, rule, empty }) => [field.id, spaceAbove(field, rule, empty, ink)]));
  const spaces = [...found.values()];
  for (const field of blank) if (!found.has(field.id)) found.set(field.id, tiltedLike(spaces, field.box!, driftAt(field.box!) / ink.height));
  return found;
}

const moved = (box: Box, down: number): Box => (down ? { ...box, y1: Math.max(0, box.y1 + down), y2: Math.min(1, box.y2 + down) } : box);

/** The printed lines that could belong to a field, the likeliest first. `reach` is how far away they may be, in both directions. */
function linesFor(field: FormField, box: Box, rules: readonly Rule[], ink: Ink, drift: number, reach?: number): Candidate[] {
  const { width, height } = ink;
  const [left, right, bottom] = [box.x1 * width, box.x2 * width, box.y2 * height + drift];
  const wide = right - left;
  const candidates: Candidate[] = [];
  // Letter boxes only go to letter boxes. If none are found, the field stays where it is.
  for (const rule of field.cells ? gridLines(field, field.cells, rules, left, right, ink) : rules) {
    const [from, to] = [Math.max(left, rule.left), Math.min(right, rule.right)];
    if (to - from < Math.min(wide, rule.right - rule.left) * 0.6 || to - from < wide * 0.4) continue;
    const off = rule.yAt((from + to) / 2) - bottom;
    if (off < -(reach ?? height * 0.03) || off > (reach ?? height * 0.037)) continue;
    const empty = rule.isGrid ? 0 : emptyAbove(ink, rule, from, to);
    if (!rule.isGrid && empty < height * 0.0075) continue; // A line under a heading, not a line to write on.
    // A line that begins and ends where the field does is very likely the right one.
    const ends = Math.min(Math.abs(rule.left - left), width * 0.05) + Math.min(Math.abs(rule.right - right), width * 0.05);
    const fits = ends < width * 0.025;
    const cost = fits ? Math.abs(off) * 0.4 : Math.abs(off) + ends * 0.15;
    candidates.push({ field, rule, from, to, empty, cost, off, ends, fits });
  }
  return candidates.sort((a, b) => a.cost - b.cost);
}

/**
 * The bottom of "SSN |_|_|_| - |_|_| - |_|_|_|_|". It can be one line, several short ones, or part
 * of a line across the whole page. What tells it from all others are the strokes that rise from it.
 */
function gridLines(field: FormField, cells: number, rules: readonly Rule[], left: number, right: number, ink: Ink): Rule[] {
  const middle = (left + right) / 2;
  const slack = (right - left) / cells / 2;
  const tall = (field.box!.y2 - field.box!.y1) * ink.height;
  const near = rules.filter((r) => r.right > left - slack && r.left < right + slack);
  return near.flatMap((first): Rule[] => {
    const parts = near.filter((p) => Math.abs(p.yAt(middle) - first.yAt(middle)) < 4);
    if (parts[0] !== first) return []; // Each row of lines once.
    const line = {
      ...through(parts),
      left: Math.max(left - slack, Math.min(...parts.map((p) => p.left))),
      right: Math.min(right + slack, Math.max(...parts.map((p) => p.right))),
      isGrid: true,
    };
    return strokesOn(line, tall, ink) >= Math.max(2, cells * 0.6) ? [line] : [];
  });
}

/** One line through several short ones at the same height. A single box is too short to show the slope of its row. */
function through(parts: readonly Rule[]): Rule {
  const ends = parts.flatMap((p) => [p.left, p.right].map((x) => ({ x, y: p.yAt(x), weight: p.right - p.left })));
  const all = ends.reduce((sum, e) => sum + e.weight, 0);
  const mean = (value: (e: (typeof ends)[number]) => number) => ends.reduce((sum, e) => sum + value(e) * e.weight, 0) / all;
  const [meanX, meanY] = [mean((e) => e.x), mean((e) => e.y)];
  const slope = mean((e) => (e.x - meanX) * (e.y - meanY)) / (mean((e) => (e.x - meanX) ** 2) || 1);
  return { ...parts[0]!, slope, yAt: (x) => meanY + slope * (x - meanX) };
}

/** Upright strokes that rise from a line to at least half the height of its letter boxes. */
function strokesOn(line: Rule, tall: number, ink: Ink): number {
  let count = 0;
  let last = -Infinity;
  for (let x = Math.round(line.left) - 2; x <= line.right + 2; x++) {
    const foot = line.yAt(x) - line.thickness / 2;
    let rises = true;
    for (let up = 5; rises && up <= Math.max(5, tall / 2); up += 4) {
      const y = Math.round(foot - up);
      rises = isInk(ink, x, y) || isInk(ink, x - 1, y) || isInk(ink, x + 1, y);
    }
    if (!rises) continue;
    if (x - last > 4) count++;
    last = x;
  }
  return count;
}
/**
 * Gives each field one line, and each stretch of line to one field, at the lowest cost in all.
 * Taking the nearest line for each field in turn would let one field take its neighbour's.
 */
function assign(wanted: readonly Candidate[][], unplaced: number): Candidate[] {
  if (wanted.length === 0) return [];
  // A long line under several columns has a slot for each of them. The narrowest fields make the slots,
  // because a field as wide as the page would turn the whole line into a single one.
  const slots: Candidate[] = [];
  const slotOf = (c: Candidate): number => {
    const shared = (s: Candidate) => (Math.min(s.to, c.to) - Math.max(s.from, c.from)) / Math.min(s.to - s.from, c.to - c.from);
    return slots.findIndex((s) => Math.abs(s.rule.yAt(c.from) - c.rule.yAt(c.from)) < 2 && shared(s) > 0.3);
  };
  for (const c of wanted.flat().sort((a, b) => a.to - a.from - (b.to - b.from))) if (slotOf(c) < 0) slots.push(c);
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

/**
 * A model sees writing, so it mostly knows where that is, even if it is off about the empty places
 * around it. So writing only goes along with them if that does not take it away from its printed line.
 */
function placeOfWriting(box: Box, drift: number, rules: readonly Rule[], { width, height }: Ink): Space {
  const middle = ((box.x1 + box.x2) / 2) * width;
  const lines = rules.filter((r) => r.left <= middle && r.right >= middle && r.right - r.left > (box.x2 - box.x1) * width * 0.6);
  const nearest = ({ y2 }: Box) =>
    lines.map(({ slope, yAt }) => ({ slope, off: yAt(middle) - y2 * height })).sort((a, b) => Math.abs(a.off) - Math.abs(b.off))[0] ?? { slope: 0, off: Infinity };
  const there = moved(box, drift / height);
  const place = Math.abs(nearest(box).off) < Math.abs(nearest(there).off) ? box : there;
  const { slope, off } = nearest(place);
  if (Math.abs(off) > height * 0.012) return { box: place };
  // Writing stands on its line. A model often puts the bottom of the box a little too high.
  const onLine = { box: moved(place, off / height) };
  return Math.abs(slope) < 0.002 ? onLine : { ...onLine, tilt: (slope * width) / height };
}

/**
 * No line was found, for example under a bright reflection. The lines around it still show how
 * the page is tilted there, and how far off the model is. If it is not off, it drew its upright box
 * around the whole tilted space, so the middle of the line is higher than the bottom of the box.
 * A drift was measured at the middle of the lines, so it has that in it already.
 */
function tiltedLike(spaces: readonly Space[], box: Box, drift: number): Space {
  const near = spaces
    .map((s) => ({ tilt: s.tilt ?? 0, away: Math.abs(s.box!.y2 - box.y2) }))
    .sort((a, b) => a.away - b.away)
    .slice(0, 5)
    .sort((a, b) => a.tilt - b.tilt);
  const tilt = near[near.length >> 1]?.tilt ?? 0;
  if (drift) return { box: moved(box, drift), ...(tilt ? { tilt } : {}) };
  const drop = Math.abs(tilt) * (box.x2 - box.x1);
  return tilt && box.y2 - box.y1 > drop ? { box: { ...box, y2: box.y2 - drop / 2 }, tilt } : { box };
}

function spaceAbove(field: FormField, rule: Rule, empty: number, { width, height }: Ink): Space {
  const { x1, x2, y1, y2 } = field.box!;
  const near = width * 0.03;
  const [left, right] = [x1 * width, x2 * width];
  // Letter boxes are divided evenly, so their width has to stay as it was read.
  const from = field.cells ? left : Math.abs(rule.left - left) < near ? rule.left : Math.max(left, rule.left);
  const to = field.cells ? right : Math.abs(rule.right - right) < near ? rule.right : Math.min(right, rule.right);
  const bottom = rule.yAt((from + to) / 2) - rule.thickness / 2 - 1;
  const read = (y2 - y1) * height;
  const oneLine = height * 0.024;
  const tall = field.cells ? read : Math.min(empty, ["long_text", "address"].includes(field.type) ? Math.max(read, oneLine) : oneLine);
  const box = { x1: from / width, x2: to / width, y1: Math.max(0, bottom - tall) / height, y2: bottom / height };
  // A tenth of a degree is nothing that anybody could see.
  return Math.abs(rule.slope) < 0.002 ? { box } : { box, tilt: (rule.slope * width) / height };
}

// ---------------------------------------------------------------------------
// Drift
// ---------------------------------------------------------------------------

/** How many pixels a place has to move down (or up, if negative) at a height of the page. */
type Drift = (y: number) => number;
/** A printed line or box that could belong to a question: how far away it is, and what speaks against it. */
type Clue = { off: number; sure: boolean; doubt: number };

/**
 * A model is not off at random. Where one place is half a line too low, its neighbours are too, and
 * then the nearest line is the wrong one for all of them. So before anything looks for its line, all
 * questions together say how far off the model is at each height. The drift may only change gradually
 * from row to row. Of all courses down the page, this takes the one that fits the print best.
 */
function driftOf(fields: readonly FormField[], { ink, boxes, rules }: Paper): Drift {
  const { width, height } = ink;
  const questions = [
    ...tickGroups(fields).map((group) => ({ y: middleOf(group) * height, clues: tickClues(group, boxes, ink) })),
    ...blankSpaces(fields).map((field) => ({ y: ((field.box!.y1 + field.box!.y2) / 2) * height, clues: lineClues(field, rules, ink) })),
  ]
    .filter((q) => q.clues.length > 0)
    .sort((a, b) => a.y - b.y);
  if (questions.length < 3) return () => 0;

  const step = Math.max(1, Math.round(width / 340));
  const most = Math.round((height * REACH) / step);
  const shifts = Array.from({ length: most * 2 + 1 }, (_, i) => (i - most) * step);
  const nothing = height * 0.02; // So that a question whose own line was not found cannot outvote the others.
  const costOf = ({ clues }: (typeof questions)[number], shift: number) =>
    Math.min(nothing, ...clues.map((c) => Math.abs(c.off - shift) * (c.sure ? 0.4 : 1) + c.doubt)) + Math.abs(shift) * 0.04;

  let total = shifts.map((shift) => costOf(questions[0]!, shift));
  const cameFrom: number[][] = [];
  for (const [i, question] of questions.slice(1).entries()) {
    // From row to row it may change. Within a row there is no reason to.
    const stiff = step * (0.4 + 2 * Math.exp(-(question.y - questions[i]!.y) / (height * 0.014)));
    const back: number[] = [];
    total = shifts.map((shift, to) => {
      let least = Infinity;
      for (let j = 0; j < shifts.length; j++) {
        const cost = total[j]! + Math.abs(to - j) * stiff;
        if (cost < least) [least, back[to]] = [cost, j];
      }
      return least + costOf(question, shift);
    });
    cameFrom.push(back);
  }
  let at = total.indexOf(Math.min(...total));
  const course = [shifts[at]!];
  for (const back of cameFrom.reverse()) course.unshift(shifts[(at = back[at]!)]!);

  // Some course always fits a little better than none. A real drift leaves next to nothing over.
  const leftOver = (shiftOf: (i: number) => number) =>
    questions.reduce((sum, { clues }, i) => sum + Math.min(nothing, ...clues.map((c) => Math.abs(c.off - shiftOf(i)) + c.doubt)), 0);
  if (leftOver((i) => course[i]!) > leftOver(() => 0) * 0.6) return () => 0;

  return (y) => {
    const after = questions.findIndex((q) => q.y >= y);
    if (after < 0) return course.at(-1)!;
    if (after === 0) return course[0]!;
    const [a, b] = [questions[after - 1]!.y, questions[after]!.y];
    return course[after - 1]! + (course[after]! - course[after - 1]!) * (b === a ? 0.5 : (y - a) / (b - a));
  };
}

/** The farthest drift that is looked for, as a part of the height. That is about 14 mm on paper. */
const REACH = 0.05;

const middleOf = (group: readonly Wanted[]) => group.reduce((sum, { box }) => sum + (box.y1 + box.y2) / 2, 0) / group.length;

const tickClues = (group: readonly Wanted[], boxes: readonly Rect[], ink: Ink): Clue[] =>
  tickFits(group, boxes, ink, ink.height * REACH, 0).flatMap(({ matches, dx, dy }) => {
    const share = matches.size / group.length;
    return share < 0.5 ? [] : [{ off: dy, sure: group.length > 1 && share === 1, doubt: Math.abs(dx) * 0.5 + (1 - share) * ink.height * 0.025 }];
  });

const lineClues = (field: FormField, rules: readonly Rule[], ink: Ink): Clue[] =>
  linesFor(field, field.box!, rules, ink, 0, ink.height * REACH).map(({ off, ends, fits }) => ({ off, sure: fits, doubt: fits ? 0 : ends * 0.15 }));
