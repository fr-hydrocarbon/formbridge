/**
 * The evidence rule: an answer may only enter the form if it can be traced to words the
 * person actually typed or tapped. The interview agent has to quote them, and this file
 * decides whether the quote is real. The model cannot argue with it.
 */

/** Code point of the digit zero in each script people are likely to type in. */
const DIGIT_ZEROS = [
  0x0660, // Arabic-Indic
  0x06f0, // Persian and Urdu
  0x07c0, // N'Ko
  0x0966, // Devanagari
  0x09e6, // Bengali
  0x0a66, // Gurmukhi
  0x0ae6, // Gujarati
  0x0b66, // Odia
  0x0be6, // Tamil
  0x0c66, // Telugu
  0x0ce6, // Kannada
  0x0d66, // Malayalam
  0x0de6, // Sinhala
  0x0e50, // Thai
  0x0ed0, // Lao
  0x0f20, // Tibetan
  0x1040, // Myanmar
  0x17e0, // Khmer
  0xff10, // Fullwidth
];

/** ০৩/০৫/১৯৮৮ -> 03/05/1988 */
export function asciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (char) => {
    const code = char.codePointAt(0)!;
    if (code < 0x80) return char;
    const zero = DIGIT_ZEROS.find((z) => code >= z && code <= z + 9);
    return zero === undefined ? char : String(code - zero);
  });
}

/** Only the digits, in 0-9. */
export function digitsOf(text: string): string {
  return asciiDigits(text).replace(/\D+/g, "");
}

/** Lower case, no accents, no punctuation, one space between words. */
export function normalizeForMatch(text: string): string {
  return asciiDigits(text.normalize("NFKD"))
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** These scripts do not put spaces between words, so whole-word matching cannot work. */
const NO_WORD_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/**
 * Finds which of the person's messages contains the quote, newest first.
 * Returns -1 if none does. Matches whole words, so "1" does not match "1988".
 */
export function findQuote(quote: string, personMessages: readonly string[]): number {
  const wanted = normalizeForMatch(quote);
  if (!wanted) return -1;
  const spaceless = NO_WORD_SPACES.test(wanted);
  for (let i = personMessages.length - 1; i >= 0; i--) {
    const said = normalizeForMatch(personMessages[i] ?? "");
    if (` ${said} `.includes(` ${wanted} `)) return i;
    if (spaceless && said.includes(wanted)) return i;
  }
  return -1;
}

/**
 * For numbers that must be copied exactly (IDs, phone numbers, amounts), the digits have to be
 * one or more whole groups of digits from the quote. Catches a model that completes a number,
 * mistypes it or leaves its last digit out.
 */
export function digitsComeFrom(value: string, quote: string): boolean {
  const wanted = digitsOf(value);
  if (!wanted) return true;
  const groups = asciiDigits(quote).match(/\d+/g) ?? [];
  return groups.some((_, first) => {
    let joined = "";
    for (const group of groups.slice(first)) {
      joined += group;
      if (joined.length >= wanted.length) break;
    }
    return joined === wanted;
  });
}

/**
 * 03/04/1988 is 3 April to most of the world and March 4 in the United States.
 * True when a numeric date could be read both ways.
 */
export function isAmbiguousDate(text: string): boolean {
  const match = asciiDigits(text).match(/(?<!\d)(\d{1,2})\s*[/.\-\s]\s*(\d{1,2})\s*[/.\-\s]\s*(\d{4}|\d{2})(?!\d)/);
  if (!match) return false;
  const first = Number(match[1]);
  const second = Number(match[2]);
  return first >= 1 && second >= 1 && first <= 12 && second <= 12 && first !== second;
}

const OTHER_THAN_LATIN = /[^\P{L}\p{Script=Latin}]/u;
/** Languages whose forms are filled in with Latin letters. */
const LATIN_FORM = /^(en|es|fr|pt|ht|de|it|vi|tl|fil|pl|ro|nl|tr|sw|so)\b/i;

/** "Full name in native alphabet" on a visa form really wants the other letters. */
const WANTS_ORIGINAL =
  /(native|original|own|home|foreign|non[- ]?(latin|roman|english)) (alphabet|script|language|letters|writing|characters)|(arabic|chinese|japanese|korean|cyrillic|hebrew|greek) (characters|script|letters)|\bin (arabic|chinese|japanese|korean|cyrillic|russian|hindi|bengali|urdu|thai|hebrew|greek)\b|alfabeto|(caract[eè]res|caracteres|alphabet|idioma|langue) (d['’]origine|originales|originais|nativos?|original|maternelle)/iu;

/** True when an answer for, say, an English form is still in Arabic or Chinese letters. */
export const needsLatinLetters = (value: string, label: string, formLanguage: string): boolean =>
  LATIN_FORM.test(formLanguage) && OTHER_THAN_LATIN.test(value) && !WANTS_ORIGINAL.test(label);

/** True when a name written in one alphabet was put on the form in Latin letters. */
export function wasRespelled(value: string, quote: string): boolean {
  return /\p{Script=Latin}/u.test(value) && !OTHER_THAN_LATIN.test(value) && OTHER_THAN_LATIN.test(quote);
}
