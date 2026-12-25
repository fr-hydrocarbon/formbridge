import { LANGUAGE_CODES, LANGUAGES, type LanguageCode } from "@/lib/i18n/languages";

/**
 * Tells whether a text is in the language that was asked for, from its letters and its small words.
 * In a real run, the warnings for a French speaker came back in Spanish.
 */
const LETTERS: Record<LanguageCode, RegExp> = {
  zh: /\p{Script=Han}/u,
  ko: /\p{Script=Hangul}/u,
  hi: /\p{Script=Devanagari}/u,
  bn: /\p{Script=Bengali}/u,
  ru: /\p{Script=Cyrillic}/u,
  th: /\p{Script=Thai}/u,
  ar: /\p{Script=Arabic}/u,
  ur: /\p{Script=Arabic}/u,
  ...(Object.fromEntries(["es", "fr", "pt", "ht", "vi", "tl", "en"].map((code) => [code, /\p{Script=Latin}/u])) as Record<
    "es" | "fr" | "pt" | "ht" | "vi" | "tl" | "en",
    RegExp
  >),
};

/**
 * What tells apart the languages that share an alphabet: words that nearly every sentence has. A word
 * that two languages share, such as "de", "y" or "son", has to stand in both lists, or it speaks for one.
 */
const words = (list: string) => {
  const known = new Set(list.split(" "));
  return (text: string) => text.split(/[^\p{L}\p{M}]+/u).filter((word) => known.has(word)).length;
};
const letters = (kind: RegExp) => (text: string) => (text.match(kind)?.length ?? 0) / 3;
const SIGNS: Partial<Record<LanguageCode, (text: string) => number>> = {
  en: words("the a an you your of to and or this that these is are was not if it for with from who which they their has have will can do does write leave here what when where any before on in by"),
  es: words("el la los las de del al a un una y o e que en con por para si no se es está son su sus usted le lo este esta esto como más escriba deje aquí puede pida número firmar antes cuando le ha ser"),
  pt: words("o a à os as às de do da dos das ao pelo pela no na nos nas um uma e ou que em com por para se não é está são seu sua seus suas você este esta isto isso há já até como mais escreva deixe aqui pode peça número assinar antes quando foi ser"),
  fr: words("le la les l à de d du des au aux un une et ou que qu en dans avec par pour si ne n pas se s est sont son sa ses il elle y votre vos vous ce cet cette ces plus écrivez inscrivez laissez ici pouvez demandez numéro signer avant quand être"),
  ht: words("la a an lan nan ou yo li ki sa pa se gen yon ak pou oswa si w l te ap ekri mete kite isit kapab mande nimewo siyen anvan lè fòm non mwen nou de pa tout"),
  vi: words("quý vị của và là không có thể để này đó hãy viết ghi điền số tên nếu hoặc với cho được khi trước ký ở đây người những các một trong về nơi phần"),
  tl: words("ang ng mga sa ay na kung ito iyon inyong inyo ninyo kayo para at o hindi may isulat ilagay iwan dito puwede maaari tanungin bago pumirma numero pangalan niya nila ni si ba"),
  ar: letters(/[ةكيىأإ]/gu),
  ur: letters(/[ٹڈڑںےہھکیگچپ]/gu),
};

/** Below this many letters, nobody can tell. */
const TOO_SHORT = 25;
/** A Chinese or Korean character says about as much as two letters. Marks above and below letters count too. */
const lengthOf = (signs: readonly string[]) => signs.reduce((sum, sign) => sum + (/[\p{Script=Han}\p{Script=Hangul}]/u.test(sign) ? 2 : 1), 0);

/** What stands in quotation marks comes from the form, in whatever language that is. */
const QUOTED = /“[^”]*”|«[^»]*»|„[^“]*“|「[^」]*」|"[^"\n]*"/gu;

export function isWrittenIn(language: LanguageCode, texts: readonly string[]): boolean {
  const text = texts.join("\n").replace(QUOTED, " ").normalize("NFC").toLowerCase();
  const signs = text.match(/[\p{L}\p{M}]/gu) ?? [];
  if (lengthOf(signs) < TOO_SHORT) return true;
  // Names and words from the form may stand in between, in another alphabet.
  if (lengthOf(signs.filter((sign) => LETTERS[language].test(sign))) < lengthOf(signs) * 0.4) return false;
  const own = SIGNS[language]?.(text) ?? 0;
  const others = LANGUAGE_CODES.filter((code) => code !== language && String(LETTERS[code]) === String(LETTERS[language]));
  return others.every((code) => (SIGNS[code]?.(text) ?? 0) <= own * 1.4 + 2);
}

type Told = { english: string; translated: string };

/** What to say to the model if it wrote in a language that nobody asked for. For English, there is nothing to translate. */
export function languageProblems(language: LanguageCode, told: readonly Told[]): string[] {
  const parts = language === "en" ? (["english"] as const) : (["english", "translated"] as const);
  const wrong = parts.filter((part) => !isWrittenIn(part === "english" ? "en" : language, told.map((t) => t[part])));
  return wrong.map((part) => `Every "${part}" text has to be in ${part === "english" ? "English" : LANGUAGES[language].prompt}. These are in another language.`);
}

/** If the second try is in the wrong language too, English helps more people than a third language. */
export function inLanguageOrEnglish<T extends Told>(language: LanguageCode, told: readonly T[]): (entry: T) => T {
  const isRight = language !== "en" && isWrittenIn(language, told.map((t) => t.translated));
  return (entry) => (isRight ? entry : { ...entry, translated: entry.english });
}
