/**
 * Does the line finder (lib/image/snap.ts) work on forms it was not built with? npm run check:places
 *
 * A fillable PDF stores where its fields are, so it brings the right answer along. This script
 * moves every field, the way a model gets positions wrong, lets the finder look for the printed
 * line or tick box, and measures where the ink would land. It asks no model.
 *
 * It moves them in two ways. Each field by itself: that is easy to imagine, but models are rarely
 * wrong like that. And all together: too low at the top of the page, too high further down, with
 * gradual changes in between. That is what we saw in real readings, and it is harder, because the
 * neighbours of a field are off by the same amount and the wrong line is nearer for all of them.
 *
 * The forms below were first opened when the finder was finished. If it is ever tuned on them,
 * the numbers in the README need new forms.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Box, FormField } from "@/lib/form/schema";
import { snapToPaper, studyPaper } from "@/lib/image/snap";
import { grayOf, pdfToPages } from "./lib/node-pages";
import { crossFits, standsOnLine } from "./lib/scoring";

const FORMS = ["f1040", "f13614c", "f8857", "f433f", "fw4p"].map((name) => `https://www.irs.gov/pub/irs-pdf/${name}.pdf`);
/** Farthest move in pixels, on a page about 1,700 pixels wide. 15 pixels are 2 mm on paper. */
const MOVES = [
  { together: false, most: 0 },
  { together: false, most: 15 },
  { together: false, most: 30 },
  { together: true, most: 30 },
  { together: true, most: 60 },
];
const ROUNDS = 3;

type Place = { type: "checkbox" | "long_text" | "text"; name: string; box: Box; cells: number | null };
type Count = { crosses: number; crossesBefore: number; crossesAfter: number; answers: number; answersBefore: number; answersAfter: number };
type Widget = { subtype: string; fieldType: string; fieldName: string; rect: number[]; hidden?: boolean; readOnly?: boolean; checkBox?: boolean; radioButton?: boolean; multiLine?: boolean; comb?: boolean; maxLen?: number };

async function download(url: string): Promise<Uint8Array> {
  const folder = path.resolve(import.meta.dirname, "../.cache/public-forms");
  const file = path.join(folder, path.basename(url));
  if (!existsSync(file)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  return new Uint8Array(readFileSync(file));
}

/** The same "random" moves every time. */
function dice() {
  let seed = 11;
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
}

/** How far down each place moves. Together they follow a slow wave down the page, and each is off by up to 1 mm on top. */
function movesDown(places: readonly Place[], { together, most }: (typeof MOVES)[number], random: () => number): number[] {
  if (!together) return places.map(() => random() * most);
  const [start, waves, whole] = [random() * Math.PI, 0.6 + Math.abs(random()) * 1.6, random()];
  return places.map(({ box }) => most * (0.75 * Math.sin(start + box.y2 * waves * 2 * Math.PI) + 0.25 * whole) + random() * 8);
}

const asField = (place: Place, i: number, [right, down]: [number, number]): FormField => ({
  id: `f${i}`,
  page: 1,
  section: null,
  label: place.name,
  type: place.type,
  required: false,
  consent: false,
  filledBy: "person",
  options: [],
  helpText: null,
  dateFormat: null,
  cells: place.cells,
  existingValue: null,
  box: { x1: place.box.x1 + right, x2: place.box.x2 + right, y1: place.box.y1 + down, y2: place.box.y2 + down },
  confidence: "high",
  source: "first_reader",
  check: null,
});

const hits = (field: FormField, { type, box }: Place): boolean =>
  type === "checkbox" ? crossFits(field.box!, box) : standsOnLine(field, { box });

const totals = new Map<(typeof MOVES)[number], Count>();
let pageCount = 0;
for (const url of FORMS) {
  const bytes = await download(url);
  const random = dice();
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const pictures = await pdfToPages(bytes);
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number);
    const view = page.getViewport({ scale: 1 });
    const places = ((await page.getAnnotations()) as Widget[]).flatMap((w): Place[] => {
      const isTick = w.fieldType === "Btn" && Boolean(w.checkBox || w.radioButton);
      if (w.subtype !== "Widget" || w.hidden || w.readOnly || !(isTick || w.fieldType === "Tx" || w.fieldType === "Ch")) return [];
      const [[ax, ay], [bx, by]] = [view.convertToViewportPoint(w.rect[0]!, w.rect[1]!), view.convertToViewportPoint(w.rect[2]!, w.rect[3]!)] as [number[], number[]];
      const box = {
        x1: Math.min(ax!, bx!) / view.width,
        y1: Math.min(ay!, by!) / view.height,
        x2: Math.max(ax!, bx!) / view.width,
        y2: Math.max(ay!, by!) / view.height,
      };
      return [{ type: isTick ? "checkbox" : w.multiLine ? "long_text" : "text", name: w.fieldName, box, cells: w.comb && w.maxLen! > 1 ? w.maxLen! : null }];
    });
    if (places.length < 4) continue;
    pageCount++;
    const paper = studyPaper(await grayOf(pictures[number - 1]!));
    for (const move of MOVES) {
      const count = totals.get(move) ?? { crosses: 0, crossesBefore: 0, crossesAfter: 0, answers: 0, answersBefore: 0, answersAfter: 0 };
      totals.set(move, count);
      for (let round = 0; round < (move.most ? ROUNDS : 1); round++) {
        // Models are off by a line more often than by a letter.
        const down = movesDown(places, move, random);
        const moved = places.map((p, i) => asField(p, i, [(random() * Math.min(move.most, 30) * 0.25) / paper.ink.width, down[i]! / paper.ink.height]));
        const found = snapToPaper(moved, paper);
        places.forEach((place, i) => {
          const kind = place.type === "checkbox" ? "crosses" : "answers";
          count[kind]++;
          if (hits(moved[i]!, place)) count[`${kind}Before`]++;
          if (hits(found[i]!, place)) count[`${kind}After`]++;
        });
      }
    }
  }
  await doc.loadingTask.destroy();
  console.log(`${path.basename(url)}: done`);
}

const n = (value: number) => value.toLocaleString("en-US");
console.log(`\n${FORMS.length} forms, ${pageCount} pages. Crosses count inside the printed box, answers within 2 mm of their line.\n`);
console.log("| Positions moved by | Crosses before | after | Answers before | after |\n|---|---|---|---|---|");
for (const [{ together, most }, c] of totals) {
  console.log(`| ${most ? `up to ${most} pixels, ${together ? "all together" : "each by itself"}` : "nothing"} | ${n(c.crossesBefore)} of ${n(c.crosses)} | ${n(c.crossesAfter)} of ${n(c.crosses)} | ${n(c.answersBefore)} of ${n(c.answers)} | ${n(c.answersAfter)} of ${n(c.answers)} |`);
}