import { describe, expect, it } from "vitest";
import type { Answers } from "@/lib/form/schema";
import {
  askable,
  describeField,
  editField,
  asksForTheKey,
  handsOff,
  openFields,
  progress,
  seedAnswers,
  setField,
  validateForm,
  type SetFieldInput,
} from "@/lib/form/state";
import { clinicForm, field, form } from "./helpers/forms";

const said = ["Me llamo María López", "soy soltera", "03/04/1988", "3 de abril de 1988", "mi tel es 555-010-4477", "no sé"];
/** By default the agent has asked about everything. */
const set = (input: Partial<SetFieldInput>, answers: Answers = {}, f = clinicForm(), asked = f.fields.map((x) => x.id), used: string[] = []) =>
  setField(f, answers, { personMessages: said, language: "es", asked, used }, { field_id: "full_name", action: "answer", value: "x", user_quote: "x", ...input });

describe("setField", () => {
  it("records an answer together with the words it came from", () => {
    const result = set({ value: "María López", user_quote: "María López" });
    expect(result).toMatchObject({
      ok: true,
      answer: { status: "answered", value: "María López", quote: "María López", via: "chat", respelled: false },
    });
  });

  it("turns the person's word into the printed option", () => {
    const result = set({ field_id: "marital", value: "Single", user_quote: "soltera" });
    expect(result).toMatchObject({ ok: true, answer: { value: "Single", quote: "soltera" } });
  });

  it("rejects an answer nobody gave", () => {
    expect(set({ field_id: "marital", value: "Married", user_quote: "married" })).toMatchObject({
      ok: false,
      code: "no_evidence",
    });
    expect(set({ value: "María López", user_quote: "" })).toMatchObject({ ok: false, code: "no_evidence" });
  });

  it("rejects a phone number that differs from the one the person typed", () => {
    expect(set({ field_id: "phone", value: "555-010-4478", user_quote: "555-010-4477" })).toMatchObject({
      ok: false,
      code: "no_evidence",
    });
    expect(set({ field_id: "phone", value: "555-010-4477", user_quote: "555-010-4477" }).ok).toBe(true);
  });

  it("holds amounts to the digits as well, and wants a yes for a number it worked out", () => {
    const paper = form([field({ id: "rent", type: "money" }), field({ id: "people", type: "number" })]);
    const talk = { personMessages: ["pago 1350 al mes", "somos cuatro", "2 adultos y 2 niños", "sí, somos cuatro"], language: "es", asked: ["rent", "people"], used: [] };
    const say = (field_id: string, value: string, user_quote: string) => setField(paper, {}, talk, { field_id, action: "answer", value, user_quote });
    expect(say("rent", "$1,350", "1350 al mes")).toMatchObject({ ok: true, answer: { value: "1350" } });
    expect(say("rent", "13500", "1350 al mes")).toMatchObject({ ok: false, code: "no_evidence" });
    expect(say("people", "4", "somos cuatro").ok).toBe(true);
    expect(say("people", "4", "2 adultos y 2 niños")).toMatchObject({ ok: false, code: "no_evidence", problem: expect.stringContaining("worked it out") });
    expect(say("people", "4", "sí, somos cuatro").ok).toBe(true);
  });

  it("takes a ZIP code that begins with zero, also where a reader called it a number", () => {
    const paper = form([field({ id: "zip", type: "number", cells: 5 })]);
    const talk = { personMessages: ["vivo en Cambridge, 02139"], language: "es", asked: ["zip"], used: [] };
    const say = (value: string) => setField(paper, {}, talk, { field_id: "zip", action: "answer", value, user_quote: "Cambridge, 02139" });
    expect(say("02139")).toMatchObject({ ok: true, answer: { value: "02139" } });
    expect(say("2139")).toMatchObject({ ok: false, code: "no_evidence" });
  });

  it("takes 'the same number' only together with the words that contain it", () => {
    const same = (user_quote: string) => set({ field_id: "phone", value: "555-010-4477", user_quote });
    expect(same("soy soltera")).toMatchObject({ ok: false, code: "no_evidence", problem: expect.stringContaining("same as another number") });
    expect(same("mi tel es 555-010-4477").ok).toBe(true);
  });

  it("will not guess between day/month and month/day", () => {
    expect(set({ field_id: "dob", value: "1988-04-03", user_quote: "03/04/1988" })).toMatchObject({
      ok: false,
      code: "ambiguous_date",
    });
    expect(set({ field_id: "dob", value: "1988-04-03", user_quote: "3 de abril de 1988" }).ok).toBe(true);
  });

  it("will not guess either when the agent leaves out the part that can be read two ways", () => {
    const say = (value: string, user_quote: string, ...personMessages: string[]) =>
      setField(clinicForm(), {}, { personMessages, language: "es", asked: ["dob"], used: [] }, { field_id: "dob", action: "answer", value, user_quote });
    for (const part of ["1988", "4/1988", "3/4"]) expect(say("1988-04-03", part, "nací el 3/4/1988"), part).toMatchObject({ ok: false, code: "ambiguous_date" });
    expect(say("1988", "1988", "nací el 3/4/1988").ok).toBe(true);
    expect(say("1988-04-03", "abril", "nací el 3/4/1988", "abril").ok).toBe(true);
    // Another date in the same message is none of its business.
    expect(say("2020-05-15", "15 de mayo de 2020", "nací el 3/4/1988 y empecé el 15 de mayo de 2020").ok).toBe(true);
  });

  it("rejects a date that differs from the one the person wrote", () => {
    for (const value of ["1989-04-03", "1988-04-13"]) {
      expect(set({ field_id: "dob", value, user_quote: "3 de abril de 1988" }), value).toMatchObject({ ok: false, code: "wrong_date", problem: expect.stringContaining("day or the year") });
    }
  });

  it("copies a number digit by digit, even if a reader called its space text", () => {
    const words = form([field({ id: "ssn", label: "Applicant's Social Security Number" }), field({ id: "last_visit", label: "Last visit" }), field({ id: "address", label: "Street" })]);
    const put = (field_id: string, value: string, said: string) =>
      setField(words, {}, { personMessages: [said], language: "ar", asked: [field_id], used: [] }, { field_id, action: "answer", value, user_quote: said });
    // From a real trial: the agent had read the Arabic number from the wrong end.
    expect(put("ssn", "012-35-5900", "٩٠٠ ٥٥ ٠١٢٣")).toMatchObject({ ok: false, code: "no_evidence" });
    expect(put("ssn", "900-55-0123", "٩٠٠ ٥٥ ٠١٢٣")).toMatchObject({ ok: true });
    expect(put("ssn", "XK 4471 9920", "es XK 4471 9920")).toMatchObject({ ok: true });
    // A date is not copied like that, and neither is an address.
    expect(put("last_visit", "04/03/1988", "3 April 1988")).toMatchObject({ ok: true });
    expect(put("last_visit", "05/2019 - 06/2023", "de mayo de 2019 a junio de 2023")).toMatchObject({ ok: true });
    expect(put("last_visit", "8:00-17:00", "de 8 a 5 de la tarde")).toMatchObject({ ok: true });
    expect(put("address", "742 Alder Road", "Alder Road 742")).toMatchObject({ ok: true });
  });

  it("does not let a date be left out that the person has said, only because the agent got it wrong", () => {
    const talk = { personMessages: ["3 de mayo de 2020"], language: "es", asked: ["dob"], used: [], answeredOtherwise: ["dob"] };
    const skip = { field_id: "dob", action: "skip", value: "", user_quote: "3 de mayo de 2020" } as const;
    expect(setField(clinicForm(), {}, talk, skip)).toMatchObject({ ok: false, code: "wrong_date", problem: expect.stringContaining("may not be left out") });
  });

  it("writes down a date only as far as the person has said it", () => {
    const talk = { personMessages: ["mayo de 2020"], language: "es", asked: ["dob"], used: [] };
    const result = setField(clinicForm(), {}, talk, { field_id: "dob", action: "answer", value: "2020-05-01", user_quote: "mayo de 2020" });
    expect(result).toMatchObject({ ok: true, answer: { value: "2020-05", quote: "mayo de 2020" }, note: expect.stringContaining("only 2020-05"), lookAgain: false });
    // Asked for the day, the person does not remember. The month stays.
    const later = { ...talk, personMessages: [...talk.personMessages, "no me acuerdo del día"] };
    const skipped = setField(clinicForm(), result.ok ? result.answers : {}, later, { field_id: "dob", action: "skip", value: "", user_quote: "no me acuerdo del día" });
    expect(skipped).toMatchObject({ ok: true, answers: { dob: { status: "answered", value: "2020-05", quote: "mayo de 2020" } } });
  });

  it("never signs, agrees, or collects a secret, whatever the quote", () => {
    for (const id of ["sign", "agree", "pin"]) {
      for (const action of ["answer", "skip", "not_applicable"] as const) {
        expect(set({ field_id: id, action, value: "yes", user_quote: "soltera" }), id).toMatchObject({
          ok: false,
          code: "hands_off",
        });
      }
    }
  });

  it("names the problem when the field does not exist or the value does not fit", () => {
    expect(set({ field_id: "nope" })).toMatchObject({ ok: false, code: "unknown_field" });
    expect(set({ field_id: "marital", value: "Soltera", user_quote: "soltera" })).toMatchObject({
      ok: false,
      code: "bad_value",
    });
  });

  it("lets the person skip, but still needs their words", () => {
    expect(set({ field_id: "phone", action: "skip", value: "", user_quote: "no sé" })).toMatchObject({
      ok: true,
      answer: { status: "skipped", value: "" },
    });
    expect(set({ field_id: "phone", action: "skip", value: "", user_quote: "skip it" })).toMatchObject({ ok: false });
  });

  it("does not take 'I do not know' for an answer to a question nobody asked", () => {
    const skip = { field_id: "phone", action: "skip", value: "", user_quote: "no sé" } as const;
    expect(set(skip, {}, clinicForm(), ["full_name"])).toMatchObject({ ok: false, code: "not_asked" });
    expect(set(skip, {}, clinicForm(), ["full_name", "phone"]).ok).toBe(true);
  });

  it("does not take the answer to one question for a refusal to answer another", () => {
    const skip = (user_quote: string) => set({ field_id: "phone", action: "skip", value: "", user_quote }, {}, clinicForm(), undefined, ["Me llamo María López"]);
    expect(skip("Me llamo María López")).toMatchObject({ ok: false, code: "not_asked" });
    expect(skip("María López")).toMatchObject({ ok: false, code: "not_asked" });
    expect(skip("no sé").ok).toBe(true);
  });

  it("does not take a date that can be read two ways for a refusal", () => {
    expect(set({ field_id: "dob", action: "skip", value: "", user_quote: "03/04/1988" })).toMatchObject({ ok: false, code: "ambiguous_date" });
  });

  it("notices ordinary words that were not translated, and leaves names alone", () => {
    const paper = form([field({ id: "relation" }), field({ id: "company" })]);
    const say = (value: string, language = "es", f = paper) => {
      const talk = { personMessages: [value], language, asked: ["relation"], used: [] };
      return setField(f, {}, talk, { field_id: "relation", action: "answer", value, user_quote: value });
    };
    for (const words of ["mi hermana", "penicilina", "una pastilla azul"]) {
      expect(say(words), words).toMatchObject({ ok: true, lookAgain: true, note: expect.stringContaining("own words") });
    }
    // Here the agent wrote it with a capital letter, but the person did not.
    const allergy = { personMessages: ["a la penicilina", "mi hermana Ana López"], language: "es", asked: ["relation"], used: [] };
    const record = (value: string, user_quote: string) => setField(paper, {}, allergy, { field_id: "relation", action: "answer", value, user_quote });
    expect(record("Penicilina", "a la penicilina")).toMatchObject({ ok: true, lookAgain: true });
    expect(record("Penicillin", "a la penicilina")).toMatchObject({ ok: true, lookAgain: false });
    expect(record("Ana López", "Ana López")).toMatchObject({ ok: true, lookAgain: false });
    for (const name of ["Ana López", "Harbor Bakery", "742 Alder Road", "OR"]) expect(say(name), name).toMatchObject({ lookAgain: false, note: null });
    expect(say("penicilina", "es", { ...paper, language: "es-MX" })).toMatchObject({ lookAgain: false });
    expect(say("penicillin", "en")).toMatchObject({ lookAgain: false });
  });

  it("notices missing translation even if the agent tidied the words up", () => {
    const paper = form([field({ id: "medicines", type: "long_text" })]);
    const user_quote = "pastillas de 50 mg para la presión";
    const talk = { personMessages: [`tomo ${user_quote}`], language: "es", asked: ["medicines"], used: [] };
    const record = (value: string) => setField(paper, {}, talk, { field_id: "medicines", action: "answer", value, user_quote });
    expect(record("Pastillas 50 mg para la presión")).toMatchObject({ ok: true, lookAgain: true, note: expect.stringContaining("own words") });
    expect(record("Blood pressure pills, 50 mg")).toMatchObject({ ok: true, lookAgain: false });
  });

  it("doubts a whole sentence once, and then believes the agent", () => {
    const paper = form([field({ id: "others", label: "Others who moved with you", type: "long_text" })]);
    const sentence = "My sister Elif moved in with me";
    const talk = { personMessages: [sentence, "18 Pier Street, Astoria, Oregon 97103", "two cats"], language: "en", asked: ["others"], used: [] };
    const say = (value: string, user_quote = value, answers: Answers = {}) =>
      setField(paper, answers, talk, { field_id: "others", action: "answer", value, user_quote });
    const first = say(sentence);
    expect(first).toMatchObject({ ok: true, lookAgain: true, note: expect.stringContaining("only the part") });
    expect(say(sentence, sentence, first.ok ? first.answers : {})).toMatchObject({ ok: true, lookAgain: false, note: null });
    expect(say("Elif", sentence)).toMatchObject({ lookAgain: false });
    expect(say("two cats")).toMatchObject({ lookAgain: false });
    expect(say("18 Pier Street, Astoria, Oregon 97103")).toMatchObject({ lookAgain: false });
  });

  it("lets 'I have no insurance' answer for the rest of that part, and for nothing else", () => {
    const paper = form([
      field({ id: "insurer", section: "Insurance" }),
      field({ id: "member_no", section: "Insurance" }),
      field({ id: "contact", section: "Emergency contact" }),
    ]);
    const none = (field_id: string) => set({ field_id, action: "not_applicable", value: "", user_quote: "no sé" }, {}, paper, ["insurer"]);
    expect(none("member_no").ok).toBe(true);
    expect(none("contact")).toMatchObject({ ok: false, code: "not_asked" });
  });

  it("needs the question for a plain yes or no, but not for an answer that speaks for itself", () => {
    const options = ["Sí", "No"].map((label) => ({ label, box: null }));
    const paper = form([
      field({ id: "interpreter", type: "choice_one", options }),
      field({ id: "smoker", type: "checkbox" }),
      ...clinicForm().fields.filter((f) => f.id === "marital"),
    ]);
    const unasked = (input: Partial<SetFieldInput>) => set({ user_quote: "soltera", ...input }, {}, paper, []);
    expect(unasked({ field_id: "interpreter", value: "No" })).toMatchObject({ ok: false, code: "not_asked" });
    expect(unasked({ field_id: "interpreter", value: "Sí" })).toMatchObject({ ok: false, code: "not_asked" });
    expect(unasked({ field_id: "smoker", value: "no" })).toMatchObject({ ok: false, code: "not_asked" });
    expect(unasked({ field_id: "marital", value: "Single" }).ok).toBe(true);
    expect(set({ field_id: "interpreter", value: "No", user_quote: "no sé" }, {}, paper).ok).toBe(true);
  });

  it("refuses letters that the office cannot read, however often they are sent, unless the form asks for them", () => {
    const talk = { personMessages: ["يوسف حداد"], language: "ar", asked: ["name"], used: [] };
    const record = (label: string, language: string, before: Answers = {}) =>
      setField(form([field({ id: "name", label })], { language }), before, talk, { field_id: "name", action: "answer", value: "يوسف حداد", user_quote: "يوسف حداد" });
    expect(record("Applicant's name", "en")).toMatchObject({ ok: false, code: "wrong_alphabet" });
    const stubborn: Answers = { name: { status: "answered", value: "يوسف حداد", quote: "يوسف حداد", via: "chat", respelled: false } };
    expect(record("Applicant's name", "en", stubborn)).toMatchObject({ ok: false, code: "wrong_alphabet" });
    expect(record("اسم الطالب", "ar")).toMatchObject({ ok: true, note: null });
    for (const label of ["Full name in native alphabet", "Name (in Arabic)", "Name in Chinese characters", "Nombre en su alfabeto", "Nom en caractères d'origine"]) {
      expect(record(label, label.startsWith("N") && !label.startsWith("Name") ? "fr" : "en"), label).toMatchObject({ ok: true });
    }
  });

  it("refuses an answer that is still in the person's language, but leaves names alone", () => {
    const paper = form([field({ id: "text", label: "List any medicines you take now" })], { language: "en" });
    const record = (value: string, said: string, language = "es", before: Answers = {}, on = paper) =>
      setField(on, before, { personMessages: [said], language, asked: ["text"], used: [] }, { field_id: "text", action: "answer", value, user_quote: said });
    // From a real run: the agent had insisted on it, and it was printed on an English form.
    const spanish = "losartán de 50 mg, una vez al día";
    const stubborn: Answers = { text: { status: "answered", value: spanish, quote: spanish, via: "chat", respelled: false } };
    for (const before of [{}, stubborn]) {
      expect(record(spanish, spanish, "es", before)).toMatchObject({ ok: false, code: "wrong_language", problem: expect.stringContaining("una, vez, día") });
    }
    expect(record("losartan 50 mg, once a day", spanish)).toMatchObject({ ok: true, lookAgain: false });
    // From another one: only half of it was translated.
    expect(record("losartán de 50 mg, once a day", spanish)).toMatchObject({ ok: false, code: "wrong_language", problem: expect.stringContaining("de 50") });
    expect(record("ibuprofène, deux fois par jour", "ibuprofène, deux fois par jour", "fr")).toMatchObject({ ok: false, code: "wrong_language" });
    for (const name of ["María de la Cruz", "Rosa de León", "Una Noche", "Casa para Todos"]) expect(record(name, name), name).toMatchObject({ ok: true });
    const spanishForm = { ...paper, language: "es" };
    expect(record(spanish, spanish, "es", {}, spanishForm)).toMatchObject({ ok: true });
    expect(record("losartan 50 mg, once a day", "losartan 50 mg, once a day", "en", {}, spanishForm)).toMatchObject({ ok: false, code: "wrong_language" });
  });

  it("flags a name moved into another alphabet", () => {
    const result = setField(clinicForm(), {}, { personMessages: ["রহিমা বেগম"], language: "bn", asked: ["full_name"], used: [] }, {
      field_id: "full_name",
      action: "answer",
      value: "Rahima Begum",
      user_quote: "রহিমা বেগম",
    });
    expect(result).toMatchObject({ ok: true, answer: { respelled: true } });
  });

  it("does not change the answers it was given", () => {
    const before: Answers = {};
    set({ value: "María López", user_quote: "María López" }, before);
    expect(before).toEqual({});
  });
});

describe("editField", () => {
  it("accepts what the person types, without a quote", () => {
    expect(editField(clinicForm(), {}, "ssn", "123-45-6789")).toMatchObject({
      ok: true,
      answer: { via: "typed", quote: null },
    });
  });

  it("applies the same limits as the agent", () => {
    expect(editField(clinicForm(), {}, "agree", "yes")).toMatchObject({ ok: false, code: "hands_off" });
    expect(editField(clinicForm(), {}, "dob", "31/31/2000")).toMatchObject({ ok: false, code: "bad_value" });
  });

  it("treats a cleared field as left blank on purpose", () => {
    expect(editField(clinicForm(), {}, "phone", " ")).toMatchObject({ ok: true, answer: { status: "skipped" } });
  });
});

describe("what is asked", () => {
  it("leaves out everything only the person may do", () => {
    expect(askable(clinicForm()).map((f) => f.id)).toEqual(["full_name", "dob", "marital", "phone", "ssn"]);
    expect(openFields(clinicForm(), {}).length).toBe(5);
  });

  it("leaves the parts meant for an employer or doctor alone, signature included", () => {
    const employer = form([
      field({ id: "mine", label: "Applicant name" }),
      field({ id: "theirs", label: "Date coverage started", type: "date", filledBy: "someone_else" }),
      field({ id: "their_sign", type: "signature", consent: true, filledBy: "someone_else" }),
    ]);
    expect(askable(employer).map((f) => f.id)).toEqual(["mine"]);
    expect(set({ field_id: "theirs", value: "2020-01", user_quote: "soltera" }, {}, employer)).toMatchObject({
      ok: false,
      code: "hands_off",
    });
    const report = validateForm(employer, {});
    expect(report.forThePerson).toEqual([]);
    expect(report.forSomeoneElse.map((f) => f.id)).toEqual(["theirs", "their_sign"]);
  });

  it("recognises secrets in several languages, but not a postal PIN code", () => {
    const labelled = (label: string) => handsOff(field({ id: "x", label }));
    expect(labelled("One-time code sent to your phone")).toBe("secret");
    expect(labelled("Contraseña de su banco")).toBe("secret");
    expect(labelled("رمز التحقق")).toBe("secret");
    expect(labelled("Gift card number")).toBe("secret");
    expect(labelled("PIN code")).toBeNull();
    expect(labelled("Shopping list")).toBeNull();
  });

  it("tells the key to somebody's money from a PIN that a tax form asks for", () => {
    const labelled = (label: string) => field({ id: "x", label });
    const never = ["One-time code we sent to your phone", "Gift card number 1", "Online banking password", "Debit card PIN", "Contraseña de su banco", "Mot de passe de votre compte", "银行卡密码", "كلمة مرور الحساب البنكي"];
    for (const label of never) expect(asksForTheKey(labelled(label)), label).toBe(true);
    // The first two are on Form 1040. The app does not collect any of them either.
    const honest = ["If the IRS sent you an Identity Protection PIN, enter it here", "Personal identification number (PIN)", "Password for pick-up", "Card security code (CVV)"];
    for (const label of honest) {
      expect(asksForTheKey(labelled(label)), label).toBe(false);
      expect(handsOff(labelled(label)), label).toBe("secret");
    }
    expect(asksForTheKey(labelled("Bank account number"))).toBe(false);
  });

  it("counts the date beside a signature as part of the signature", () => {
    expect(handsOff(field({ id: "d", label: "Date signed", type: "date", consent: true }))).toBe("signature");
    expect(handsOff(field({ id: "c", label: "I agree to pay", type: "checkbox", consent: true }))).toBe("consent");
    expect(handsOff(field({ id: "b", label: "Date of birth", type: "date" }))).toBeNull();
  });

  it("counts progress over the fields it can fill", () => {
    const answers = seedAnswers(clinicForm());
    expect(progress(clinicForm(), answers)).toEqual({ done: 0, total: 5 });
  });
});

describe("seedAnswers", () => {
  const written = (verdict: "agree" | "disagree" | "unreadable") =>
    form([
      field({
        id: "name",
        existingValue: "Ana Ruiz",
        check: { verdict, differences: verdict === "disagree" ? ["existing_value"] : [], seenLabel: null, seenValue: null, seenOptions: [], reason: "" },
      }),
    ]);

  it("keeps handwriting both readers agree on, so it is not asked again", () => {
    expect(seedAnswers(written("agree"))).toMatchObject({ name: { value: "Ana Ruiz", via: "on_form" } });
  });

  it("asks again when the readers disagree or cannot read it", () => {
    for (const verdict of ["disagree", "unreadable"] as const) {
      const f = written(verdict);
      expect(seedAnswers(f)).toEqual({});
      expect(describeField(f.fields[0]!, {})).toMatchObject({ status: "open", hard_to_read_on_paper: "Ana Ruiz" });
    }
  });

  it("trusts writing that both read the same, even if something else is still open", () => {
    const check = { ...written("disagree").fields[0]!.check!, differences: ["required" as const] };
    expect(seedAnswers(form([field({ id: "name", existingValue: "Ana Ruiz", check })]))).toMatchObject({ name: { value: "Ana Ruiz" } });
  });

  it("never seeds a consent box that is already ticked", () => {
    const f = form([field({ id: "agree", type: "checkbox", consent: true, existingValue: "yes" })]);
    expect(seedAnswers(f)).toEqual({});
  });
});

describe("validateForm", () => {
  const today = new Date("2026-12-23T00:00:00Z");
  const answered = (value: string) =>
    ({ status: "answered", value, quote: null, via: "typed", respelled: false }) as const;

  it("lists what is open and what is left to the person", () => {
    const report = validateForm(clinicForm(), {}, today);
    expect(report.openRequired.map((f) => f.id)).toEqual(["full_name", "dob", "phone"]);
    expect(report.openOptional.map((f) => f.id)).toEqual(["marital", "ssn"]);
    expect(report.forThePerson.map((f) => f.id)).toEqual(["agree", "pin", "sign"]);
    expect(report.problems).toEqual([]);
  });

  it("catches impossible birth dates", () => {
    expect(validateForm(clinicForm(), { dob: answered("2027-01-01") }, today).problems).toHaveLength(1);
    expect(validateForm(clinicForm(), { dob: answered("1901-01-01") }, today).problems).toHaveLength(1);
    expect(validateForm(clinicForm(), { dob: answered("1988-04-03") }, today).problems).toHaveLength(0);
  });

  it("does not misread a handwritten date as an ISO date", () => {
    expect(validateForm(clinicForm(), { dob: answered("31/05/1988") }, today).problems).toHaveLength(0);
  });

  it("catches two different answers to the same question on two pages", () => {
    const f = form([
      field({ id: "p1_name", label: "Patient name", page: 1 }),
      field({ id: "p2_name", label: "Patient name:", page: 2 }),
    ]);
    const mixed = { p1_name: answered("Ana Ruiz"), p2_name: answered("Ana Diaz") };
    expect(validateForm(f, mixed, today).problems[0]?.fieldIds).toEqual(["p1_name", "p2_name"]);
    const same = { p1_name: answered("Ana Ruiz"), p2_name: answered("ana ruiz") };
    expect(validateForm(f, same, today).problems).toEqual([]);
  });

  it("reports required fields the person skipped", () => {
    const skipped = { status: "skipped", value: "", quote: "no sé", via: "chat", respelled: false } as const;
    const report = validateForm(clinicForm(), { phone: skipped, ssn: skipped }, today);
    expect(report.requiredLeftBlank.map((f) => f.id)).toEqual(["phone"]);
  });
});
