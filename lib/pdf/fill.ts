import type { Answer, Answers, Box, FormDoc, FormField } from "@/lib/form/schema";
import { handsOff, isTaken } from "@/lib/form/state";
import { chosenOptions, normalizeValue, textForPaper } from "@/lib/form/values";
import { directionOf } from "@/lib/i18n/languages";
import { fitText, LINE_HEIGHT, MIN_SIZE } from "./layout";
import type { Pen } from "./pen";

/** Why an answer is not on the form itself and has to be written in by hand. */
export type NotPlaced = "no_position" | "too_long" | "taken";

/**
 * Writes the answers for one page. Returns the answers it could not place, so that the
 * answer sheet can say so. It never shrinks an answer until it is unreadable and never
 * cuts one short.
 */
export async function fillPage(pen: Pen, form: FormDoc, answers: Answers, page: number): Promise<Map<string, NotPlaced>> {
  const notPlaced = new Map<string, NotPlaced>();
  for (const field of form.fields) {
    const answer = answers[field.id];
    if (field.page !== page || !answer || answer.status !== "answered") continue;
    if (answer.via === "on_form") continue; // It is already written there.
    if (handsOff(field)) continue; // The state rules prevent this. Checked again before ink.
    if (isTaken(field)) {
      if (!isOnPaper(field, answer)) notPlaced.set(field.id, "taken");
      continue;
    }
    const problem = await placeAnswer(pen, form, field, answer);
    if (problem) notPlaced.set(field.id, problem);
  }
  return notPlaced;
}

/** What the person said is what stands there anyway. */
function isOnPaper(field: FormField, answer: Answer): boolean {
  if (field.existingValue === null) return false;
  const written = normalizeValue(field, field.existingValue);
  const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return plain(written.ok ? written.value : field.existingValue) === plain(answer.value);
}

type Area = { left: number; top: number; width: number; height: number };

function toArea(box: Box, pen: Pen): Area {
  return {
    left: box.x1 * pen.width,
    top: box.y1 * pen.height,
    width: (box.x2 - box.x1) * pen.width,
    height: (box.y2 - box.y1) * pen.height,
  };
}

async function placeAnswer(pen: Pen, form: FormDoc, field: FormField, answer: Answer): Promise<NotPlaced | null> {
  if (field.type === "checkbox") {
    if (answer.value !== "yes") return null; // "No" is an empty box.
    if (!field.box) return "no_position";
    cross(pen, toArea(field.box, pen));
    return null;
  }

  const chosen = chosenOptions(field, answer.value);
  if (chosen.length) {
    const boxes = chosen.map((label) => field.options.find((o) => o.label === label)?.box ?? null);
    if (boxes.some((b) => b === null)) return "no_position";
    for (const box of boxes) cross(pen, toArea(box!, pen));
    return null;
  }

  if (!field.box) return "no_position";
  const area = toArea(field.box, pen);
  const text = textForPaper(field, answer.value, form.language).normalize("NFC");
  const write = async () => {
    if (field.cells && placeInCells(pen, area, text, field.cells)) return null;
    return placeText(pen, area, text, directionOf(form.language) === "rtl");
  };
  if (!field.tilt) return write();
  return pen.along((field.tilt * pen.height) / pen.width, area.left + area.width / 2, area.top + area.height, write);
}

/** An X, the mark that every form accepts. */
function cross(pen: Pen, area: Area): void {
  // The model's box can be loose, so the mark is a square in the middle of it.
  const side = Math.min(area.width, area.height, 14);
  const inset = side * 0.14;
  const left = area.left + (area.width - side) / 2 + inset;
  const top = area.top + (area.height - side) / 2 + inset;
  const reach = side - inset * 2;
  const thickness = Math.max(0.9, side * 0.13);
  pen.line(left, top, left + reach, top + reach, thickness);
  pen.line(left, top + reach, left + reach, top, thickness);
}

/** One character in each printed box, as on "SSN |_|_|_|_|_|_|_|_|_|". */
function placeInCells(pen: Pen, area: Area, text: string, cells: number): boolean {
  const characters = [...text.replace(/[\s\-/.()]/g, "")];
  if (characters.length > cells || !pen.canType(text)) return false;
  const cell = area.width / cells;
  const size = Math.min(12, area.height * 0.8, cell * 1.3);
  if (size < MIN_SIZE) return false;
  const measure = pen.measure();
  const baseline = area.top + area.height / 2 + size * 0.36;
  characters.forEach((char, i) => {
    pen.type(char, area.left + cell * (i + 0.5) - measure(char, size) / 2, baseline, size);
  });
  return true;
}

const PADDING = 2;

async function placeText(pen: Pen, area: Area, text: string, rightToLeft: boolean): Promise<NotPlaced | null> {
  const width = area.width - PADDING * 2;
  const left = area.left + PADDING;
  if (width <= 0) return "too_long";

  if (!pen.canType(text)) {
    for (let size = Math.min(12, area.height * 0.75); size >= MIN_SIZE; size -= 0.75) {
      const height = await pen.heightOf(text, { width, size });
      if (height > area.height + 3) continue;
      const top = area.top + Math.max(0, (area.height - height) / 2);
      await pen.paragraph(text, left, top, { width, size, align: rightToLeft ? "right" : "left" });
      return null;
    }
    return "too_long";
  }

  const measure = pen.measure();
  const fitted = fitText(text, width, area.height, measure);
  if (!fitted) return "too_long";
  const { size, lines } = fitted;
  const textHeight = lines.length * size * LINE_HEIGHT;
  const isTall = area.height > size * 3;
  // In a tall box people start writing at the top. In a normal one the text sits in the middle.
  const top = isTall ? area.top + PADDING : area.top + Math.max(0, (area.height - textHeight) / 2);
  lines.forEach((line, i) => {
    const indent = rightToLeft ? width - measure(line, size) : 0;
    pen.type(line, left + indent, top + size * (0.98 + i * LINE_HEIGHT), size);
  });
  return null;
}
