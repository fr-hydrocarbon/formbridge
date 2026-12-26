import type { Answer, Answers, FormDoc, FormField } from "./schema";
import { ambiguousDates, dateAsSaid, digitsComeFrom, digitsOf, findQuote, isBareNumber, needsLatinLetters, normalizeForMatch, restOfName, untranslated, wasRespelled } from "./evidence";
import { normalizeValue } from "./values";

/**
 * The form's state and every rule about changing it. No model and no network in here:
 * the interview agent can only touch the form by going through these functions.
 */

export type HandsOff = "someone_else" | "signature" | "consent" | "secret";

/**
 * Things no helper should ever collect. They are in three lists, because they do not say the same about a form.
 * No paper asks for a gift card, or for a code from somebody's phone. The code of a bank card is on honest forms to
 * pay with. And tax forms ask for a PIN, so a password or a PIN only counts if it opens an account.
 */
const PHONE_CODE_OR_GIFT_CARD =
  /(one[- ]time (code|password)|verification code|\botp\b|gift card|c[óo]digo de verificaci[óo]n|tarjeta de regalo|code de v[ée]rification|carte cadeau|رمز التحقق|بطاقة هدية|验证码|礼品卡|mã xác (minh|nhận)|ओटीपी|ওটিপি)/iu;
const CARD_CODE = /(security code|\bcvv\b|\bcvc\b|c[óo]digo de seguridad)/iu;
const PASSWORD =
  /(password|passcode|\bpin\b(?!\s*code)|contrase[ñn]a|mot de passe|\bsenha\b|пароль|비밀번호|รหัสผ่าน|كلمة (ال)?(مرور|سر)|پاس ورڈ|密码|mật khẩu|पासवर्ड|পাসওয়ার্ড)/iu;
const OF_AN_ACCOUNT =
  /(bank|card|account|online|e-?mail|\bbanc[oa]|cuenta|tarjeta|correo|en l[íi]nea|banque|compte|carte|en ligne|courriel|\bconta\b|cart[ãa]o|банк|сч[её]т|карт|почт|은행|계좌|카드|ธนาคาร|บัญชี|บัตร|بنك|مصرف|حساب|بطاقة|بینک|اکاؤنٹ|کارڈ|银行|账户|帐户|卡|邮箱|ngân hàng|tài khoản|thẻ|बैंक|खात|कार्ड|ব্যাংক|ব্যাঙ্ক|অ্যাকাউন্ট|কার্ড)/iu;
const isSecret = (label: string) => [PHONE_CODE_OR_GIFT_CARD, CARD_CODE, PASSWORD].some((list) => list.test(label));

/** No honest paper asks for this. So the question itself shows that something is wrong, before a model has said so. */
export const asksForTheKey = (field: FormField): boolean =>
  handsOff(field) === "secret" &&
  (PHONE_CODE_OR_GIFT_CARD.test(field.label) || (PASSWORD.test(field.label) && OF_AN_ACCOUNT.test(field.label)));

/** Why the app must leave this field to the person, or null if it may be filled. */
export function handsOff(field: FormField): HandsOff | null {
  if (field.filledBy === "someone_else") return "someone_else";
  // "Date signed" is written at the moment of signing, whatever type the reader gave it.
  if (field.type === "signature" || (field.type === "date" && field.consent)) return "signature";
  if (field.consent) return "consent";
  if (isSecret(field.label)) return "secret";
  return null;
}

/** Something is, or may be, written in this space already. Ink on top of it would make both unreadable. */
export const isTaken = ({ existingValue, check }: FormField): boolean =>
  isWriting(existingValue) || (check?.verdict === "disagree" && check.differences.includes("existing_value") && isWriting(check.seenValue));

/** A printed "$" or "/  /" is not an answer. It is there to be written around. */
const isWriting = (seen: string | null) => /[\p{L}\p{N}]/u.test(seen ?? "");

/** What the person said is what stands there anyway. */
export function isOnPaper(field: FormField, answer: Answer): boolean {
  if (field.existingValue === null) return false;
  const written = normalizeValue(field, field.existingValue);
  const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return plain(written.ok ? written.value : field.existingValue) === plain(answer.value);
}

/** Fields the interview may fill, in reading order. */
export function askable(form: FormDoc): FormField[] {
  return form.fields.filter((f) => handsOff(f) === null);
}

export function openFields(form: FormDoc, answers: Answers): FormField[] {
  return askable(form).filter((f) => !answers[f.id]);
}

/**
 * Starts from what is already written on the paper, so nobody is asked twice. Only counts
 * handwriting that both readers read the same way. Anything else stays open and is asked.
 */
export function seedAnswers(form: FormDoc): Answers {
  const answers: Answers = {};
  for (const field of askable(form)) {
    if (field.existingValue === null || !isWritingTrusted(field)) continue;
    const result = normalizeValue(field, field.existingValue);
    const value = result.ok ? result.value : ["date", "number", "money"].includes(field.type) ? field.existingValue.trim() : null;
    if (!value) continue;
    answers[field.id] = { status: "answered", value, quote: null, via: "on_form", respelled: false };
  }
  return answers;
}

/** Both readers read the same words for the same question, or a person chose between them. */
function isWritingTrusted({ check }: FormField): boolean {
  if (check?.verdict === "disagree") return check.differences.every((d) => ["options", "filled_by", "required"].includes(d));
  return check?.verdict === "agree" || check?.verdict === "decided";
}

export type SetFieldInput = {
  field_id: string;
  action: "answer" | "skip" | "not_applicable";
  value: string;
  user_quote: string;
};

/** What the app knows about the conversation, apart from what the agent claims. */
export type Conversation = {
  personMessages: readonly string[];
  /** The language the person speaks. */
  language: string;
  /** Fields the agent has asked about. */
  asked: readonly string[];
  /** Words from the last message that were already recorded as an answer. */
  used: readonly string[];
  /** Fields the last message did answer, only the agent did not write it down the way the form or the person's words want it. */
  answeredOtherwise?: readonly string[];
  /** The same from the whole conversation, with the words of the person. */
  refused?: readonly { fieldId: string; words: string }[];
};

export type SetFieldResult =
  | { ok: true; answers: Answers; answer: Answer; note: string | null; /** The agent has to record this field once more. */ lookAgain: boolean }
  | {
      ok: false;
      code: "unknown_field" | "hands_off" | "no_evidence" | "not_asked" | "ambiguous_date" | "wrong_date" | "bad_value" | "wrong_alphabet" | "wrong_language";
      problem: string;
    };

/** Yes and no as forms print them. They mean nothing without their question. */
const YES_OR_NO = new Set(
  ["yes", "no", "y", "n", "sí", "oui", "non", "sim", "não", "wi", "ja", "nein", "có", "không", "oo", "hindi", "نعم", "لا", "بله", "خیر"]
    .concat(["是", "否", "有", "没有", "हाँ", "हां", "नहीं", "হ্যাঁ", "না", "ہاں", "نہیں", "ใช่", "ไม่ใช่", "ไม่", "да", "нет", "예", "네", "아니요", "아니오"])
    .map(normalizeForMatch),
);
const notAsked: SetFieldResult = {
  ok: false,
  code: "not_asked",
  problem: "You have not asked the person about this field yet, and their words were about something else. Ask this question now.",
};

/**
 * "penicilina" and "mi hermana", but not "Ana" or "Harbor Bakery". What counts is how the person
 * wrote it, because the agent likes to begin with a capital letter.
 */
function hasOrdinaryWord(value: string, said: string): boolean {
  const words = new Set(normalizeForMatch(value).split(" "));
  return said.split(/[^\p{L}\p{M}]+/u).some((word) => /^\p{Ll}[\p{Ll}\p{M}]{3,}$/u.test(word) && words.has(normalizeForMatch(word)));
}
/** From this many words on, a message is probably a sentence with the answer somewhere in it. */
const SENTENCE = 5;
const sameLanguage = (a: string, b: string) => a.toLowerCase().split("-")[0] === b.toLowerCase().split("-")[0];
const overlap = (a: string, b: string) => {
  const [x, y] = [` ${normalizeForMatch(a)} `, ` ${normalizeForMatch(b)} `];
  return x.includes(y) || y.includes(x);
};

/** The only way the interview agent can change the form. */
export function setField(
  form: FormDoc,
  answers: Answers,
  { personMessages, language, asked, used, answeredOtherwise = [], refused = [] }: Conversation,
  input: SetFieldInput,
): SetFieldResult {
  const field = form.fields.find((f) => f.id === input.field_id);
  if (!field) {
    return {
      ok: false,
      code: "unknown_field",
      problem: `There is no field "${input.field_id}". Call listMissing to see the ids that are still open.`,
    };
  }

  const reserved = handsOff(field);
  if (reserved) {
    const why = {
      someone_else: "The form gives this part to someone else, such as an employer or doctor. Leave it empty.",
      signature: "Only the person may sign, by hand, on the printed form.",
      consent: "This box agrees to something. Only the person may decide and tick it, by hand, on the printed form.",
      secret: "This asks for a password, code or gift card. Never collect it. Tell the person not to share it.",
    }[reserved];
    return { ok: false, code: "hands_off", problem: why };
  }

  const message = personMessages[findQuote(input.user_quote, personMessages)];
  if (message === undefined) {
    return {
      ok: false,
      code: "no_evidence",
      problem:
        "user_quote was not found in anything the person wrote. Copy their exact words from one message. If they have not answered this yet, ask them.",
    };
  }

  // Before anything else, because "3/4/1988" is not a way of saying "I don't know" either. And it does not
  // become any clearer when the agent only quotes the "1988". Only the year itself is clear.
  const wantsYear = /^\d{4}$/.test(input.value.trim());
  if (field.type === "date" && !wantsYear && ambiguousDates(message).some((date) => overlap(date, input.user_quote))) {
    return {
      ok: false,
      code: "ambiguous_date",
      problem:
        "Those numbers can be read as day/month or month/day. Ask which one they mean, naming both months in words. Then quote their reply.",
    };
  }

  const wasAsked = asked.includes(field.id);
  if (input.action !== "answer") {
    // A name in Arabic letters is still the answer. In a test the agent gave up and left the name out, and later a date.
    if (answeredOtherwise.includes(field.id) && field.type === "date") {
      return { ok: false, code: "wrong_date", problem: "The person did answer this, so it may not be left out. Write down the date they said, or ask them about it now." };
    }
    if (answeredOtherwise.includes(field.id)) {
      return {
        ok: false,
        code: needsLatinLetters(input.user_quote, field.label, form.language) ? "wrong_alphabet" : "wrong_language",
        problem:
          "The person did answer this, so it may not be left out. Write their answer the way this form needs it, or ask them now how it is written in Latin letters.",
      };
    }
    // Asked how the name is spelled, somebody who only writes Arabic says it once more. That is no "I don't know" either.
    if (refused.some((answer) => answer.fieldId === field.id && overlap(answer.words, input.user_quote))) {
      return {
        ok: false,
        code: field.type === "date" ? "wrong_date" : needsLatinLetters(input.user_quote, field.label, form.language) ? "wrong_alphabet" : "wrong_language",
        problem:
          "The person has given this answer before, so it may not be left out. Write it down the way this form needs it. You may spell a name in Latin letters yourself, because the app asks the person to compare the spelling.",
      };
    }
    // "May 2020", and nobody remembers the day. That is no reason to lose the month.
    const known = answers[field.id];
    if (input.action === "skip" && field.type === "date" && known?.status === "answered" && known.value.length < 10) {
      return { ok: true, answers, answer: known, note: "The part of the date that the person knows stays on the form. Go on with the next question.", lookAgain: false };
    }
    // "I have no insurance" also answers for the member number, but not for the emergency contact.
    const near = asked.some((id) => form.fields.some((f) => f.id === id && f.page === field.page && f.section === field.section));
    if (!wasAsked && !(input.action === "not_applicable" && near)) return notAsked;
    if (input.action === "skip" && used.some((words) => overlap(words, input.user_quote))) {
      return {
        ok: false,
        code: "not_asked",
        problem: "These words answer another field. They do not say that the person cannot answer this one. Ask for it now, by itself.",
      };
    }
    const answer: Answer = {
      status: input.action === "skip" ? "skipped" : "not_applicable",
      value: "",
      quote: input.user_quote.trim(),
      via: "chat",
      respelled: false,
    };
    return {
      ok: true,
      answers: { ...answers, [field.id]: answer },
      answer,
      note: field.required
        ? "The form marks this field as required. It will be listed as still blank on the final sheet."
        : null,
      lookAgain: false,
    };
  }

  const result = normalizeValue(field, input.value);
  if (!result.ok) return { ok: false, code: "bad_value", problem: result.problem };
  if (!wasAsked && YES_OR_NO.has(normalizeForMatch(result.value))) return notAsked;
  const isWords = ["text", "long_text", "address"].includes(field.type);
  if (isWords && needsLatinLetters(result.value, field.label, form.language)) {
    return {
      ok: false,
      code: "wrong_alphabet",
      problem:
        "This form is filled in with Latin letters, and the office may not be able to read others. Write a name or an address the way it would stand on an ID, and translate everything else. If you cannot do that, ask the person how they write it in Latin letters.",
    };
  }
  const leftOver = isWords && field.type !== "address" && !sameLanguage(language, form.language) ? untranslated(result.value, language) : [];
  if (leftOver.length) {
    return {
      ok: false,
      code: "wrong_language",
      problem: `The form is in another language, and these words were not translated: ${leftOver.join(", ")}. Keep names, medicines and numbers as they are, and write everything around them in the language of the form.`,
    };
  }

  // "Four of us" is a number without digits, so the agent may write 4. "2 adults and 2 children" is a sum.
  const isAmount = ["money", "number"].includes(field.type) && digitsOf(input.user_quote) !== "";
  if (isAmount && !digitsComeFrom(result.value, input.user_quote)) {
    return {
      ok: false,
      code: "no_evidence",
      problem:
        "This number is not in user_quote. Copy it exactly as the person wrote it. If you worked it out from their words, ask them whether it is right, and quote their reply.",
    };
  }
  // Sometimes a reader calls the space for a number "text". Then a number is still copied digit by digit.
  const isNumber = ["id_number", "phone"].includes(field.type) || (field.type === "text" && isBareNumber(result.value) && digitsOf(input.user_quote) !== "");
  if (isNumber && !digitsComeFrom(result.value, input.user_quote)) {
    return {
      ok: false,
      code: "no_evidence",
      problem:
        "The digits in value do not match the digits in user_quote. Copy the number exactly as the person wrote it. If they said it is the same as another number, use not_applicable when the form only asks for a different one. Otherwise quote the message in which they wrote it.",
    };
  }

  const value = field.type === "date" ? dateAsSaid(result.value, input.user_quote, language) : result.value;
  if (value === null) {
    return {
      ok: false,
      code: "wrong_date",
      problem:
        "The day or the year in value is not the one in user_quote. Copy both exactly. If you worked the date out, or it comes from another calendar, ask the person whether it is right, and quote their reply.",
    };
  }

  const respelled = isWords && wasRespelled(result.value, input.user_quote);
  const answer: Answer = {
    status: "answered",
    value,
    quote: input.user_quote.trim(),
    via: "chat",
    respelled,
  };
  const saved = { ok: true, answers: { ...answers, [field.id]: answer }, answer } as const;
  if (respelled) {
    return { ...saved, note: "You changed the alphabet. Show the person the new spelling and ask them to compare it with their ID.", lookAgain: false };
  }
  if (value !== result.value) {
    return { ...saved, note: `The person did not say the whole date, so only ${value} was saved. If the form needs the rest, ask for it.`, lookAgain: false };
  }
  // Sent a second time without a change: the agent has thought about it and means it.
  const before = answers[field.id];
  const isMeant = before?.value === answer.value && before.quote === answer.quote;
  const doubt = isMeant ? null : doubtAbout(field, result.value, form.language, language, personMessages);
  return { ...saved, note: doubt, lookAgain: doubt !== null };
}

/** Labels of questions for a name, in the languages of most forms. */
const ASKS_FOR_A_NAME = /name|nombre|apellido|\bnom\b|pr[ée]nom|\bnome\b|sobrenome|siyati|pangalan|apelyido|имя|фамили|اسم|لقب|姓|名|이름|성명|नाम|নাম|\btên\b|ชื่อ/iu;

/**
 * A word for the agent if a part of a name is missing. `before` are the answers before this call: sent a second time
 * without a change, the short name is meant. `values` is everything that the agent wants to write down now.
 */
export function doubtAboutName(form: FormDoc, before: Answers, now: Answers, fieldId: string, personMessages: readonly string[], values: readonly string[]): string | null {
  const field = form.fields.find((f) => f.id === fieldId);
  const answer = now[fieldId];
  if (field?.type !== "text" || answer?.status !== "answered" || !ASKS_FOR_A_NAME.test(field.label)) return null;
  const was = before[fieldId];
  if (was?.value === answer.value && was.quote === answer.quote) return null;
  const said = personMessages[findQuote(answer.quote ?? "", personMessages)] ?? "";
  const rest = restOfName(answer.value, said, [...Object.values(now).map((a) => a.value), ...values]);
  return (
    rest &&
    `Right after this, the person said "${rest}", and that is nowhere on the form. If it belongs to the name, send the whole name again. Many people have two last names. If it does not, send it again unchanged.`
  );
}

/** Values that small models write down too quickly. The agent has to look at them once more. */
function doubtAbout(field: FormField, value: string, formLanguage: string, language: string, personMessages: readonly string[]): string | null {
  if (!["text", "long_text"].includes(field.type)) return null;
  const words = normalizeForMatch(value);
  // "losartán de 50 mg" written as "Losartán 50 mg" is still not a translation, so the words count, not the phrase.
  const said = personMessages.findLast((message) => {
    const text = normalizeForMatch(message);
    const all = new Set(text.split(" "));
    return text.includes(words) || words.split(" ").every((word) => all.has(word));
  });
  if (!said || !hasOrdinaryWord(value, said)) return null;
  if (!sameLanguage(language, formLanguage)) {
    return "These are the person's own words, and the form is in another language. Call setField again with the value in the language of the form. Names of people, places and medicines stay as they are, the words around them do not. If it is nothing but a name, send it again unchanged.";
  }
  if (words.split(" ").length >= SENTENCE && normalizeForMatch(said) === words) {
    return "This is everything the person said. Call setField again with only the part that answers the question. If every word belongs on the form, send it again unchanged.";
  }
  return null;
}

/**
 * What the person typed or changed directly on screen. It is their own hand, so it needs
 * no quote, but the same rules about signatures, consent and valid values apply.
 */
export function editField(form: FormDoc, answers: Answers, fieldId: string, value: string | null): SetFieldResult {
  const field = form.fields.find((f) => f.id === fieldId);
  if (!field) return { ok: false, code: "unknown_field", problem: `There is no field "${fieldId}".` };
  if (handsOff(field)) {
    return { ok: false, code: "hands_off", problem: "This one has to be done by hand, on the printed form." };
  }
  if (value === null || !value.trim()) {
    const answer: Answer = { status: "skipped", value: "", quote: null, via: "typed", respelled: false };
    return { ok: true, answers: { ...answers, [fieldId]: answer }, answer, note: null, lookAgain: false };
  }
  const result = normalizeValue(field, value);
  if (!result.ok) return { ok: false, code: "bad_value", problem: result.problem };
  const answer: Answer = { status: "answered", value: result.value, quote: null, via: "typed", respelled: false };
  return { ok: true, answers: { ...answers, [fieldId]: answer }, answer, note: null, lookAgain: false };
}

const BIRTH_LABEL =
  /(birth|\bdob\b|born|nacimiento|naissance|nascimento|ميلاد|ولادة|出生|生日|sinh|जन्म|জন্ম|پیدائش|เกิด|рождения|kapanganakan)/iu;

export type Problem = { fieldIds: string[]; problem: string };

/** Checks that look at the whole form, run by the agent before it finishes and by the app before printing. */
export function validateForm(form: FormDoc, answers: Answers, today = new Date()) {
  const problems: Problem[] = [];
  const todayIso = today.toISOString().slice(0, 10);

  for (const field of askable(form)) {
    const answer = answers[field.id];
    if (answer?.status !== "answered") continue;
    // Dates copied off the paper keep the form's own notation, so only compare ISO ones.
    const isBirthDate = field.type === "date" && BIRTH_LABEL.test(field.label) && /^\d{4}(-|$)/.test(answer.value);
    if (!isBirthDate) continue;
    if (answer.value > todayIso) {
      problems.push({ fieldIds: [field.id], problem: "A date of birth cannot be in the future." });
    } else if (Number(answer.value.slice(0, 4)) < today.getUTCFullYear() - 120) {
      problems.push({ fieldIds: [field.id], problem: "This date of birth would make the person older than 120." });
    }
  }

  // The same question printed on two pages has to get the same answer.
  const byQuestion = new Map<string, FormField[]>();
  for (const field of askable(form)) {
    const key = `${field.type}:${normalizeForMatch(field.section ?? "")}:${normalizeForMatch(field.label)}`;
    byQuestion.set(key, [...(byQuestion.get(key) ?? []), field]);
  }
  for (const twins of byQuestion.values()) {
    const pages = new Set(twins.map((f) => f.page));
    if (pages.size < 2) continue;
    const values = new Set(
      twins
        .map((f) => answers[f.id])
        .filter((a) => a?.status === "answered")
        .map((a) => normalizeForMatch(a!.value)),
    );
    if (values.size > 1) {
      problems.push({
        fieldIds: twins.map((f) => f.id),
        problem: "The form asks this on two pages and the answers are different.",
      });
    }
  }

  const blank = askable(form).filter((f) => answers[f.id]?.status !== "answered");
  return {
    problems,
    openRequired: openFields(form, answers).filter((f) => f.required),
    openOptional: openFields(form, answers).filter((f) => !f.required),
    requiredLeftBlank: blank.filter((f) => f.required && answers[f.id]?.status === "skipped"),
    forThePerson: form.fields.filter((f) => !["someone_else", null].includes(handsOff(f))),
    forSomeoneElse: form.fields.filter((f) => handsOff(f) === "someone_else"),
  };
}

/** What the agent is told about a field. Form text only ever reaches it as tool output. */
export function describeField(field: FormField, answers: Answers) {
  const answer = answers[field.id];
  const unclear = !answer && field.existingValue !== null ? field.existingValue : undefined;
  return {
    id: field.id,
    page: field.page,
    ...(field.section ? { section: field.section } : {}),
    label: field.label,
    type: field.type,
    required: field.required,
    ...(field.options.length ? { options: field.options.map((o) => o.label) } : {}),
    ...(field.helpText ? { printed_help: field.helpText } : {}),
    ...(field.dateFormat ? { printed_date_format: field.dateFormat } : {}),
    ...(field.cells ? { printed_boxes: field.cells } : {}),
    ...(unclear !== undefined ? { hard_to_read_on_paper: unclear } : {}),
    ...(answer ? { status: answer.status, ...(answer.value ? { value: answer.value } : {}) } : { status: "open" }),
  };
}

export function progress(form: FormDoc, answers: Answers) {
  const fields = askable(form);
  const done = fields.filter((f) => answers[f.id]).length;
  return { done, total: fields.length };
}
