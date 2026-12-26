import type { FormField } from "./schema";
import { asciiDigits, normalizeForMatch } from "./evidence";

/** Turns an answer into one canonical form, or says in plain words what is wrong with it. */
export type ValueResult = { ok: true; value: string } | { ok: false; problem: string };

const ok = (value: string): ValueResult => ({ ok: true, value });
const bad = (problem: string): ValueResult => ({ ok: false, problem });

/** Separates several ticked options in one answer. */
export const MANY = " | ";

export function normalizeValue(field: FormField, raw: string): ValueResult {
  const text = raw.normalize("NFC").trim();
  if (!text) return bad("The value is empty. Use action skip or not_applicable if there is no answer.");

  switch (field.type) {
    case "text":
    case "id_number":
    case "phone": {
      const line = text.replace(/\s+/g, " ");
      if (field.type === "phone") return normalizePhone(line);
      if (field.type === "id_number") return normalizeId(line);
      return line.length > 300 ? bad("Too long for this field. Keep it under 300 characters.") : ok(line);
    }
    case "long_text":
    case "address": {
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.replace(/[ \t]+/g, " ").trim())
        .filter(Boolean)
        .join("\n");
      return lines.length > 2000 ? bad("Too long. Keep it under 2000 characters.") : ok(lines);
    }
    case "email": {
      const email = text.replace(/\s+/g, "");
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
        ? ok(email)
        : bad("This is not a complete email address. It needs a name, an @ sign and a domain such as gmail.com.");
    }
    case "number":
    case "money":
      return normalizeNumber(text, field.type === "money");
    case "date":
      return normalizeDate(text);
    case "checkbox":
      return normalizeYesNo(text);
    case "choice_one":
      return matchOption(field, text);
    case "choice_many":
      return matchOptions(field, text);
    case "signature":
      return bad("A signature can only be written by the person, by hand.");
  }
}

function normalizePhone(text: string): ValueResult {
  const cleaned = asciiDigits(text).replace(/[^\d+()\-. x]/gi, "").trim();
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length < 5 || digits.length > 17) {
    return bad(`A phone number should have 5 to 15 digits. This has ${digits.length}.`);
  }
  return ok(cleaned);
}

function normalizeId(text: string): ValueResult {
  const cleaned = asciiDigits(text);
  const characters = cleaned.replace(/[^\p{L}\p{N}]/gu, "");
  if (characters.length < 2 || characters.length > 40) {
    return bad("An ID number should have between 2 and 40 letters and digits.");
  }
  // "The same as above" is an answer, but not a number. It belongs in a question back to the person.
  if (!/\d/.test(cleaned)) return bad("This needs the number itself, copied digit by digit. This value has no digits.");
  return ok(cleaned);
}

/** One number as people write it: 1200, 1,200.50, 1.200,50, 1 200, 1'200 and, in India, 1,20,000. Not the point in "Rs.500" or "S/.500". */
const NUMBER = /(?:(?<![\p{L}\p{N}/])[.,])?\d+(?:[.,'’]\d+)*(?:[ \u00a0\u202f]\d{3}(?!\d))*(?:[.,]\d{1,2}(?!\d))?/gu;
const IN_GROUPS = /^\d{1,3}(?:\D\d{2,3})*\D\d{3}$/;

/** The number in a text, in plain digits, or null if there is none or more than one. Zeros at the front count: 02139 is a ZIP code. */
export function amountIn(text: string): string | null {
  const plain = asciiDigits(text).replaceAll("٫", ".").replaceAll("٬", ","); // The two signs on an Arabic keyboard.
  const [first, ...others] = plain.matchAll(NUMBER);
  if (!first || others.length > 0) return null;
  const [number] = first;

  // 1,200.50 and 1.200,50 mean the same thing. The last separator is the decimal point
  // only when one or two digits follow it, or when nothing stands before it, as in 0.125.
  const separator = Math.max(number.lastIndexOf("."), number.lastIndexOf(","));
  const decimals = number.slice(separator + 1);
  const hasDecimals = separator >= 0 && (/^\d{1,2}$/.test(decimals) || /^0?$/.test(number.slice(0, separator)));
  const whole = hasDecimals ? number.slice(0, separator) : number;
  if (/\D/.test(whole) && !IN_GROUPS.test(whole)) return null; // 1.5.2020
  const isNegative = /[-−][^\p{L}\p{N}]*$/u.test(plain.slice(0, first.index));
  return `${isNegative ? "-" : ""}${whole.replace(/\D/g, "") || "0"}${hasDecimals ? `.${decimals}` : ""}`;
}

/**
 * One clear number becomes plain digits. Anything else goes on the paper as it was said, the way somebody with a pen
 * would write it: 10-15, 1/2, or a code such as XK 4471 or 3B, because a reader can take a code for a number.
 */
function normalizeNumber(text: string, isMoney: boolean): ValueResult {
  const line = asciiDigits(text).replace(/\s+/g, " ");
  // A word may change the number: "5 mil" is 5000, and 3万 is 30000.
  if (!/\d/.test(line) || /\p{L}{3}|(?!\p{Script=Latin})\p{L}/u.test(line)) {
    return bad("Write only the number, in digits and without any words, such as 3, 1200.50, 10-15 or 02139.");
  }
  const amount = amountIn(line);
  const isPlain = isMoney ? !/\p{L}\d|\d\p{L}/u.test(line) : !/\p{L}/u.test(line); // "Rs. 500" is money, "5k" is not 5.
  if (amount !== null && isPlain) return ok(amount);
  return line.length > 60 ? bad("Too long for this field. Write only the number.") : ok(line);
}

/** Stored as YYYY-MM-DD, or YYYY-MM / YYYY when the form only asks for that much. */
function normalizeDate(text: string): ValueResult {
  const match = asciiDigits(text).match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/);
  if (!match) return bad("Write the date as YYYY-MM-DD, for example 1988-05-03.");
  const [, y, m, d] = match;
  const year = Number(y);
  if (year < 1900 || year > 2100) return bad(`The year ${y} does not look right. Ask the person to check it.`);
  if (m !== undefined) {
    const month = Number(m);
    if (month < 1 || month > 12) return bad(`There is no month ${m}. Ask the person to check the date.`);
    if (d !== undefined) {
      const day = Number(d);
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      if (day < 1 || day > lastDay) return bad(`${y}-${m} has no day ${d}. Ask the person to check the date.`);
    }
  }
  return ok(match[0]);
}

function normalizeYesNo(text: string): ValueResult {
  const word = normalizeForMatch(text);
  if (["yes", "true", "checked", "x"].includes(word)) return ok("yes");
  if (["no", "false", "unchecked"].includes(word)) return ok("no");
  return bad('For a tick box the value must be "yes" or "no".');
}

function matchOption(field: FormField, text: string): ValueResult {
  const wanted = normalizeForMatch(text);
  const exact = field.options.find((o) => o.label === text);
  if (exact) return ok(exact.label);
  const same = field.options.filter((o) => normalizeForMatch(o.label) === wanted);
  if (same.length === 1) return ok(same[0]!.label);
  const options = field.options.map((o) => `"${o.label}"`).join(", ");
  return bad(`"${text}" is not one of the printed options. Copy one exactly: ${options}.`);
}

function matchOptions(field: FormField, text: string): ValueResult {
  // An option label may itself contain a bar, so try the whole text first.
  const whole = matchOption(field, text);
  if (whole.ok) return whole;
  const chosen: string[] = [];
  for (const part of text.split("|")) {
    if (!part.trim()) continue;
    const result = matchOption(field, part.trim());
    if (!result.ok) return result;
    if (!chosen.includes(result.value)) chosen.push(result.value);
  }
  const inPrintedOrder = field.options.map((o) => o.label).filter((label) => chosen.includes(label));
  return chosen.length ? ok(inPrintedOrder.join(MANY)) : bad("Choose at least one printed option.");
}

/** The options an answer ticks. */
export function chosenOptions(field: FormField, value: string): string[] {
  if (field.type === "choice_one") return [value];
  if (field.type !== "choice_many") return [];
  const labels = field.options.map((o) => o.label);
  return labels.includes(value) ? [value] : value.split(MANY).filter((v) => labels.includes(v));
}

/**
 * The text that goes on the paper. Dates follow the pattern printed on the form. With no
 * printed pattern the month is written as a word, so nobody can swap day and month.
 */
export function textForPaper(field: FormField, value: string, formLanguage: string): string {
  if (field.type !== "date") return value;
  const match = value.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/);
  if (!match) return value;
  const [, year, month, day] = match as [string, string, string | undefined, string | undefined];

  if (!month) return year;

  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day ?? "1")));
  if (field.dateFormat) {
    const monthName = formatDate(date, formLanguage, { month: "short" });
    const written = applyDatePattern(field.dateFormat, year, month, day, monthName);
    if (written) return written;
  }
  return formatDate(date, formLanguage, { year: "numeric", month: "short", ...(day ? { day: "numeric" } : {}) });
}

/**
 * One character for each printed box, as on "SSN |_|_|_|_|_|_|_|_|_|", or null if the text has to be written
 * across them. The strokes of a date or an ID are printed already. An amount needs its own: 7.5 is not 75.
 */
export function charactersForBoxes({ type, cells }: FormField, text: string): string[] | null {
  const isAmount = type === "number" || type === "money";
  if (!cells || (isAmount && /[.\-/]/.test(text))) return null;
  const characters = [...text.replace(/[\s\-/.()]/g, "")];
  return characters.length <= cells ? characters : null;
}

/** Gregorian calendar and 0-9 digits whatever the language, because that is what offices file by. */
function formatDate(date: Date, language: string, parts: Intl.DateTimeFormatOptions): string {
  const options: Intl.DateTimeFormatOptions = {
    ...parts,
    timeZone: "UTC",
    calendar: "gregory",
    numberingSystem: "latn",
  };
  try {
    return new Intl.DateTimeFormat(language, options).format(date);
  } catch {
    return new Intl.DateTimeFormat("en", options).format(date);
  }
}

/**
 * Fills patterns such as MM/DD/YYYY, DD-MM-AAAA (Spanish) or JJ/MM/AAAA (French).
 * Four letters are always a year, so German JJJJ and French JJ do not collide.
 * Returns null for a pattern it does not fully understand, rather than guessing.
 */
function applyDatePattern(
  pattern: string,
  year: string,
  month: string,
  day: string | undefined,
  monthName: string,
): string | null {
  let out = "";
  let hasYear = false;
  for (const [token] of pattern.toUpperCase().matchAll(/MONTH|MON|([A-Z])\1*|[^A-Z]+/g)) {
    if (/^[^A-Z]/.test(token)) out += token;
    else if (/^(YYYY|AAAA|JJJJ)$/.test(token)) {
      out += year;
      hasYear = true;
    } else if (/^(YY|AA)$/.test(token)) {
      out += year.slice(2);
      hasYear = true;
    } else if (/^M{1,2}$/.test(token)) out += month;
    else if (/^(M{3,}|MON|MONTH)$/.test(token)) out += monthName;
    else if (/^(D{1,2}|J{1,2}|T{1,2})$/.test(token) && day) out += day;
    else return null;
  }
  return hasYear ? out.replace(/\s+/g, " ").trim() : null;
}
