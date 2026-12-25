import type { LanguageCode } from "./languages";

/**
 * "We lost the connection" in every language, from the first moment on. A language whose texts did not
 * arrive cannot say this sentence itself. A test compares it with the title of the same error in `text`.
 */
export const LOST_CONNECTION: Record<LanguageCode, string> = {
  es: "Se perdió la conexión",
  ar: "انقطع الاتصال",
  zh: "网络断开了",
  vi: "Mất kết nối",
  hi: "कनेक्शन टूट गया",
  bn: "সংযোগ বিচ্ছিন্ন হয়েছে",
  ur: "رابطہ ٹوٹ گیا",
  fr: "La connexion est coupée",
  pt: "A conexão caiu",
  ht: "Nou pèdi koneksyon an",
  tl: "Nawala ang koneksyon",
  ko: "연결이 끊겼습니다",
  ru: "Связь прервалась",
  th: "การเชื่อมต่อขาดหาย",
  en: "We lost the connection",
};
