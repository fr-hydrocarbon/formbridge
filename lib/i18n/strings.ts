import type { ErrorCode } from "@/lib/errors";
import type { RiskKind } from "@/lib/form/schema";
import type { SheetWords } from "@/lib/pdf/sheet";
import { LANGUAGES, type LanguageCode } from "./languages";
import { errors as englishErrors, strings as english } from "./text/en";

export type StringKey = keyof typeof english;
export type ErrorText = { title: string; help: string };
/** Every text in one language. */
export type Table = { strings: Record<StringKey, string>; errors: Record<ErrorCode, ErrorText> };

/** A language is only downloaded when somebody chooses it. Fifteen of them would double the first screen. */
const FILES: Record<Exclude<LanguageCode, "en">, () => Promise<{ default: Table }>> = {
  es: () => import("./text/es"),
  ar: () => import("./text/ar"),
  zh: () => import("./text/zh"),
  vi: () => import("./text/vi"),
  hi: () => import("./text/hi"),
  bn: () => import("./text/bn"),
  ur: () => import("./text/ur"),
  fr: () => import("./text/fr"),
  pt: () => import("./text/pt"),
  ht: () => import("./text/ht"),
  tl: () => import("./text/tl"),
  ko: () => import("./text/ko"),
  ru: () => import("./text/ru"),
  th: () => import("./text/th"),
};
const loaded: Partial<Record<LanguageCode, Table>> = { en: { strings: english, errors: englishErrors } };

/** On a very slow connection, English buttons now are better than the right ones much later. */
const PATIENCE_MS = 8000;

/** Has to finish before the first `translator(language)`. If the download fails, the buttons stay in English. */
export async function loadLanguage(language: LanguageCode): Promise<void> {
  if (loaded[language] || language === "en") return;
  const download = FILES[language]().then(
    (file) => void (loaded[language] = file.default),
    (error: unknown) => console.warn(`The texts in "${language}" could not be loaded:`, error),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([download, new Promise<void>((done) => (timer = setTimeout(done, PATIENCE_MS)))]);
  clearTimeout(timer);
}

export type Translate = (key: StringKey, values?: Record<string, string | number>) => string;

export function translator(language: LanguageCode): Translate {
  const strings = loaded[language]?.strings ?? english;
  // In a sentence that runs from right to left, "US$ 0.008" would come apart. The marks keep it whole.
  const isRightToLeft = LANGUAGES[interfaceLanguage(language)].dir === "rtl";
  const write = (value: string | number) => (isRightToLeft && typeof value === "string" ? `\u2068${value}\u2069` : String(value));
  return (key, values) => strings[key].replace(/\{(\w+)\}/g, (_, name: string) => write(values?.[name] ?? ""));
}

export const errorText = (language: LanguageCode, code: ErrorCode): ErrorText =>
  (loaded[language]?.errors ?? englishErrors)[code];

/** The language the buttons are in, for screen readers and text direction. */
export const interfaceLanguage = (language: LanguageCode): LanguageCode => (loaded[language] ? language : "en");

export const RISK_TITLES: Record<RiskKind, StringKey> = {
  secret: "riskSecret",
  gift_card: "riskGiftCard",
  pay_first: "riskPayFirst",
  pressure: "riskPressure",
  give_up: "riskGiveUp",
  pay: "riskPay",
  swear: "riskSwear",
  permission: "riskPermission",
  duty: "riskDuty",
};

export const ENGLISH_DISCLAIMER = english.disclaimer;
export function sheetWords(language: LanguageCode): SheetWords {
  const t = translator(language);
  return {
    title: t("sheetTitle"),
    forYou: t("sheetForYou"),
    page: (n) => t("page", { n }),
    yourAnswers: t("yourAnswers"),
    onlyYou: t("onlyYou"),
    onlyYouIntro: t("onlyYouIntro"),
    signHere: t("signHere"),
    agreeHere: t("agreeHere"),
    secretHere: t("secretHere"),
    risk: (kind) => t(RISK_TITLES[kind]),
    finePrintFailed: t("finePrintFailed"),
    scamTitle: t("scamTitle"),
    scamText: t("scamText"),
    bringThese: t("bringThese"),
    byWhen: t("byWhen"),
    someoneElse: t("someoneElse"),
    someoneElseIntro: t("someoneElseIntro"),
    stillBlank: t("stillBlank"),
    checkSpelling: t("checkSpelling"),
    alreadyOnForm: t("alreadyOnForm"),
    writeByHand: t("writeByHand"),
    alreadyTaken: t("alreadyTaken"),
    disclaimer: t("disclaimer"),
  };
}
