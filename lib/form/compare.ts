import { normalizeForMatch } from "./evidence";
import { CHOICE_TYPES } from "./field-types";
import type { Difference, FieldCheck, FormField } from "./schema";
import { handsOff } from "./state";
import { normalizeValue } from "./values";

/**
 * Compares the two readings of a field. This is code and not a question to the second
 * reader, because a model that is shown an answer tends to agree with it. So it is only told
 * which question to look at, and never learns what the first reader saw there.
 */
export function differencesBetween(field: FormField, second: FieldCheck): Difference[] {
  if (second.differs_in === "not_on_page") return ["not_on_page"];
  const found: Difference[] = second.differs_in === "nothing" ? [] : [second.differs_in];
  if (!sameWriting(field, field.existingValue, second.written)) found.push("existing_value");
  if (CHOICE_TYPES.has(field.type) && !sameOptions(field.options.map((o) => o.label), second.options)) found.push("options");
  if (field.filledBy !== second.filled_by) found.push("filled_by");
  // Whether a signature or somebody else's part is required changes nothing for the person.
  if (field.required !== second.required && handsOff(field) === null) found.push("required");
  return found;
}

/** Letters and digits only. Accents count, because "Nuñez" and "Nunez" are two names. */
const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

function sameWriting(field: FormField, first: string | null, second: string | null): boolean {
  const [a, b] = [first ?? "", second ?? ""];
  if (field.type === "checkbox") return !plainOrTick(a) === !plainOrTick(b); // One says "X", the other "ticked".
  if (plain(a) === plain(b)) return !isNumber(field) || sameNumber(field, a, b);
  // "Yes" and "[x] Yes [ ] No" can mean the same tick.
  const [ticked, alsoTicked] = [ticks(field, a), ticks(field, b)];
  return ticked.length > 0 && ticked.join() === alsoTicked.join();
}

const plainOrTick = (text: string) => plain(text) || /[✓✔☑☒✗✘]/u.test(text);
const isNumber = (field: FormField) => field.type === "number" || field.type === "money";
/** 12.50 and 1250 have the same digits. */
function sameNumber(field: FormField, a: string, b: string): boolean {
  const [x, y] = [normalizeValue(field, a), normalizeValue(field, b)];
  return !x.ok || !y.ok || x.value === y.value;
}
const ticks = (field: FormField, text: string): number[] => {
  const said = ` ${normalizeForMatch(text)} `;
  return field.options.flatMap((o, i) => (said.includes(` ${normalizeForMatch(o.label)} `) ? [i] : []));
};

/** Each option needs its twin in the other list. */
function sameOptions(first: readonly string[], second: readonly string[]): boolean {
  const pool = [...second];
  return (
    first.length === second.length &&
    first.every((option) => {
      const at = findOption(pool, option);
      if (at !== -1) pool.splice(at, 1);
      return at !== -1;
    })
  );
}

/**
 * Where the same option is in a list, or -1. "E-mail" is "Email", and "Other" is "Other (please
 * say)". Nothing vaguer than that: "Mail" looks a lot like "Email", and it has a box of its own.
 */
export function findOption(labels: readonly string[], wanted: string): number {
  const words = normalizeForMatch(wanted);
  const others = labels.map(normalizeForMatch);
  const joined = (text: string) => text.replaceAll(" ", "");
  const same = others.findIndex((other) => joined(other) === joined(words));
  if (same !== -1) return same;
  return others.findIndex((other) => `${other} `.startsWith(`${words} `) || `${words} `.startsWith(`${other} `));
}
