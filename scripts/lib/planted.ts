import { seededRandom } from "@/lib/form/decoys";
import type { FormField } from "@/lib/form/schema";
import type { PageCheck } from "@/lib/form/merge";
import { similarity } from "./scoring";

/**
 * Mistakes put into a correct list on purpose, to measure the second reader. The first reader
 * makes so few that they alone would say little about how well anybody checks it. Each kind is
 * a mistake that would hurt the person who relies on the list.
 */
export const PLANTED_KINDS = ["misread", "not_blank", "wrong_label", "options", "required", "filled_by", "left_out"] as const;
export type PlantedKind = (typeof PLANTED_KINDS)[number];
export type Planted = { kind: PlantedKind; id: string; label: string; change: string };

/** Digits that look alike in handwriting. */
const LOOKALIKE: Record<string, string> = { "0": "6", "1": "7", "2": "7", "3": "8", "4": "9", "5": "6", "6": "0", "7": "1", "8": "3", "9": "4" };

/** One word changed, and a short question asks for something else. In a long one a single word says little. */
const OTHER_WORD: readonly (readonly [string, string])[] = [
  ["first", "last"], ["last", "first"], ["home", "work"], ["cell", "work"], ["old", "previous employer"], ["city", "country"],
  ["employee", "employer"], ["employer", "employee"], ["birth", "marriage"], ["phone", "fax"], ["email", "website"],
  ["street", "email"], ["state", "country"], ["name", "phone number"], ["amount", "date"], ["date", "place"],
  ["empleado", "empleador"], ["empleador", "empleado"], ["ciudad", "país"], ["fecha", "lugar"], ["nombre", "teléfono"],
  ["الأب", "الأم"], ["الميلاد", "التخرج"], ["الاسم", "الهاتف"], ["الهاتف", "الفاكس"], ["العنوان", "البريد"],
];

const LONGEST_SHORT_LABEL = 6;

type Change = { field: FormField | null; change: string };

/** Returns null when this kind of mistake cannot be made with this field. */
const MAKE: Record<PlantedKind, (field: FormField) => Change | null> = {
  misread: (f) => {
    const digits = [...(f.existingValue ?? "")].flatMap((c, i) => (LOOKALIKE[c] ? [i] : []));
    if (!f.existingValue || digits.length === 0) return null;
    const at = digits[Math.floor(digits.length / 2)]!;
    const existingValue = f.existingValue.slice(0, at) + LOOKALIKE[f.existingValue[at]!]! + f.existingValue.slice(at + 1);
    return { field: { ...f, existingValue }, change: `“${f.existingValue}” became “${existingValue}”` };
  },
  not_blank: (f) => {
    if (f.existingValue !== null || !["text", "address", "phone", "date"].includes(f.type)) return null;
    const existingValue = f.type === "phone" ? "555-0134" : f.type === "date" ? "04/12/2019" : "Miller";
    return { field: { ...f, existingValue }, change: `blank became “${existingValue}”` };
  },
  wrong_label: (f) => {
    const words = f.label.split(/(?<=\s)|(?=\s)/);
    if (f.label.split(/\s+/).length > LONGEST_SHORT_LABEL) return null;
    for (const [word, other] of OTHER_WORD) {
      const at = words.findIndex((w) => w.toLowerCase().replace(/[^\p{L}\p{M}]/gu, "") === word);
      if (at === -1) continue;
      const label = words.map((w, i) => (i === at ? other : w)).join("");
      return { field: { ...f, label }, change: `became “${label}”` };
    }
    return null;
  },
  options: (f) => {
    if (f.options.length < 3) return null;
    const lost = f.options.at(-1)!;
    return { field: { ...f, options: f.options.slice(0, -1) }, change: `lost the choice “${lost.label}”` };
  },
  required: (f) =>
    f.filledBy === "person" && f.type !== "signature" ? { field: { ...f, required: !f.required }, change: f.required ? "marked as not required" : "marked as required" } : null,
  filled_by: (f) => {
    const filledBy = f.filledBy === "person" ? "someone_else" : "person";
    return { field: { ...f, filledBy }, change: filledBy === "person" ? "given to the person" : "given to somebody else" };
  },
  left_out: () => ({ field: null, change: "left out of the list" }),
};

/** At most one mistake of each kind, always the same ones for the same seed. `usable`: fields that were read correctly. */
export function plantMistakes(seed: string, fields: readonly FormField[], usable: ReadonlySet<string>) {
  const random = seededRandom(`${seed}:planted`);
  const order = fields.map((f) => ({ f, at: random() })).sort((a, b) => a.at - b.at).map(({ f }) => f);
  const changed = new Map<string, FormField | null>();
  const planted: Planted[] = [];
  for (const kind of PLANTED_KINDS) {
    for (const f of order) {
      const made = usable.has(f.id) && !changed.has(f.id) ? MAKE[kind](f) : null;
      if (!made) continue;
      changed.set(f.id, made.field);
      planted.push({ kind, id: f.id, label: f.label, change: made.change });
      break;
    }
  }
  const list = fields.flatMap((f) => {
    const now = changed.get(f.id);
    return now === null ? [] : [now ?? f];
  });
  return { list, planted };
}

/** Did the second reader object, or for a field that was left out, offer it as missing? */
export function wasCaught(mistake: Planted, check: PageCheck): boolean {
  if (mistake.kind === "left_out") return check.missed.some((m) => similarity(m.label, mistake.label) >= 0.6);
  return ["disagree", "unreadable"].includes(check.checks[mistake.id]?.verdict ?? "");
}
