import { normalizeForMatch } from "./evidence";
import type { FormField } from "./schema";

const LONGEST = 60;

/**
 * Some forms use a label twice, such as "ZIP code" for the old and for the new address. Away from the
 * paper, nobody can tell which is which. For these questions, this is the part of the form to name with them.
 */
export function partsToName(fields: readonly FormField[]): ReadonlyMap<string, string> {
  const alike = new Map<string, FormField[]>();
  for (const field of fields) {
    const key = normalizeForMatch(field.label);
    alike.set(key, [...(alike.get(key) ?? []), field]);
  }
  const parts = new Map<string, string>();
  for (const group of alike.values()) {
    if (new Set(group.map((f) => f.section)).size < 2) continue; // The part would not help to tell them apart.
    for (const { id, section } of group) {
      const part = section?.replace(/[\s:.]+$/u, "");
      if (part) parts.set(id, part.length > LONGEST ? `${part.slice(0, LONGEST - 1).trimEnd()}…` : part);
    }
  }
  return parts;
}

/** What to call a question: its printed label, and before it the part of the form where that is needed. */
export function namesOf(fields: readonly FormField[]): (field: FormField) => string {
  const parts = partsToName(fields);
  return ({ id, label }) => (parts.has(id) ? `${parts.get(id)}: ${label}` : label);
}
