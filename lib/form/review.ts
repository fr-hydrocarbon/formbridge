import { findOption } from "./compare";
import type { Difference, FormDoc, FormField } from "./schema";

/**
 * The review step: the two readings side by side, and a person decides. Nothing in here
 * runs by itself. Each function is one button on the screen.
 */

export type Issue = Difference | "unreadable";

/** What there is to decide about a field now, or null if there is nothing. */
export function issueOf(field: FormField): Issue | null {
  const check = field.check;
  if (check?.verdict === "unreadable") return "unreadable";
  return check?.verdict === "disagree" ? (check.differences[0] ?? null) : null;
}

/**
 * What is still open, one entry for each decision. Questions of one part of the form where the
 * readers differ in the same way are a single decision: if one of them overlooked the heading
 * "To be completed by employer", nobody should have to answer that sixteen times.
 */
export function openDecisions(form: FormDoc): FormField[][] {
  const groups = new Map<string, FormField[]>();
  for (const field of form.fields) {
    const issue = issueOf(field);
    if (!issue) continue;
    const first = issue === "filled_by" ? field.filledBy : issue === "required" ? field.required : null;
    const key = first === null ? field.id : JSON.stringify([issue, first, field.page, field.section]);
    groups.set(key, [...(groups.get(key) ?? []), field]);
  }
  return [...groups.values()];
}

/** One difference is settled. If the readings differ in something else too, that comes up next. */
function settled(field: FormField, change: Partial<FormField> = {}): FormField {
  const differences = field.check?.differences.slice(1) ?? [];
  const verdict = differences.length ? "disagree" : "decided";
  return { ...field, ...change, check: field.check && { ...field.check, differences, verdict } };
}

const update = (form: FormDoc, ids: readonly string[], change: (field: FormField) => FormField): FormDoc => ({
  ...form,
  fields: form.fields.map((f) => (ids.includes(f.id) ? change(f) : f)),
});

/** Keep what the first reader found. */
export const keepFirst = (form: FormDoc, ...ids: string[]): FormDoc => update(form, ids, (f) => settled(f));

/** False when the second reader only said that something is wrong, not what is right. */
export function hasSecondReading(field: FormField): boolean {
  const issue = issueOf(field);
  if (issue === "label") return field.check!.seenLabel !== null;
  if (issue === "options") return field.check!.seenOptions.length > 1;
  return issue === "existing_value" || issue === "filled_by" || issue === "required";
}

/** Take what the second reader found instead. */
export function takeSecond(form: FormDoc, ...ids: string[]): FormDoc {
  return update(form, ids, (field) => {
    if (!hasSecondReading(field)) return field;
    const { seenLabel, seenValue, seenOptions } = field.check!;
    switch (issueOf(field)) {
      case "label":
        return settled(field, { label: seenLabel! });
      case "existing_value":
        return settled(field, { existingValue: seenValue });
      case "options":
        return settled(field, { options: seenOptions.map((label) => ({ label, box: placeOf(field, label) })) });
      case "filled_by":
        return settled(field, { filledBy: field.filledBy === "person" ? "someone_else" : "person" });
      case "required":
        return settled(field, { required: !field.required });
      default:
        return field;
    }
  });
}

/** Only the first reader says where the tick boxes are. An option it did not see has to be ticked by hand. */
const placeOf = ({ options }: FormField, label: string) => options[findOption(options.map((o) => o.label), label)]?.box ?? null;

export const removeField = (form: FormDoc, id: string): FormDoc => ({
  ...form,
  fields: form.fields.filter((f) => f.id !== id),
});

/** Puts a field that only the second reader saw onto the form, where it belongs on the page. */
export function addMissed(form: FormDoc, missed: FormField): FormDoc {
  const field = settled(missed);
  const top = missed.box?.y1 ?? 1;
  const after = form.fields.findLastIndex(
    (f) => f.page < missed.page || (f.page === missed.page && (f.box?.y1 ?? 0) <= top),
  );
  const fields = [...form.fields];
  fields.splice(after + 1, 0, field);
  return { ...form, fields };
}

/** What the two readers left behind, before the person decided anything. */
export type Reading = { form: FormDoc; missed: readonly FormField[] };

/** A decision that was made: its questions as the readers left them, and the first one as it is now, if it is still there. */
export type Settled = { before: [FormField, ...FormField[]]; now: FormField | null };

/** Found by comparing, so that nothing has to be written down at each button. */
export function settledDecisions(read: Reading, now: Reading): Settled[] {
  const current = new Map(now.form.fields.map((f) => [f.id, f]));
  const isOpen = ({ id }: FormField) => {
    const field = current.get(id);
    return field !== undefined && issueOf(field) !== null;
  };
  const stillMissed = new Set(now.missed.map((f) => f.id));
  return [...openDecisions(read.form).filter((fields) => !fields.some(isOpen)), ...read.missed.filter((f) => !stillMissed.has(f.id)).map((f) => [f])].map(
    (fields) => ({ before: fields as Settled["before"], now: current.get(fields[0]!.id) ?? null }),
  );
}

/** Takes a decision back. Its questions are as the readers left them, each in its old place, and open again. */
export function reopen(read: Reading, now: Reading, ids: readonly string[]): Reading {
  const old = new Map(read.form.fields.filter((f) => ids.includes(f.id)).map((f) => [f.id, f]));
  const wasMissed = new Set(read.missed.filter((f) => ids.includes(f.id)).map((f) => f.id));
  const fields = now.form.fields.filter((f) => !wasMissed.has(f.id)).map((f) => old.get(f.id) ?? f);
  const place = new Map(read.form.fields.map((f, i) => [f.id, i]));
  for (const field of old.values()) {
    if (fields.includes(field)) continue;
    const next = fields.findIndex((f) => (place.get(f.id) ?? -1) > place.get(field.id)!);
    fields.splice(next < 0 ? fields.length : next, 0, field);
  }
  const open = new Set([...now.missed.map((f) => f.id), ...wasMissed]);
  return { form: { ...now.form, fields }, missed: read.missed.filter((f) => open.has(f.id)) };
}
