import type { FormField } from "./schema";
import { digitsOf } from "./evidence";

/** Labels that mean "this is a number that identifies you", in the languages we ship. */
const ID_LABEL =
  /(social security|\bssn\b|\bitin\b|passport|visa (no|number)|alien (registration|number)|\ba-?number\b|\buscis\b|national id|identity (card|number)|\bid (no|number|card)\b|licen[cs]e (no|number)|account (no|number)|routing|\biban\b|medicaid|medicare|policy (no|number)|member id|tax id|seguro social|pasaporte|c[ée]dula|\bcurp\b|\bdni\b|\bnie\b|n[úu]mero de cuenta|passeport|num[ée]ro de s[ée]curit[ée]|رقم الهوية|جواز|الإقامة|رقم الحساب|护照|身份证|账号|hộ chiếu|căn cước|आधार|पासपोर्ट|পাসপোর্ট|জাতীয় পরিচয়)/iu;

/** True for values that should not sit readable on a screen someone may look over. */
export function isIdLike(field: Pick<FormField, "type" | "label">, value: string): boolean {
  if (["date", "phone", "checkbox", "choice_one", "choice_many", "money"].includes(field.type)) return false;
  if (field.type === "id_number") return true;
  if (ID_LABEL.test(field.label)) return /\d/.test(value);
  // A bare run of seven or more digits in a text field is an identifier more often than not.
  return field.type === "text" && digitsOf(value).length >= 7 && value.replace(/[\d\s\-./]/g, "").length <= 3;
}

/** 123-45-6789 -> •••-••-6789. Keeps the separators so the shape is still recognisable. */
export function maskValue(value: string, visible = 4): string {
  const characters = [...value];
  const total = characters.filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
  const keep = total <= visible ? Math.min(1, total) : visible;
  let seen = 0;
  return characters
    .map((c) => {
      if (!/[\p{L}\p{N}]/u.test(c)) return c;
      seen += 1;
      return seen > total - keep ? c : "•";
    })
    .join("");
}

export function displayValue(field: Pick<FormField, "type" | "label">, value: string): string {
  return isIdLike(field, value) ? maskValue(value) : value;
}

/** Masks ID-like numbers inside something the person typed in the chat. */
export function maskNumbersInText(text: string): string {
  return text.replace(/\p{Nd}(?:[\s\-./]?\p{Nd}){6,}/gu, (run) => {
    const digits = digitsOf(run);
    const isDate = digits.length === 8 && /^\D*\d{1,4}[\s\-./]\d{1,2}[\s\-./]\d{1,4}\D*$/.test(run);
    return isDate ? run : maskValue(run);
  });
}
