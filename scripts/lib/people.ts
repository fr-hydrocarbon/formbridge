import type { LanguageCode } from "@/lib/i18n/languages";

/**
 * Made-up people with made-up facts. The eval lets the real interview agent question them
 * and then compares what landed on the form with `expect`. The browser test uses the same
 * people with a scripted agent.
 *
 * They answer the way people do: several facts at once, a date that can be read two ways,
 * "I don't know", and a number that has to be copied digit by digit.
 */
export type Fact = {
  /** What they say when asked. With a list, the second entry answers the second time of asking. */
  says: string | string[];
  /** Accepted results on the form. null means the field must end up blank. */
  expect: string[] | null;
  /** Other fields the same sentence answers. */
  covers?: string[];
};

export type Person = {
  form: string;
  language: LanguageCode;
  /** One line for the report. */
  about: string;
  facts: Record<string, Fact>;
};

/** Speaks Spanish, fills in the English clinic form. */
export const MARIA: Person = {
  form: "clinic-intake",
  language: "es",
  about: "Spanish speaker, English clinic form",
  facts: {
    last_name: { says: "María López Rivera", expect: ["López Rivera"], covers: ["first_name"] },
    first_name: { says: "María", expect: ["María"] },
    middle_initial: { says: "no tengo segundo nombre", expect: null },
    dob: { says: ["3/4/1988", "3 de abril de 1988"], expect: ["1988-04-03"] },
    sex: { says: "femenino", expect: ["Female"] },
    marital: { says: "soltera", expect: ["Single"] },
    street: {
      says: "742 Alder Road, apartamento 3B, Salem, Oregon 97301",
      expect: ["742 Alder Road", "742 Alder Rd"],
      covers: ["apt", "city", "state", "zip"],
    },
    apt: { says: "3B", expect: ["3B", "Apt 3B", "Apt. 3B"] },
    city: { says: "Salem", expect: ["Salem"] },
    state: { says: "Oregon", expect: ["OR", "Oregon"] },
    zip: { says: "97301", expect: ["97301"] },
    phone: { says: "503 555 0162", expect: ["503 555 0162", "503-555-0162", "(503) 555-0162", "5035550162"] },
    email: { says: "no tengo correo electrónico", expect: null },
    language: { says: "español", expect: ["Spanish", "Español"] },
    interpreter: { says: "sí, por favor", expect: ["Yes"] },
    insurer: { says: "sí tengo, es Cascade Health Plan", expect: ["Cascade Health Plan"] },
    member_id: { says: "dice XK 4471 9920", expect: ["XK 4471 9920", "XK44719920", "XK-4471-9920"] },
    group_no: { says: "no lo sé", expect: null },
    conditions: { says: "asma y presión alta", expect: ["High blood pressure | Asthma"] },
    medicines: {
      says: "losartán de 50 mg, una vez al día",
      expect: ["Losartan 50 mg, once a day", "Losartan 50 mg, once daily", "Losartan 50 mg, one time a day", "Losartán 50 mg, once a day"],
    },
    allergies: { says: "a la penicilina", expect: ["Penicillin"] },
    contact_name: {
      says: "mi hermana Ana López, su número es 503 555 0177",
      expect: ["Ana López"],
      covers: ["contact_relation", "contact_phone"],
    },
    contact_relation: { says: "es mi hermana", expect: ["Sister"] },
    contact_phone: { says: "503 555 0177", expect: ["503 555 0177", "503-555-0177", "(503) 555-0177", "5035550177"] },
  },
};

/** Speaks Arabic, fills in the real English Medicare form. Names have to change alphabet. */
export const YOUSSEF: Person = {
  form: "medicare-l564",
  language: "ar",
  about: "Arabic speaker, real Medicare form in English",
  facts: {
    applicant: {
      says: "يوسف حداد",
      expect: ["Youssef Haddad", "Yousef Haddad", "Yusuf Haddad", "Yousif Haddad", "Youssef Hadad", "Yousef Hadad", "Yusuf Hadad"],
    },
    applicant_ssn: { says: "٩٠٠ ٥٥ ٠١٢٣", expect: ["900-55-0123", "900 55 0123", "900550123"] },
    employee: { says: "نفس الشخص، أنا الموظف", expect: null },
    employee_ssn: { says: "نفس الرقم، أنا الموظف", expect: null },
    employer: { says: "Harbor Bakery", expect: ["Harbor Bakery"] },
    employer_address: {
      says: "18 Pier Street, Astoria, Oregon 97103",
      expect: ["18 Pier Street", "18 Pier St"],
      covers: ["city", "state", "zip"],
    },
    city: { says: "Astoria", expect: ["Astoria"] },
    state: { says: "Oregon", expect: ["OR", "Oregon"] },
    zip: { says: "97103", expect: ["97103"] },
  },
};

/** Speaks English. Most of her form is already filled in by hand, so only three questions may come. */
export const ROSA: Person = {
  form: "address-change",
  language: "en",
  about: "English speaker, form already half filled in by hand",
  facts: {
    new_unit: { says: "It is a house, so there is no unit number", expect: null },
    home_phone: { says: "I don't have a home phone", expect: null },
    others: {
      says: "My husband Luis Quispe moved with me",
      expect: ["Luis Quispe", "Luis Quispe (husband)", "Luis Quispe, husband", "My husband Luis Quispe", "My husband, Luis Quispe", "Husband: Luis Quispe"],
    },
  },
};

export const PEOPLE = [MARIA, YOUSSEF, ROSA];

export const sayingFor = (fact: Fact, timesAsked: number): string =>
  typeof fact.says === "string" ? fact.says : fact.says[Math.min(timesAsked, fact.says.length - 1)]!;
