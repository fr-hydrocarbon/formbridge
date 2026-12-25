/**
 * Languages a person can choose. The interview and the explanations work in all of them.
 * `prompt` is the only language text that ever reaches a model, so a request cannot
 * smuggle instructions in as a "language name". It names the form of address where a model did not
 * find it by itself: Portuguese came as in Portugal, and Vietnamese like between friends.
 */
export const LANGUAGES = {
  es: { native: "Español", english: "Spanish", prompt: "Spanish (español)", dir: "ltr" },
  ar: { native: "العربية", english: "Arabic", prompt: "Arabic (العربية)", dir: "rtl" },
  zh: { native: "简体中文", english: "Chinese", prompt: "Chinese, simplified (简体中文)", dir: "ltr" },
  vi: { native: "Tiếng Việt", english: "Vietnamese", prompt: "Vietnamese (tiếng Việt), addressing the person as quý vị", dir: "ltr" },
  hi: { native: "हिन्दी", english: "Hindi", prompt: "Hindi (हिन्दी)", dir: "ltr" },
  bn: { native: "বাংলা", english: "Bengali", prompt: "Bengali (বাংলা)", dir: "ltr" },
  ur: { native: "اردو", english: "Urdu", prompt: "Urdu (اردو), addressing the person as آپ", dir: "rtl" },
  fr: { native: "Français", english: "French", prompt: "French (français)", dir: "ltr" },
  pt: { native: "Português", english: "Portuguese", prompt: "Brazilian Portuguese (português do Brasil), addressing the person as você", dir: "ltr" },
  ht: { native: "Kreyòl ayisyen", english: "Haitian Creole", prompt: "Haitian Creole (kreyòl ayisyen)", dir: "ltr" },
  tl: { native: "Tagalog", english: "Tagalog", prompt: "Tagalog, addressing the person politely as kayo", dir: "ltr" },
  ko: { native: "한국어", english: "Korean", prompt: "Korean (한국어), in polite speech (존댓말)", dir: "ltr" },
  ru: { native: "Русский", english: "Russian", prompt: "Russian (русский), addressing the person as вы", dir: "ltr" },
  th: { native: "ไทย", english: "Thai", prompt: "Thai (ภาษาไทย), polite, addressing the person as คุณ", dir: "ltr" },
  en: { native: "English", english: "English", prompt: "English", dir: "ltr" },
} as const;

export type LanguageCode = keyof typeof LANGUAGES;
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as [LanguageCode, ...LanguageCode[]];

export const isLanguage = (code: string): code is LanguageCode => Object.hasOwn(LANGUAGES, code);

/** The first language a browser asks for that the app speaks. Phones say "fil" for Tagalog. */
export const languageOfBrowser = (tags: readonly string[]): LanguageCode =>
  tags.map((tag) => tag.toLowerCase().split("-")[0]!.replace(/^fil$/, "tl")).find(isLanguage) ?? "en";

export const directionOf = (code: string): "ltr" | "rtl" =>
  /^(ar|ur|fa|he|ps|sd|yi)\b/i.test(code) ? "rtl" : "ltr";
