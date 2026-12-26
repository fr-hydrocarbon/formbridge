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

const A_DATE = /^(\d{1,2}[.-]\d{1,2}[.-](\d{2}|\d{4})|\d{4}[.-]\d{1,2}[.-]\d{1,2})$/;

/** Nothing but a number, such as 900-55-0123 or XK 4471 9920. Not a date or a time, because people say those in many ways. */
export const isBareNumber = (value: string): boolean =>
  digitsOf(value).length >= 5 && !/[/:]/.test(value) && value.replace(/[\d\s\-.]/g, "").length <= 3 && !A_DATE.test(value.trim());

/** 03/04/1988 and 3-4-88, then 03041988 and 030488, then 3/4 without a year. Not the end of 1988/03/04. */
const NUMERIC_DATES = [
  /(?<!\d)(\d{1,2})\s*[/.\-\s]\s*(\d{1,2})\s*[/.\-\s]\s*(?:\d{4}|\d{2})(?!\d)/g,
  /(?<!\d)(\d{2})(\d{2})(?:\d{4}|\d{2})(?!\d)/g,
  /(?<![\d/]\s*)(\d{1,2})\s*\/\s*(\d{1,2})(?!\s*[\d/])/g,
];

/**
 * 03/04/1988 is 3 April to most of the world and March 4 in the United States.
 * Returns the numeric dates that could be read both ways.
 */
export function ambiguousDates(text: string): string[] {
  const plain = asciiDigits(text);
  return NUMERIC_DATES.flatMap((pattern) => [...plain.matchAll(pattern)])
    .filter(([, a, b]) => [a, b].every((n) => Number(n) >= 1 && Number(n) <= 12) && Number(a) !== Number(b))
    .map(([date]) => date);
}

/** The first day of a month, for which many languages have a word of its own. In Syria, "the first Kanun" is a month. */
const THE_FIRST =
  /(?<!\p{L})(first|primer[oa]?|premier|primeiro|premye|unang araw|m[ùồ]ng một|ngày một|перв\p{L}*|(?<!(كانون|تشرين) )ال[أا]ول|اول|पहली|পহেলা|یکم)(?!\p{L})|月一[日号號]/iu;

function saysJanuary(quote: string, language: string): boolean {
  // "ม.ค.", "जन॰" and "জানু" count only as they stand. Without its small signs, the last one could be "I don't know".
  const short = new Intl.DateTimeFormat(language, { month: "short", timeZone: "UTC" }).format(0);
  if (!/\p{Script=Latin}/u.test(short) && quote.includes(short)) return true;
  const text = normalizeForMatch(quote);
  return [language, "en", "ar-SY"].some((code) => {
    const name = normalizeForMatch(new Intl.DateTimeFormat(code, { month: "long", timeZone: "UTC" }).format(0));
    // "ene.", "janv.", "en janvier" and "в январе". Thai and Chinese leave no spaces.
    return /[\p{Script=Latin}\p{Script=Cyrillic}]/u.test(name) ? text.split(" ").some((word) => word.startsWith(name.slice(0, 3))) : text.includes(name.length > 6 ? name : name.slice(0, 5));
  });
}

/**
 * A date as far as the person has said it, or null if its day or its year is not theirs.
 *
 * Whoever only hears "May 1988" likes to write down the first of May, and for "1988" the first of January. Nobody has
 * said that, so it is cut off. Any part can be a word, as in "the third of May" or a simple "yes", and a year of another
 * calendar, such as 2531 in Thailand, has to be converted. Those are taken as they come.
 */
export function dateAsSaid(date: string, quote: string, language: string): string | null {
  const groups = asciiDigits(quote).match(/\d+/g) ?? [];
  if (groups.length === 0 || groups.some((group) => group.length > 4)) return date;
  const [year, month, day] = date.split("-") as [string, string?, string?];
  const years = groups.filter((group) => /^(19|20)\d\d$/.test(group));
  if (years.length > 0 && !years.includes(year)) return null;
  if (!day) return date;

  // Three languages count their months: 5月, 5월, tháng 5. That number says nothing about the day.
  const counted = /(\d{1,2})\s*[月월]|th(?:[aá]ng|g)\.?\s*(\d{1,2})/iu.exec(asciiDigits(quote));
  const said = counted && Number(counted[1] ?? counted[2]);
  if (said && said !== Number(month)) return null;
  const small = groups.filter((group) => group.length < 3);
  if (said) small.splice(small.findIndex((group) => Number(group) === said), 1);
  // In "May 88", the 88 is the year.
  const others = years.length > 0 ? small : small.filter((_, i) => i !== small.lastIndexOf(year.slice(2)));
  // "1/1988" has a month and no day. A "1" by itself answers the question for the day.
  const isOnlyMonth = groups.length > 1 && (said ? others.length === 0 : others.length === 1 && Number(others[0]) === Number(month) && !/\p{L}/u.test(quote));
  if (small.some((group) => Number(group) === Number(day)) && (said || !(isOnlyMonth && day === month))) return date;
  if (isOnlyMonth && !THE_FIRST.test(quote)) return `${year}-${month}`;
  if (others.length > 0) return null;
  if (day !== "01" || THE_FIRST.test(quote)) return date;
  return month === "01" && !said && !saysJanuary(quote, language) ? year : `${year}-${month}`;
}

/** Small words inside a name, such as María de la Cruz. */
const INSIDE_A_NAME = /^(de|del|la|las|los|da|das|do|dos|di|du|van|von|der|den|bin|ibn|al|el|y|e)$/i;

/**
 * What was left out of a name: who says "María López Rivera" is called López Rivera, not López. It is the word right
 * after the part that was written down, if nothing else on the form has taken it.
 */
export function restOfName(value: string, said: string, onForm: readonly string[]): string | null {
  const words = [...said.matchAll(/[\p{L}\p{M}]+/gu)];
  const wanted = normalizeForMatch(value).split(" ");
  const first = words.findIndex((_, i) => wanted.every((word, n) => normalizeForMatch(words[i + n]?.[0] ?? "") === word));
  const last = words[first + wanted.length - 1];
  if (first < 0 || !last) return null;

  const more: string[] = [];
  let rest = said.slice(last.index + last[0].length);
  for (let next; (next = /^[\s'’-]+([\p{L}\p{M}]+)/u.exec(rest)); rest = rest.slice(next[0].length)) more.push(next[1]!);
  const at = more.findIndex((word) => !INSIDE_A_NAME.test(word));
  if (at < 0) return null;

  // "López y nací en Salem" goes on without a capital letter. Who types no capitals at all has to stop after the name.
  const isCapital = (word: string) => /^\p{Lu}/u.test(word);
  const goesOn = isCapital(last[0]) ? isCapital(more[at]!) : at === more.length - 1 && /^[\s.!]*$/.test(rest);
  const taken = new Set(onForm.flatMap((text) => normalizeForMatch(text).split(" ")));
  const word = normalizeForMatch(more[at]!);
  // A middle name can be on the form as a single letter.
  return goesOn && !taken.has(word) && !taken.has(word[0]!) ? more.slice(0, at + 1).join(" ") : null;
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

/**
 * Small words that give a language away. Words that also mean something in another language, or are
 * part of many names, are left out on purpose: María de la Cruz stays who she is, and "soy" is an allergy.
 */
const TELLTALE: Record<string, string> = {
  en: "once twice every day days night morning week weeks month months year years since when because have take never always",
  es: "una vez veces día días cada noche mañana semana semanas meses año años para desde hace cuando porque tengo tiene tomo nunca siempre",
  fr: "une fois jour jours chaque soir matin nuit semaine semaines mois ans avec depuis quand parce prends suis jamais toujours",
  pt: "uma vez vezes dia dias cada noite manhã semana semanas mês meses ano anos para desde quando porque tenho tomo nunca sempre",
  ht: "yon fwa jou chak maten aswè semèn mwa pou depi paske mwen genyen",
  vi: "một lần mỗi ngày buổi sáng tối tuần tháng với không từ khi vì tôi uống",
  tl: "isang beses bawat araw umaga gabi linggo buwan taon mula kapag dahil ako mga",
};

/**
 * Words of the person's language that are still in an answer. One can be chance, two are a sentence.
 * With a capital letter it can be a name, such as the bar "Una Noche".
 */
export function telltaleWords(value: string, language: string): string[] {
  const known = new Set((TELLTALE[language.toLowerCase().split("-")[0]!] ?? "").split(" "));
  return [...new Set(value.normalize("NFC").split(/[^\p{L}\p{M}]+/u))].filter((word) => word && known.has(word));
}

/** "losartán de 50 mg": in front of a number, the small word is no part of a name. */
const BEFORE_A_NUMBER: Record<string, RegExp> = {
  es: /(?<!\p{L})de \d+/iu,
  fr: /(?<!\p{L})de \d+/iu,
  pt: /(?<!\p{L})de \d+/iu,
  tl: /(?<!\p{L})ng \d+/iu,
};

/** What has to be translated before the answer may go on the form, or nothing if it can stay as it is. */
export function untranslated(value: string, language: string): string[] {
  const words = telltaleWords(value, language);
  const amount = BEFORE_A_NUMBER[language.toLowerCase().split("-")[0]!]?.exec(value)?.[0];
  if (amount) return [...words, amount];
  return words.length > 1 ? words : [];
}

/** True when a name written in one alphabet was put on the form in Latin letters. */
export function wasRespelled(value: string, quote: string): boolean {
  return /\p{Script=Latin}/u.test(value) && !OTHER_THAN_LATIN.test(value) && OTHER_THAN_LATIN.test(quote);
}
