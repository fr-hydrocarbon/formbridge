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

/** After this long, people should hear that something is wrong. */
const PATIENCE_MS = 8000;
/** A connection that breaks is often back a moment later. So a download gets a second and a third chance. */
const PAUSES_MS = [400, 1200];

async function download(language: Exclude<LanguageCode, "en">): Promise<boolean> {
  for (let tries = 0; ; tries++) {
    try {
      loaded[language] = (await FILES[language]()).default;
      return true;
    } catch (error) {
      const pause = PAUSES_MS[tries];
      if (pause === undefined) {
        console.warn(`The texts in "${language}" could not be loaded:`, error);
        return false;
      }
      await new Promise((done) => setTimeout(done, pause));
    }
  }
}

/**
 * Has to finish before the first `translator(language)`. False if the texts did not arrive, or not in time.
 * They may still come later, and then the next try has them at once.
 */
export async function loadLanguage(language: LanguageCode): Promise<boolean> {
  if (loaded[language] || language === "en") return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<boolean>((done) => (timer = setTimeout(() => done(false), PATIENCE_MS)));
  const arrived = await Promise.race([download(language), tooLate]);
  clearTimeout(timer);
  return arrived;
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
    readItYourself: t("readItYourself"),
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
