import { differencesBetween } from "./compare";
import type { Decoy } from "./decoys";
import { CHOICE_TYPES } from "./field-types";
import { MOST_OPTIONS, type Box, type FormDoc, type FormField, type MissedField, type ModelBox, type PageExtraction, type PageVerification } from "./schema";

/** Turns what the models return for each page into the one form the app works with. */

const FULL = 1000;
const TOLERANCE = 8; // How far a box may stick out of the page before it counts as wrong.

function boxProblem(box: ModelBox): string | null {
  const [top, left, bottom, right] = box as [number, number, number, number];
  if (box.length !== 4) return "must have exactly 4 numbers: [ymin, xmin, ymax, xmax]";
  if (bottom <= top || right <= left) return "is inside out: the order is [ymin, xmin, ymax, xmax]";
  if (Math.min(...box) < -TOLERANCE || Math.max(...box) > FULL + TOLERANCE) {
    return "lies outside the page: the numbers go from 0 to 1000";
  }
  return null;
}

/**
 * Rules the JSON schema cannot express. Anything returned here is sent back to the model
 * for its one retry.
 */
export function extractionProblems(page: PageExtraction): string[] {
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
    const wrongBox = field.box_2d && boxProblem(field.box_2d);
    if (wrongBox) problems.push(`${where}: box_2d ${wrongBox}`);
    field.options.forEach((option, j) => {
      const wrong = option.box_2d && boxProblem(option.box_2d);
      if (wrong) problems.push(`${where}: options[${j}].box_2d ${wrong}`);
    });
  });
  return problems;
}

/** Thousandths to fractions of the page. A box that is still wrong after the retry becomes null. */
export function toBox(box: ModelBox | null): Box | null {
  if (!box || boxProblem(box)) return null;
  const [y1, x1, y2, x2] = box.map((n) => Math.min(1, Math.max(0, n / FULL))) as [number, number, number, number];
  return x2 > x1 && y2 > y1 ? { x1, y1, x2, y2 } : null;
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

export function toFormFields(page: PageExtraction, pageNumber: number): FormField[] {
  const taken = new Set<string>();
  return page.fields.map((field) => {
    const options = CHOICE_TYPES.has(field.type) ? field.options.filter((o) => o.label.trim()).slice(0, MOST_OPTIONS) : [];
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
      options: type === "text" ? [] : options.map((o) => ({ label: cut(o.label.trim(), 400), box: toBox(o.box_2d) })),
      helpText: cutOrNull(field.help_text, 1200),
      dateFormat: type === "date" ? cutOrNull(field.date_format, 60) : null,
      cells: cells !== null && cells >= 2 && cells <= 60 ? cells : null,
      existingValue: cutOrNull(field.existing_value, 2000),
      box: toBox(field.box_2d),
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

/** Ids the second reader left out, repeated or made up, and answers that contradict themselves. Sent back for its one retry. */
export function verificationProblems(result: PageVerification, list: readonly { id: string; type: string }[]): string[] {
  const types = new Map(list.map((f) => [f.id, f.type]));
  const counts = new Map<string, number>();
  for (const check of result.checks) counts.set(check.id, (counts.get(check.id) ?? 0) + 1);
  const problems: string[] = [];
  const missing = list.filter((f) => !counts.has(f.id)).map((f) => f.id);
  if (missing.length) problems.push(`checks is missing these ids: ${missing.join(", ")}`);
  for (const [id, count] of counts) {
    if (!types.has(id)) problems.push(`checks has an id that is not in the list: ${id}`);
    else if (count > 1) problems.push(`checks has ${count} entries for ${id}`);
  }
  for (const { id, verdict, differs_in, options } of result.checks) {
    if (verdict === "disagree" && differs_in === "nothing") problems.push(`${id}: verdict is disagree but differs_in is nothing`);
    if (verdict === "agree" && differs_in !== "nothing") problems.push(`${id}: verdict is agree but differs_in is ${differs_in}`);
    if (verdict === "agree" && CHOICE_TYPES.has(types.get(id) as never) && options.length === 0) {
      problems.push(`${id}: options is empty, but this is a ${types.get(id)}`);
    }
  }
  return problems;
}

/**
 * Puts the second reading next to the first one. Nothing is corrected here: each difference
 * is recorded, so that the person can see both readings and choose.
 */
export function toPageCheck(
  result: PageVerification,
  fields: readonly FormField[],
  decoys: readonly Decoy[],
  pageNumber: number,
): PageCheck {
  const byId = new Map(result.checks.map((c) => [c.id, c]));
  const caught = decoys.filter((d) => byId.get(d.id)?.verdict !== "agree").length;
  const careless = caught < decoys.length;

  const checks: PageCheck["checks"] = {};
  for (const field of fields) {
    const check = byId.get(field.id);
    if (!check) {
      checks[field.id] = notChecked("The second reader did not report on this field.");
      continue;
    }
    const isUnreadable = check.verdict === "unreadable";
    const differences = isUnreadable ? [] : differencesBetween(field, check);
    if (differences.length === 0 && !isUnreadable && careless) {
      checks[field.id] = notChecked("The second reader missed a trap on this page, so its approval does not count.");
      continue;
    }
    checks[field.id] = {
      verdict: isUnreadable ? "unreadable" : differences.length ? "disagree" : "agree",
      differences,
      seenLabel: cutOrNull(check.seen_label, 1200),
      seenValue: cutOrNull(check.written, 2000),
      seenOptions: check.options.map((o) => cut(o.trim(), 400)).filter(Boolean).slice(0, MOST_OPTIONS),
      reason: cut(check.reason.trim(), 1200),
    };
  }

  const taken = new Set(fields.map((f) => f.id));
  const decoyLabels = new Set(decoys.map((d) => d.label));
  const missed = result.missed_fields
    .filter((m) => m.label.trim() && !decoyLabels.has(m.label))
    .slice(0, 40)
    .map((m) => fromMissed(m, pageNumber, taken));
  return { checks, missed, decoys: { planted: decoys.length, caught } };
}

const notChecked = (reason: string): NonNullable<FormField["check"]> => ({
  verdict: "not_checked",
  differences: [],
  seenLabel: null,
  seenValue: null,
  seenOptions: [],
  reason,
});

function fromMissed(missed: MissedField, pageNumber: number, taken: Set<string>): FormField {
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
    box: toBox(missed.box_2d),
    confidence: "low",
    source: "second_reader",
    check: {
      verdict: "disagree",
      differences: ["not_on_page"],
      seenLabel: cut(missed.label.trim(), 1200),
      seenValue: null,
      seenOptions: [],
      reason: cut(`Only the second reader saw this field. ${missed.where}`.trim(), 1200),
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
        check: checks.get(page.page)?.checks[field.id] ?? notChecked("The second reader has not checked this page."),
      })),
    ),
  };
}
