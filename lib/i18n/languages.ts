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

/** For people who look for their own: names in Latin letters from A to Z, then the other scripts, similar ones side by side. */
const TO_LOOK_THROUGH: readonly LanguageCode[] = ["en", "es", "fr", "ht", "pt", "tl", "vi", "ru", "zh", "ko", "ar", "ur", "hi", "bn", "th"];

/** The order on the first screen: the language of the page, then those the browser names, then all the others. */
export const inOrder = (page: LanguageCode, named: readonly LanguageCode[]): LanguageCode[] => [...new Set([page, ...named, ...TO_LOOK_THROUGH])];

export const isLanguage = (code: string): code is LanguageCode => Object.hasOwn(LANGUAGES, code);

/** The languages a browser asks for, as far as the app speaks them. Phones say "fil" for Tagalog. */
export const languagesOfBrowser = (tags: readonly string[]): LanguageCode[] => [
  ...new Set(tags.map((tag) => tag.toLowerCase().split("-")[0]!.replace(/^fil$/, "tl")).filter(isLanguage)),
];

export const directionOf = (code: string): "ltr" | "rtl" =>
  /^(ar|ur|fa|he|ps|sd|yi)\b/i.test(code) ? "rtl" : "ltr";
