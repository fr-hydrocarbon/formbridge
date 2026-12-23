import type { Size } from "@/lib/image/fit";
import {
  CHOICE_TYPES,
  type Box,
  type FormDoc,
  type FormField,
  type MissedField,
  type PageExtraction,
  type PageVerification,
} from "./schema";
import type { Decoy } from "./decoys";

/** Turns what the models return for each page into the one form the app works with. */

const TOLERANCE = 12; // Pixels a box may stick out of the page before it counts as wrong.

function boxProblem(box: Box, size: Size): string | null {
  const numbers = [box.x1, box.y1, box.x2, box.y2];
  if (!numbers.every(Number.isFinite)) return "has a coordinate that is not a number";
  if (box.x2 <= box.x1 || box.y2 <= box.y1) return "is inside out: x2 must be greater than x1 and y2 greater than y1";
  const outside =
    box.x1 < -TOLERANCE || box.y1 < -TOLERANCE || box.x2 > size.width + TOLERANCE || box.y2 > size.height + TOLERANCE;
  if (outside) return `lies outside the image, which is ${size.width} x ${size.height} pixels`;
  return null;
}

/**
 * Rules the JSON schema cannot express. Anything returned here is sent back to the model
 * for its one retry.
 */
export function extractionProblems(page: PageExtraction, size: Size): string[] {
  const problems: string[] = [];
  if (page.page_kind !== "form") {
    if (page.fields.length) problems.push(`page_kind is ${page.page_kind} but fields is not empty`);
    return problems;
  }
  // A turned page is sent back empty on purpose. The app turns it and asks again.
  if (page.rotation !== "upright") return problems;
  if (page.fields.length === 0) problems.push("page_kind is form but fields is empty");

  const seen = new Set<string>();
  page.fields.forEach((field, i) => {
    const where = `fields[${i}] (${field.id || "no id"})`;
    if (!field.id.trim()) problems.push(`${where}: id is empty`);
    if (seen.has(field.id)) problems.push(`${where}: id is used twice`);
    seen.add(field.id);
    if (!field.label.trim()) problems.push(`${where}: label is empty`);
    if (CHOICE_TYPES.has(field.type) && field.options.length < 2) {
      problems.push(`${where}: ${field.type} needs at least 2 options. Use checkbox for a single tick box`);
    }
    if (!CHOICE_TYPES.has(field.type) && field.options.length > 0) {
      problems.push(`${where}: ${field.type} must not have options`);
    }
    if (field.box) {
      const wrong = boxProblem(field.box, size);
      if (wrong) problems.push(`${where}: box ${wrong}`);
    }
    field.options.forEach((option, j) => {
      const wrong = option.box ? boxProblem(option.box, size) : null;
      if (wrong) problems.push(`${where}: options[${j}].box ${wrong}`);
    });
  });
  return problems;
}

/** Pixels to fractions of the page. A box that is still wrong after the retry becomes null. */
export function toUnitBox(box: Box | null, size: Size): Box | null {
  if (!box || boxProblem(box, size)) return null;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const unit = {
    x1: clamp(box.x1 / size.width),
    y1: clamp(box.y1 / size.height),
    x2: clamp(box.x2 / size.width),
    y2: clamp(box.y2 / size.height),
  };
  return unit.x2 > unit.x1 && unit.y2 > unit.y1 ? unit : null;
}

export function toPixelBox(box: Box | null, size: Size): Box | null {
  if (!box) return null;
  return {
    x1: Math.round(box.x1 * size.width),
    y1: Math.round(box.y1 * size.height),
    x2: Math.round(box.x2 * size.width),
    y2: Math.round(box.y2 * size.height),
  };
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const cutOrNull = (text: string | null, max: number) => (text?.trim() ? cut(text.trim(), max) : null);

function uniqueId(wanted: string, taken: Set<string>): string {
  const base = wanted.trim().replace(/[^\p{L}\p{N}_]+/gu, "_").slice(0, 80) || "field";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  taken.add(id);
  return id;
}

export function toFormFields(page: PageExtraction, pageNumber: number, size: Size): FormField[] {
  const taken = new Set<string>();
  return page.fields.map((field) => {
    const options = CHOICE_TYPES.has(field.type) ? field.options.filter((o) => o.label.trim()) : [];
    // A choice with fewer than two readable options cannot be offered as a choice.
    const type = CHOICE_TYPES.has(field.type) && options.length < 2 ? "text" : field.type;
    const cells = field.cells !== null ? Math.round(field.cells) : null;
    return {
      id: uniqueId(`p${pageNumber}_${field.id}`, taken),
      page: pageNumber,
      section: cutOrNull(field.section, 400),
      label: cut(field.label.trim() || "(no label)", 1200),
      type,
      required: field.required,
      consent: field.consent,
      filledBy: field.filled_by,
      options: type === "text" ? [] : options.map((o) => ({ label: cut(o.label.trim(), 400), box: toUnitBox(o.box, size) })),
      helpText: cutOrNull(field.help_text, 1200),
      dateFormat: type === "date" ? cutOrNull(field.date_format, 60) : null,
      cells: cells !== null && cells >= 2 && cells <= 60 ? cells : null,
      existingValue: cutOrNull(field.existing_value, 2000),
      box: toUnitBox(field.box, size),
      confidence: field.confidence,
      source: "first_reader",
      check: null,
    };
  });
}

export type PageCheck = {
  checks: Record<string, NonNullable<FormField["check"]>>;
  /** Fields only the second reader saw. The person decides whether to add them. */
  missed: FormField[];
  decoys: { planted: number; caught: number };
};

/** Ids the second reader left out, repeated, or made up. Sent back for its one retry. */
export function verificationProblems(result: PageVerification, expectedIds: readonly string[]): string[] {
  const expected = new Set(expectedIds);
  const counts = new Map<string, number>();
  for (const check of result.checks) counts.set(check.id, (counts.get(check.id) ?? 0) + 1);
  const problems: string[] = [];
  const missing = expectedIds.filter((id) => !counts.has(id));
  if (missing.length) problems.push(`checks is missing these ids: ${missing.join(", ")}`);
  for (const [id, count] of counts) {
    if (!expected.has(id)) problems.push(`checks has an id that is not in the list: ${id}`);
    else if (count > 1) problems.push(`checks has ${count} entries for ${id}`);
  }
  return problems;
}

/**
 * Attaches the second reader's verdicts. Nothing is corrected here: a disagreement is
 * recorded next to the first reading so the person can see both and choose.
 */
export function toPageCheck(
  result: PageVerification,
  fields: readonly FormField[],
  decoys: readonly Decoy[],
  pageNumber: number,
  size: Size,
): PageCheck {
  const byId = new Map(result.checks.map((c) => [c.id, c]));
  const caught = decoys.filter((d) => byId.get(d.id)?.verdict !== "agree").length;
  const careless = caught < decoys.length;

  const checks: PageCheck["checks"] = {};
  for (const field of fields) {
    const check = byId.get(field.id);
    if (!check) {
      checks[field.id] = {
        verdict: "not_checked",
        seenLabel: null,
        seenValue: null,
        reason: "The second reader did not report on this field.",
        differsIn: "nothing",
      };
    } else if (careless && check.verdict === "agree") {
      checks[field.id] = {
        verdict: "not_checked",
        seenLabel: cutOrNull(check.seen_label, 1200),
        seenValue: cutOrNull(check.seen_value, 2000),
        reason: "The second reader missed a trap on this page, so its approval does not count.",
        differsIn: "nothing",
      };
    } else {
      checks[field.id] = {
        verdict: check.verdict,
        seenLabel: cutOrNull(check.seen_label, 1200),
        seenValue: cutOrNull(check.seen_value, 2000),
        reason: cut(check.reason.trim(), 1200),
        differsIn: check.verdict === "agree" ? "nothing" : check.differs_in,
      };
    }
  }

  const taken = new Set(fields.map((f) => f.id));
  const decoyLabels = new Set(decoys.map((d) => d.label));
  const missed = result.missed_fields
    .filter((m) => m.label.trim() && !decoyLabels.has(m.label))
    .slice(0, 40)
    .map((m) => fromMissed(m, pageNumber, size, taken));
  return { checks, missed, decoys: { planted: decoys.length, caught } };
}

function fromMissed(missed: MissedField, pageNumber: number, size: Size, taken: Set<string>): FormField {
  // The second reader does not list options, so a choice it found is asked as plain text.
  const type = CHOICE_TYPES.has(missed.type) ? "text" : missed.type;
  return {
    id: uniqueId(`p${pageNumber}_added_${missed.label.toLowerCase().slice(0, 40)}`, taken),
    page: pageNumber,
    section: null,
    label: cut(missed.label.trim(), 1200),
    type,
    required: false,
    // Nobody has read the small print next to this tick box yet, so leave it to the person.
    consent: type === "checkbox",
    filledBy: "person",
    options: [],
    helpText: null,
    dateFormat: null,
    cells: null,
    existingValue: null,
    box: toUnitBox(missed.box, size),
    confidence: "low",
    source: "second_reader",
    check: {
      verdict: "disagree",
      seenLabel: cut(missed.label.trim(), 1200),
      seenValue: null,
      reason: cut(`Only the second reader saw this field. ${missed.where}`.trim(), 1200),
      differsIn: "not_on_page",
    },
  };
}

export type PageRead = {
  page: number;
  title: string | null;
  issuer: string | null;
  language: string;
  textAimedAtAi: string[];
  fields: FormField[];
};

/** Puts the pages together. The first page that prints a title or issuer names the form. */
export function assembleForm(pages: readonly PageRead[], checks: ReadonlyMap<number, PageCheck>): FormDoc {
  const ordered = [...pages].sort((a, b) => a.page - b.page);
  const languages = new Map<string, number>();
  for (const page of ordered) languages.set(page.language, (languages.get(page.language) ?? 0) + page.fields.length + 1);
  const language = [...languages].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "en";

  return {
    title: ordered.find((p) => p.title)?.title ?? null,
    issuer: ordered.find((p) => p.issuer)?.issuer ?? null,
    language,
    pageCount: ordered.length,
    textAimedAtAi: ordered.flatMap((p) => p.textAimedAtAi).slice(0, 20),
    fields: ordered.flatMap((page) =>
      page.fields.map((field) => ({
        ...field,
        check: checks.get(page.page)?.checks[field.id] ?? {
          verdict: "not_checked" as const,
          seenLabel: null,
          seenValue: null,
          reason: "The second reader has not checked this page.",
          differsIn: "nothing" as const,
        },
      })),
    ),
  };
}
