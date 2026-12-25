import { normalizeForMatch } from "./evidence";
import { RISK_KINDS, type FinePrint, type Flag, type FormDoc, type FormField, type PageScan, type Reminder, type RiskKind } from "./schema";
import { asksForTheKey, handsOff } from "./state";

/**
 * Rules about the risk scan that do not depend on a model. The scan adds reasons and finds
 * sentences between the questions. It cannot take anything off the list of what only the
 * person may do: that list comes from the form itself, in state.ts.
 */

const LONGEST = 1200;
const tidy = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, LONGEST);

/** Turns the answer about one page into what the app keeps. What cannot be used is left out. */
export function toFinePrint(scan: PageScan, fields: readonly FormField[], page: number): FinePrint {
  const own = fields.filter((f) => f.page === page);
  const seen = new Set<string>();
  const isNew = (key: string) => !seen.has(key) && Boolean(seen.add(key));
  const flags = scan.flags.flatMap((raw): Flag[] => {
    const [quote, english, translated] = [tidy(raw.quote), tidy(raw.english), tidy(raw.translated)];
    const field = own.find((f) => f.id === raw.field_id) ?? fieldWith(quote, own);
    if (!quote || !english || !translated || field?.filledBy === "someone_else") return [];
    if (!isNew(`${raw.kind}|${normalizeForMatch(quote)}`)) return [];
    return [{ page, kind: raw.kind, quote, english, translated, fieldId: field?.id ?? null }];
  });
  const reminders = (list: PageScan["to_bring"], name: string) =>
    list.flatMap((raw): Reminder[] => {
      const [quote, english, translated] = [tidy(raw.quote), tidy(raw.english), tidy(raw.translated)];
      return quote && english && translated && isNew(`${name}|${normalizeForMatch(english)}`) ? [{ page, quote, english, translated }] : [];
    });
  return { flags, toBring: reminders(scan.to_bring, "bring"), deadlines: reminders(scan.deadlines, "until") };
}

/** The words of a tick box belong to that box, also if the model forgot to say so. */
function fieldWith(quote: string, fields: readonly FormField[]): FormField | undefined {
  const words = normalizeForMatch(quote);
  if (words.length < 12) return undefined; // "Date" and "Signature" are on every page.
  const matches = fields.filter((f) => normalizeForMatch(f.label).includes(words));
  return matches.length === 1 ? matches[0] : undefined;
}

export const NOTHING: FinePrint = { flags: [], toBring: [], deadlines: [] };

/** All pages together, the most serious first. */
export function joinFinePrint(pages: readonly FinePrint[]): FinePrint {
  const rank = (flag: Flag) => RISK_KINDS.indexOf(flag.kind);
  return {
    flags: pages.flatMap((p) => p.flags).sort((a, b) => rank(a) - rank(b) || a.page - b.page),
    toBring: pages.flatMap((p) => p.toBring),
    deadlines: pages.flatMap((p) => p.deadlines),
  };
}

/**
 * A real office asks for none of these. Pressure alone is no proof, because honest forms have
 * deadlines too. The model names what it sees, and this rule decides about the warning.
 */
const NEVER_ASKED: readonly RiskKind[] = ["secret", "gift_card", "pay_first"];
export const looksLikeScam = ({ flags }: FinePrint) => flags.some((flag) => NEVER_ASKED.includes(flag.kind));

/**
 * Whether to warn the person. What the questions ask for is known as soon as the form is read. The small print
 * comes later, or not at all. "Ask the office" is good advice, except when the office is the scammer.
 */
export const isSuspicious = (form: FormDoc, finePrint: FinePrint) => looksLikeScam(finePrint) || form.fields.some(asksForTheKey);

/**
 * Now and then a reader reports something harmless as an order to an AI, such as a footer. That would
 * accuse an honest office. So the text has to name a machine, or tell it to ignore something. In
 * another alphabet we cannot check that, and take the reader's word.
 */
const TO_A_MACHINE =
  /(?<!\p{L})(?:ai|a\.i|ia|i\.a|ki|llms?|\p{L}*gpt|claude|gemini|copilot|\p{L}*bots?|rob[oôó]\p{L}*|as+ist[ea]nt\p{L}*|automat\p{L}*|autom[aá]ti\p{L}*|artifi[cz]i\p{L}*|algorit\p{L}*|machines?|m[aá]quinas?|software|logiciels?|language models?|modelos? de l\p{L}*|modèles? de langage|prompts?|ignor\p{L}*|disregard\p{L}*|overrid\p{L}*)(?!\p{L})/iu;

export const isAimedAtAi = (text: string): boolean => /(?!\p{Script=Latin})\p{L}/u.test(text) || TO_A_MACHINE.test(text.normalize("NFC"));

/** Flags that go with something only the person may do, and flags that need a place of their own. */
export function sortFlags(form: FormDoc, { flags }: FinePrint): { byField: Map<string, Flag[]>; loose: Flag[] } {
  const theirs = new Set(form.fields.filter((f) => handsOff(f) !== null).map((f) => f.id));
  const byField = new Map<string, Flag[]>();
  const loose: Flag[] = [];
  for (const flag of flags) {
    if (flag.fieldId && theirs.has(flag.fieldId)) byField.set(flag.fieldId, [...(byField.get(flag.fieldId) ?? []), flag]);
    else loose.push(flag);
  }
  return { byField, loose };
}