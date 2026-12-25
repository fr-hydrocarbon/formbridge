import { describe, expect, it } from "vitest";
import { LANGUAGE_CODES, type LanguageCode } from "@/lib/i18n/languages";
import { inLanguageOrEnglish, isWrittenIn, languageProblems } from "@/lib/text/language";

/** Everything the app says, in one language: a good sample of short, simple sentences. */
const textsOf = async (code: LanguageCode): Promise<string[]> => {
  const flat = (value: unknown): string[] =>
    typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(flat) : [];
  return flat(Object.values((await import(`../lib/i18n/text/${code}.ts`)) as object)).filter((text) => text.length > 15);
};
/** Every possible group of neighbours. With only some of them, a new text elsewhere could decide whether a test passes. */
const groups = (texts: string[], size: number) => Array.from({ length: texts.length - size + 1 }, (_, i) => texts.slice(i, i + size));
/** Only these can be mixed up. The others have letters of their own, so a few groups are enough. */
const FAMILIES: LanguageCode[][] = [["en", "es", "fr", "pt", "ht", "vi", "tl"], ["ar", "ur"]];
const shareLetters = (a: LanguageCode, b: LanguageCode) => FAMILIES.some((family) => family.includes(a) && family.includes(b));

describe("the language of a text", () => {
  it.each(LANGUAGE_CODES)("knows %s from the 14 others", async (code) => {
    const texts = await textsOf(code);
    expect(texts.length).toBeGreaterThan(50); // Chinese needs the fewest letters.
    // A false alarm costs a request and time, so there must be none, in small groups either.
    expect(groups(texts, 2).filter((group) => !isWrittenIn(code, group))).toEqual([]);
    // An explanation comes in groups of up to 12.
    for (const other of LANGUAGE_CODES.filter((c) => c !== code)) {
      const some = groups(texts, 12).filter((_, i) => shareLetters(code, other) || i % 12 === 0);
      expect(some.filter((group) => isWrittenIn(other, group)), other).toEqual([]);
    }
  });

  it("notices the warnings that came back in Spanish for a French speaker", () => {
    const spanish = [
      "Se le da muy poco tiempo para actuar. Una oficina real no le presiona de esta manera.",
      "Se le pide la contraseña de su cuenta. Una oficina real nunca pide su contraseña.",
      "Usted promete no hablar del premio y renuncia a su derecho a recuperar su dinero.",
    ];
    expect(isWrittenIn("fr", spanish)).toBe(false);
    expect(isWrittenIn("es", spanish)).toBe(true);
    const told = spanish.map((translated) => ({ english: "A real office does not ask for this.", translated }));
    expect(languageProblems("fr", told)).toEqual([expect.stringContaining("French")]);
    expect(languageProblems("es", told)).toEqual([]);
  });

  it("does not take small words that two languages share for proof", () => {
    // From a real run: "y" and "son" are French here, and Spanish elsewhere.
    expect(isWrittenIn("fr", ["Laissez cet espace vide. L'employeur y inscrit son titre de fonction.", "Laissez cet espace vide. L'employeur y inscrit son numéro."])).toBe(true);
  });

  it("asks for no translation into English", () => {
    const told = [{ english: "You promise that everything here is true.", translated: "Usted confirma que toda la información es correcta." }];
    expect(languageProblems("en", told)).toEqual([]);
    expect(inLanguageOrEnglish("en", told)(told[0]!).translated).toBe(told[0]!.english);
  });

  it("does not mind names and words from the form, and does not judge a word or two", () => {
    const spanishForm = ["This asks for “¿Ha terminado la cobertura del solicitante?”.", "This asks for “Número de Seguro Social del Empleado”."];
    expect(isWrittenIn("en", spanishForm)).toBe(true);
    expect(isWrittenIn("hi", ["अपने Medicare कार्ड से Social Security नंबर यहाँ लिखें।"])).toBe(true);
    expect(isWrittenIn("zh", ["请填写您的 Medicare 号码，可以在红白蓝色的卡上找到。"])).toBe(true);
    expect(isWrittenIn("ar", ["اكتب رقم Social Security الخاص بك هنا كما هو في البطاقة."])).toBe(true);
    expect(isWrittenIn("fr", ["Su contrato"])).toBe(true);
  });
});
