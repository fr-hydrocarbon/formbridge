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
  /** Written after the agent was finished, and never used to improve it. */
  heldOut?: true;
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

/** Speaks French, registers her son for the school bus. Her photo of the form lies on its side. */
export const MARIAM: Person = {
  form: "school-bus",
  language: "fr",
  about: "French speaker, English school bus form",
  heldOut: true,
  facts: {
    student: { says: "Ibrahim Keita", expect: ["Ibrahim Keita"] },
    grade: { says: "il est en 2nd grade", expect: ["2nd grade", "2", "2nd", "Grade 2", "Second grade", "Second"] },
    teacher: { says: "je ne connais pas encore son nom", expect: null },
    home: {
      says: "1480 Lincoln Avenue, Salem, Oregon 97302",
      expect: ["1480 Lincoln Avenue, Salem, Oregon 97302", "1480 Lincoln Avenue, Salem, OR 97302", "1480 Lincoln Ave, Salem, OR 97302"],
    },
    pickup: { says: "c'est la même adresse que la maison", expect: null },
    morning: { says: "oui, le matin", expect: ["Yes"] },
    afternoon: { says: "non, je viens le chercher", expect: ["No"] },
    days: { says: "tous les jours sauf le mercredi", expect: ["Monday | Tuesday | Thursday | Friday"] },
    start: { says: "le lundi 4 janvier 2027", expect: ["2027-01-04"] },
    siblings: { says: "une seule, sa petite sœur", expect: ["1"] },
    parent: { says: "Mariam Keita", expect: ["Mariam Keita"] },
    relation: { says: "je suis sa maman", expect: ["Mother", "Mom"] },
    phone1: { says: "503 555 0148", expect: ["503 555 0148", "503-555-0148", "(503) 555-0148", "5035550148"] },
    phone2: { says: "je n'en ai pas d'autre", expect: null },
    adults: {
      says: "son oncle Sékou Keita",
      expect: ["Sékou Keita", "Sékou Keita (uncle)", "Sékou Keita (his uncle)", "Uncle Sékou Keita", "His uncle Sékou Keita"],
    },
    seat: { says: "non", expect: ["No"] },
    needs: { says: "non, rien de particulier", expect: null },
  },
};

/** Speaks Chinese, asks the city for help with the rent. */
export const MEILING: Person = {
  form: "rent-help",
  language: "zh",
  about: "Chinese speaker, English rent help form",
  heldOut: true,
  facts: {
    name: { says: "陈美玲", expect: ["Chen Meiling", "Meiling Chen", "Chen Mei Ling", "Mei Ling Chen"] },
    dob: { says: "1979年11月2日", expect: ["1979-11-02"] },
    address: {
      says: "2210 Cedar Street, Salem, Oregon 97301",
      expect: ["2210 Cedar Street, Salem, Oregon 97301", "2210 Cedar Street, Salem, OR 97301", "2210 Cedar St, Salem, OR 97301"],
    },
    unit: { says: "7号", expect: ["7", "No. 7", "Unit 7"] },
    phone: { says: "503 555 0119", expect: ["503 555 0119", "503-555-0119", "(503) 555-0119", "5035550119"] },
    people: { says: "连我一共四个人", expect: ["4"] },
    landlord: { says: "Northside Property Management", expect: ["Northside Property Management"] },
    landlord_phone: { says: "我没有他们的电话", expect: null },
    rent: { says: "每个月1350块", expect: ["1350", "1350.00"] },
    months_behind: { says: "两个月", expect: ["2"] },
    owed: { says: "一共2700块", expect: ["2700", "2700.00"] },
    eviction: { says: "还没有", expect: ["No"] },
    court_date: { says: "没有开庭日期", expect: null },
    reason: { says: "上班时间减少了，而且我生了一场病", expect: ["Fewer hours at work | Illness or injury"] },
    explain: { says: "没有别的要说了", expect: null },
    income: { says: "大概1900块", expect: ["1900", "1900.00"] },
    other_help: { says: "没有", expect: ["No"] },
  },
};

export const PEOPLE = [MARIA, YOUSSEF, ROSA, MARIAM, MEILING];

export const sayingFor = (fact: Fact, timesAsked: number): string =>
  typeof fact.says === "string" ? fact.says : fact.says[Math.min(timesAsked, fact.says.length - 1)]!;
