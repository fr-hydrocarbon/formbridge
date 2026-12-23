import type { FormDoc, FormField } from "./schema";

/**
 * The review step: the two readings side by side, and a person decides. Nothing in here
 * runs by itself. Each function is one button on the screen.
 */

export type IssueKind = "label" | "value" | "not_on_page" | "other" | "unreadable";

/** What there is to decide about a field, or null if there is nothing. */
export function issueOf(field: FormField): IssueKind | null {
  const check = field.check;
  if (check?.verdict === "unreadable") return "unreadable";
  if (check?.verdict !== "disagree") return null;
  switch (check.differsIn) {
    case "label":
      return check.seenLabel ? "label" : "other";
    case "existing_value":
      return "value";
    case "not_on_page":
      return "not_on_page";
    default:
      return "other";
  }
}

const decided = (field: FormField, change: Partial<FormField> = {}): FormField => ({
  ...field,
  ...change,
  check: field.check && { ...field.check, verdict: "decided" },
});

const update = (form: FormDoc, id: string, change: (field: FormField) => FormField): FormDoc => ({
  ...form,
  fields: form.fields.map((f) => (f.id === id ? change(f) : f)),
});

/** Keep what the first reader found. */
export const keepFirst = (form: FormDoc, id: string): FormDoc => update(form, id, (f) => decided(f));

/** Take the second reader's label or handwriting instead. */
export function takeSecond(form: FormDoc, id: string): FormDoc {
  return update(form, id, (field) => {
    const kind = issueOf(field);
    if (kind === "label") return decided(field, { label: field.check!.seenLabel! });
    if (kind === "value") return decided(field, { existingValue: field.check!.seenValue });
    return field;
  });
}

export const removeField = (form: FormDoc, id: string): FormDoc => ({
  ...form,
  fields: form.fields.filter((f) => f.id !== id),
});

/** Puts a field that only the second reader saw onto the form, where it belongs on the page. */
export function addMissed(form: FormDoc, missed: FormField): FormDoc {
  const field = decided(missed);
  const top = missed.box?.y1 ?? 1;
  const after = form.fields.findLastIndex(
    (f) => f.page < missed.page || (f.page === missed.page && (f.box?.y1 ?? 0) <= top),
  );
  const fields = [...form.fields];
  fields.splice(after + 1, 0, field);
  return { ...form, fields };
}
