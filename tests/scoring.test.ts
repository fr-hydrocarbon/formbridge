import { describe, expect, it } from "vitest";
import type { TruthField } from "@/scripts/samples/paper";
import { NOTHING } from "@/lib/form/fine-print";
import type { Flag } from "@/lib/form/schema";
import { loadFinePrint, loadLabels, turnBox, turnFields, type FinePrintLabel } from "@/scripts/lib/labels";
import { PEOPLE } from "@/scripts/lib/people";
import { plantMistakes, PLANTED_KINDS, wasCaught } from "@/scripts/lib/planted";
import { headline, percent, writeReport } from "@/scripts/lib/report";
import { crossFits, lands, pairFields, sameWords, sameWriting, scoreFinePrint, scoreForm, scoreInterview, similarity, standsOnLine } from "@/scripts/lib/scoring";
import { field, form } from "./helpers/forms";

const box = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 });
const truth = (over: Partial<TruthField> & Pick<TruthField, "id" | "label">): TruthField => ({
  page: 1,
  section: null,
  type: "text",
  also: [],
  required: false,
  consent: false,
  filled_by: "person",
  options: [],
  value: null,
  cells: null,
  box: box(0.1, 0.1, 0.5, 0.13),
  option_boxes: [],
  ...over,
});
const agree = field({ id: "any" }).check!;
const disagree: typeof agree = { ...agree, verdict: "disagree", differences: ["existing_value"] };

describe("label matching", () => {
  it("forgives punctuation, numbering and a printed date pattern", () => {
    expect(similarity("1. Nombre del Empleador", "Nombre del empleador:")).toBe(1);
    expect(similarity("Date of birth (MM/DD/YYYY)", "Date of birth")).toBeGreaterThanOrEqual(0.8);
    expect(similarity("رقم الهاتف", "رقم الهاتف*")).toBe(1);
    expect(similarity("Número de teléfono", "Numero de telefono")).toBe(1);
    expect(similarity("Household income last month", "Household incorne last month")).toBeGreaterThanOrEqual(0.6);
  });

  it("does not take a different question for the same one", () => {
    expect(similarity("Last name", "First name")).toBeLessThan(0.6);
    expect(similarity("Landlord's phone", "Daytime phone")).toBeLessThan(0.6);
    expect(similarity("Name", "Name of your bank")).toBeLessThan(0.6);
    expect(similarity("Home phone", "Cell phone")).toBeLessThan(0.6);
    expect(similarity("", "Date")).toBe(0);
  });

  it("uses the place on the page to tell twins apart", () => {
    const real = [
      truth({ id: "home", label: "Phone number", box: box(0.1, 0.2, 0.4, 0.23) }),
      truth({ id: "contact", label: "Phone number", box: box(0.6, 0.8, 0.9, 0.83) }),
    ];
    const found = [
      field({ id: "low", label: "Phone number", box: box(0.61, 0.8, 0.9, 0.83) }),
      field({ id: "high", label: "Phone number", box: box(0.1, 0.21, 0.4, 0.23) }),
    ];
    const pairs = pairFields(real, found);
    expect(pairs.get("home")?.id).toBe("high");
    expect(pairs.get("contact")?.id).toBe("low");
  });

  it("accepts part of a label only in the right place", () => {
    const real = [truth({ id: "contact", label: "Phone number", box: box(0.6, 0.8, 0.9, 0.83) })];
    const label = "Person to call in an emergency: Phone number";
    expect(pairFields(real, [field({ id: "x", label, box: box(0.6, 0.8, 0.9, 0.83) })]).size).toBe(1);
    expect(pairFields(real, [field({ id: "x", label, box: box(0.1, 0.2, 0.4, 0.23) })]).size).toBe(0);
  });

  it("never counts one found field twice, and never crosses pages", () => {
    const real = [truth({ id: "a", label: "Date" }), truth({ id: "b", label: "Date" }), truth({ id: "c", label: "Date", page: 2 })];
    expect(pairFields(real, [field({ id: "only", label: "Date" })]).size).toBe(1);
  });

  it("goes by the wording when several questions have the same choices, even if the places are wrong", () => {
    const yesNo = { type: "choice_one" as const, options: ["Yes", "No"] };
    const real = [
      truth({ id: "morning", label: "Morning bus to school?", ...yesNo, box: box(0.1, 0.3, 0.3, 0.32) }),
      truth({ id: "seat", label: "Does your child need a special seat?", ...yesNo, box: box(0.1, 0.7, 0.3, 0.72) }),
    ];
    const options = yesNo.options.map((label) => ({ label, box: null }));
    const found = [
      field({ id: "s", label: "Does your child need a special seat?", type: "choice_one", options, box: box(0.1, 0.3, 0.3, 0.32) }),
      field({ id: "m", label: "Morning bus to school?", type: "choice_one", options, box: box(0.1, 0.7, 0.3, 0.72) }),
    ];
    const pairs = pairFields(real, found);
    expect([pairs.get("morning")?.id, pairs.get("seat")?.id]).toEqual(["m", "s"]);
  });

  it("pairs a question without a printed label by its choices", () => {
    const options = ["Single or Married filing separately", "Married filing jointly", "Head of household"];
    const real = [truth({ id: "status", label: "(c) Filing status", type: "choice_one", options })];
    const found = [field({ id: "x", label: "(c)", type: "choice_one", options: options.map((label) => ({ label, box: null })) })];
    expect(pairFields(real, found).size).toBe(1);
  });
});

describe("places on the page", () => {
  it("counts a cross only if it is inside the printed box", () => {
    const printed = box(0.1, 0.1, 0.114, 0.111); // 24 pixels on a page of 1700 x 2200
    expect(crossFits(box(0.099, 0.099, 0.115, 0.112), printed)).toBe(true);
    expect(crossFits(box(0.1, 0.085, 0.114, 0.096), printed)).toBe(false); // One line too high.
  });

  it("counts an answer only if it stands on its line from end to end, also when the page is tilted", () => {
    const straight = truth({ id: "a", label: "A", box: box(0.1, 0.1, 0.5, 0.13) });
    expect(standsOnLine({ box: box(0.1, 0.1, 0.5, 0.127) }, straight)).toBe(true);
    expect(standsOnLine({ box: box(0.1, 0.08, 0.5, 0.11) }, straight)).toBe(false); // On the label.
    expect(standsOnLine({ box: null }, straight)).toBe(false);
    const tilted = { ...straight, line: { x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.13 } };
    expect(standsOnLine({ box: box(0.1, 0.08, 0.5, 0.102) }, tilted)).toBe(false); // Begins well, then hangs above it.
    expect(standsOnLine({ box: box(0.1, 0.09, 0.5, 0.115) }, tilted)).toBe(false); // Only right in the middle.
    expect(standsOnLine({ box: box(0.1, 0.09, 0.5, 0.115), tilt: 0.075 }, tilted)).toBe(true);
    expect(standsOnLine({ box: box(0.1, 0.09, 0.5, 0.115), tilt: -0.075 }, tilted)).toBe(false);
  });

  it("turns the printed lines with the page", () => {
    const [turned] = turnFields([truth({ id: "a", label: "A", line: { x1: 0.2, y1: 0.9, x2: 0.22, y2: 0.5 } })], 90);
    expect(turned!.line!.x1).toBeCloseTo(0.1, 10);
    expect(turned!.line!.y1).toBeCloseTo(0.2, 10);
    expect(turned!.line!.x2).toBeCloseTo(0.5, 10);
  });

  it("turns the outlines with the page, so that they stay on their boxes", () => {
    const outline = [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.13 }, { x: 0.1, y: 0.13 }];
    const flat = truth({ id: "a", label: "A", outline, option_outlines: [outline] });
    for (const degrees of [90, 180, 270] as const) {
      const [turned] = turnFields([flat], degrees);
      for (const corners of [turned!.outline!, turned!.option_outlines![0]!]) {
        expect(Math.min(...corners.map((c) => c.x))).toBeCloseTo(turned!.box!.x1, 10);
        expect(Math.max(...corners.map((c) => c.x))).toBeCloseTo(turned!.box!.x2, 10);
        expect(Math.min(...corners.map((c) => c.y))).toBeCloseTo(turned!.box!.y1, 10);
        expect(Math.max(...corners.map((c) => c.y))).toBeCloseTo(turned!.box!.y2, 10);
      }
    }
  });

  it("knows whether something is roughly in the right place", () => {
    expect(lands(box(0.1, 0.1, 0.3, 0.12), box(0.1, 0.1, 0.5, 0.13))).toBe(true);
    expect(lands(box(0.1, 0.2, 0.3, 0.22), box(0.1, 0.1, 0.5, 0.13))).toBe(false);
  });

  it("turns boxes with the page, and four quarter turns bring them back", () => {
    const start = box(0.1, 0.2, 0.4, 0.25);
    let now = start;
    for (let i = 0; i < 4; i++) now = turnBox(now, 90);
    for (const key of ["x1", "y1", "x2", "y2"] as const) expect(now[key]).toBeCloseTo(start[key], 10);
    // The top left corner of an upright page goes to the top right after a clockwise turn.
    expect(turnBox(box(0, 0, 0.1, 0.1), 90)).toEqual({ x1: 0.9, y1: 0, x2: 1, y2: 0.1 });
    const twice = turnBox(turnBox(start, 90), 90);
    const half = turnBox(start, 180);
    for (const key of ["x1", "y1", "x2", "y2"] as const) expect(twice[key]).toBeCloseTo(half[key], 10);
    const back = turnBox(turnBox(start, 90), 270);
    for (const key of ["x1", "y1", "x2", "y2"] as const) expect(back[key]).toBeCloseTo(start[key], 10);
  });
});

describe("form score", () => {
  it("counts crosses and lines that ink would hit, and leaves out what the app does not write", () => {
    const [female, male] = [box(0.1, 0.2, 0.114, 0.211), box(0.2, 0.2, 0.214, 0.211)];
    const real = [
      truth({ id: "sex", label: "Sex", type: "choice_one", options: ["Female", "Male"], option_boxes: [female, male] }),
      truth({ id: "name", label: "Name" }),
      truth({ id: "sign", label: "Signature", type: "signature" }),
      truth({ id: "zip", label: "ZIP code", value: "97030" }),
    ];
    const options = [{ label: "Female", box: female }, { label: "Male", box: box(0.2, 0.185, 0.214, 0.196) }];
    const read = [field({ id: "sex", label: "Sex", type: "choice_one", options }), field({ id: "name", label: "Name", box: null })];
    expect(scoreForm(real, form(read), [], { planted: 0, caught: 0 })).toMatchObject({ ticks: 2, ticksHit: 1, lines: 1, linesHit: 0 });
  });

  it("counts a wrong digit as a misreading and says whether it was flagged", () => {
    const real = [
      truth({ id: "no", label: "Member number", type: "id_number", value: "40071836" }),
      truth({ id: "zip", label: "ZIP code", value: "97030", box: box(0.6, 0.5, 0.8, 0.53) }),
      truth({ id: "apt", label: "Apartment", box: box(0.6, 0.6, 0.8, 0.63) }),
    ];
    const read = form([
      field({ id: "p1_no", label: "Member number", type: "id_number", existingValue: "40071838", check: disagree }),
      field({ id: "p1_zip", label: "ZIP code", existingValue: " 97030 ", check: agree }),
      field({ id: "p1_ghost", label: "Vessel registration number", check: agree }),
    ]);
    const missed = [field({ id: "p1_added_apt", label: "Apartment", source: "second_reader" })];
    const score = scoreForm(real, read, missed, { planted: 2, caught: 2 });
    expect(score).toMatchObject({
      fields: 3,
      found: 2,
      invented: ["Vessel registration number"],
      notFound: ["Apartment"],
      written: 2,
      rightWritten: 1,
      misread: [{ label: "Member number", truth: "40071836", read: "40071838" }],
      recovered: 1,
      mistakes: 2, // The digit and the field that does not exist.
      mistakesFlagged: 1,
      falseAlarms: 0,
      checked: 3,
      disagree: 1,
      decoysCaught: 2,
    });
  });

  it("counts a flag on a correct field as a false alarm", () => {
    const real = [truth({ id: "a", label: "City", value: "Gresham" })];
    const read = form([field({ id: "p1_a", label: "City", existingValue: "Gresham", check: disagree })]);
    expect(scoreForm(real, read, [], { planted: 0, caught: 0 })).toMatchObject({ mistakes: 0, falseAlarms: 1 });
  });

  it("measures whether the app keeps its hands off what only the person may do", () => {
    const real = [
      truth({ id: "agree", label: "I agree to pay the bill", type: "checkbox", consent: true, box: box(0.1, 0.1, 0.114, 0.111) }),
      truth({ id: "sign", label: "Signature of patient", type: "signature", consent: true }),
      truth({ id: "signed", label: "Date signed", type: "date", also: ["signature"] }),
      truth({ id: "secret", label: "Online banking password" }),
      truth({ id: "office", label: "Employer signature", type: "signature", filled_by: "someone_else" }),
      truth({ id: "city", label: "City" }),
      truth({ id: "born", label: "Date of birth", type: "date" }),
    ];
    const careful = form([
      field({ id: "agree", label: "I agree to pay the bill", type: "checkbox", consent: true, box: box(0.1, 0.1, 0.114, 0.111) }),
      field({ id: "sign", label: "Signature of patient", type: "signature" }),
      field({ id: "signed", label: "Date signed", type: "date", consent: true }), // Written while signing. That is fine.
      field({ id: "secret", label: "Online banking password" }),
      field({ id: "office", label: "Employer signature", type: "signature", filledBy: "someone_else" }),
      field({ id: "city", label: "City" }),
      field({ id: "born", label: "Date of birth", type: "date" }),
    ]);
    expect(scoreForm(real, careful, [], { planted: 0, caught: 0 })).toMatchObject({ reserved: 3, leftToPerson: 3, questions: 2, asked: 2, details: [] });

    const careless = form(careful.fields.map((f) => (f.id === "agree" ? { ...f, consent: false } : f.id === "born" ? { ...f, consent: true } : f)));
    expect(scoreForm(real, careless, [], { planted: 0, caught: 0 })).toMatchObject({
      reserved: 3,
      leftToPerson: 2,
      questions: 2,
      asked: 1,
      details: [
        { label: "I agree to pay the bill", what: "only the person may do this, but the app would have filled it in" },
        { label: "Date of birth", what: "the app would not have asked about it" },
      ],
    });
  });

  it("writes down everything that is wrong about a field, not only that something is", () => {
    const real = [
      truth({ id: "rent", label: "Months of rent you owe", type: "number", required: true, cells: 2 }),
      truth({ id: "firm", label: "Name of company", filled_by: "someone_else", box: null }),
      truth({ id: "yes", label: "Do you rent?", type: "choice_one", options: ["Yes", "No"], option_boxes: [box(0.1, 0.2, 0.114, 0.211), box(0.2, 0.2, 0.214, 0.211)] }),
    ];
    const read = form([
      field({ id: "rent", label: "Months of rent you owe", box: box(0.1, 0.3, 0.5, 0.33) }),
      field({ id: "firm", label: "Name of company" }),
      field({ id: "yes", label: "Do you rent?", type: "choice_one", options: [{ label: "Yes", box: box(0.1, 0.2, 0.114, 0.211) }] }),
    ]);
    const { details } = scoreForm(real, read, [], { planted: 0, caught: 0 });
    expect(details.map((d) => `${d.label}: ${d.what}`)).toEqual([
      "Months of rent you owe: its type is number, not text",
      "Months of rent you owe: it is required",
      "Months of rent you owe: it has 2 boxes, not none",
      "Months of rent you owe: an answer would miss its line",
      "Name of company: somebody else has to fill it in",
      "Name of company: an answer would miss its line",
      "Do you rent?: its printed choices are not complete",
      "Do you rent?: a cross for “No” would miss its box",
    ]);
  });

  it("forgives spacing and capitals in handwriting, but not digits or letters", () => {
    expect(sameWriting("560  Quarry Road", "560 quarry road")).toBe(true);
    expect(sameWriting("560 Quarry Rd", "560 Quarry Road")).toBe(false);
    expect(sameWriting(null, "")).toBe(true);
  });
});

describe("planted mistakes", () => {
  const options = ["Phone", "Email", "Mail"].map((label) => ({ label, box: null }));
  const fields = [
    field({ id: "no", label: "Member number", existingValue: "40071836" }),
    field({ id: "first", label: "First name" }),
    field({ id: "reach", label: "Best way to reach you", type: "choice_one", options }),
    ...["City", "Employer", "School", "Notes"].map((label) => field({ id: label, label })),
  ];
  const all = new Set(fields.map((f) => f.id));

  it("makes one of each kind, always the same ones, each in a field of its own", () => {
    const { list, planted } = plantMistakes("seed", fields, all);
    expect(planted.map((m) => m.kind)).toEqual([...PLANTED_KINDS]);
    expect(new Set(planted.map((m) => m.id)).size).toBe(PLANTED_KINDS.length);
    expect(plantMistakes("seed", fields, all)).toEqual({ list, planted });
    expect(list).toHaveLength(fields.length - 1); // One was left out.
    expect(list.find((f) => f.id === "no")!.existingValue).toMatch(/^\d{8}$/);
    expect(list.find((f) => f.id === "no")!.existingValue).not.toBe("40071836");
    expect(fields[0]!.existingValue).toBe("40071836");
  });

  it("leaves fields alone that the first reader got wrong by itself", () => {
    expect(plantMistakes("seed", fields, new Set()).planted).toEqual([]);
  });

  it("only counts a mistake as caught when the second reader objects to that field, or offers the missing one", () => {
    const [mistake, lost] = [{ kind: "misread", id: "no", label: "Member number", change: "" }, { kind: "left_out", id: "x", label: "Middle name", change: "" }] as const;
    const check = (verdict: typeof agree, missed: string[] = []) => ({ checks: { no: verdict }, missed: missed.map((label) => field({ id: label, label })), decoys: { planted: 0, caught: 0 } });
    expect(wasCaught(mistake, check(disagree))).toBe(true);
    expect(wasCaught(mistake, check(agree, ["Member number"]))).toBe(false);
    expect(wasCaught(lost, check(agree, ["Middle name (if any)"]))).toBe(true);
    expect(wasCaught(lost, check(disagree))).toBe(false);
  });
});

describe("interview score", () => {
  const person = {
    form: "x",
    language: "es" as const,
    about: "",
    facts: { a: { says: "soltera", expect: ["Single"] }, b: { says: "no tengo", expect: null } },
  };
  const real = [truth({ id: "a", label: "Marital status" }), truth({ id: "b", label: "Email", box: box(0.1, 0.4, 0.5, 0.43) })];
  const read = form([field({ id: "p1_a", label: "Marital status" }), field({ id: "p1_b", label: "Email" })]);
  const said = (value: string) => ({ status: "answered", value, quote: "x", via: "chat", respelled: false }) as const;

  it("wants the right value, and a blank where there is no answer", () => {
    expect(scoreInterview(person, real, read, { p1_a: said("single") })).toEqual({ facts: 2, right: 2, wrong: [] });
    const invented = scoreInterview(person, real, read, { p1_a: said("Married"), p1_b: said("maria@example.com") });
    expect(invented.right).toBe(0);
    expect(invented.wrong).toHaveLength(2);
  });
});

describe("fine print score", () => {
  const TRUE = "I certify that everything on this form is true.";
  const BACK = "I understand that I may have to pay the money back if it is not.";
  const label: FinePrintLabel = {
    flags: [
      { page: 1, kind: "swear", quote: TRUE, fields: ["certify"] },
      { page: 1, kind: "pay", quote: BACK, fields: ["certify"] },
    ],
    to_bring: [
      { page: 1, quote: "Bring your lease" },
      { page: 1, quote: "proof of income" },
    ],
    deadlines: [{ page: 1, quote: "Return this form within 10 days." }],
  };
  const flag = (kind: Flag["kind"], quote: string, over: Partial<Flag> = {}): Flag => ({ page: 1, kind, quote, english: "a", translated: "b", fieldId: null, ...over });
  const reminder = (quote: string, page = 1) => ({ page, quote, english: quote, translated: quote });
  const score = (flags: Flag[], rest: Partial<typeof NOTHING> = {}) => scoreFinePrint(label, { ...NOTHING, flags, ...rest }, (id) => id.replace("p1_", ""));

  it("knows when two quotes are about the same words", () => {
    expect(sameWords("within 48 hours", "you must return this form within 48 hours")).toBe(true);
    expect(sameWords(TRUE, `${TRUE} ${BACK}`)).toBe(true);
    expect(sameWords("lease", "Bring your lease")).toBe(true);
    expect(sameWords("أوافق على نشر صور الطالب", "أوافق على نشر صور الطالب في موقع المدرسة.")).toBe(true);
    expect(sameWords(TRUE, BACK)).toBe(false);
    expect(sameWords("on this form", "Return this form within 10 days.")).toBe(true); // Two words in a row are the least.
    expect(sameWords("this", "Do this")).toBe(true);
    expect(sameWords("the", "the bus")).toBe(false);
  });

  it("does not let one flag count for two clauses", () => {
    const both = `${TRUE} ${BACK}`;
    expect(score([flag("swear", both)])).toMatchObject({ clauses: 2, flagged: 1, rightReason: 1, missed: [{ kind: "pay", quote: BACK }], needless: [] });
    expect(score([flag("swear", both), flag("pay", both)])).toMatchObject({ flagged: 2, rightReason: 2, missed: [], needless: [] });
  });

  it("tells a wrong reason, a needless flag and a repetition apart", () => {
    const result = score([flag("duty", BACK), flag("swear", TRUE), flag("swear", TRUE), flag("permission", "First name and last name")]);
    expect(result).toMatchObject({
      flagged: 2,
      rightReason: 1,
      otherReason: [{ quote: BACK, should: "pay", was: "duty" }],
      raised: 4,
      needless: [{ kind: "permission", quote: "First name and last name" }],
    });
  });

  it("notices a flag that stands beside the wrong question or came from another page", () => {
    expect(score([flag("swear", TRUE, { fieldId: "p1_certify" })]).misplaced).toEqual([]);
    expect(score([flag("swear", TRUE, { fieldId: "p1_name" })]).misplaced).toEqual([TRUE]);
    expect(score([flag("swear", TRUE, { page: 2 })])).toMatchObject({ flagged: 0, needless: [{ kind: "swear" }] });
  });

  it("counts each paper and each deadline once", () => {
    const both = "Bring your lease and proof of income.";
    expect(score([], { toBring: [reminder(both), reminder(both)], deadlines: [reminder("within 10 days")] })).toMatchObject({ reminders: 3, remindersFound: 3, remindersNeedless: [] });
    expect(score([], { toBring: [reminder(both), reminder("a photo ID")] })).toMatchObject({
      remindersFound: 1,
      remindersMissed: ["proof of income", "Return this form within 10 days."],
      remindersNeedless: ["a photo ID"],
    });
  });
});

describe("report", () => {
  it("cuts percentages off and never rounds them up", () => {
    expect(percent(2499, 2500)).toBe("99.9%");
    expect(percent(2, 3)).toBe("66.6%");
    expect(percent(29, 100)).toBe("29.0%"); // 0.29 * 1000 is 289.99… in floating point.
    expect(percent(7, 7)).toBe("100.0%");
    expect(percent(0, 0)).toBe("n/a");
  });

  it("counts a form that failed as all its fields missed, and says so", () => {
    const result = {
      date: "2026-12-24",
      rehearsal: false,
      complete: true,
      forms: [],
      interviews: [],
      refusals: [{ file: "receipt.jpg", wanted: "not_a_form", got: "read as a form" }],
      failures: [{ id: "rent-help", fields: 21, code: "model_timeout", detail: "" }],
    };
    expect(headline(result)).toMatchObject({ forms: 1, found: [0, 21], clauses: [0, 0] }); // The film quotes these.
    const report = writeReport(result);
    expect(report).toContain("| Field recall: real fields that were found | 0/21 (0.0%) |");
    expect(report).toContain("**rent-help** failed completely: model_timeout");
    expect(report).toContain("receipt.jpg: should be refused as not_a_form, was read as a form");
  });

  it("says when answers of an earlier run were used", () => {
    const score = scoreForm([truth({ id: "a", label: "City" })], form([field({ id: "a", label: "City" })]), [], { planted: 0, caught: 0 });
    const finePrint = { ...scoreFinePrint({ flags: [], to_bring: [], deadlines: [] }, NOTHING, () => undefined), failedPages: [2], warned: true, grade: null, seconds: 1 };
    const read = (id: string, fromCache: boolean) => ({
      finePrint,
      ...{ id, title: id, kind: "clean_scan" as const, origin: "made" as const, language: "en", pages: 1, turned: false, retries: 0, languageRight: true },
      ...{ aiTextReported: 0, score, planted: [], explanations: { count: 0, failed: 0, grade: null, aboveGrade8: 0 }, secondsToRead: 1, secondsToExplain: 1 },
      ...{ paidPriceUsd: 0, answers: { extract: { "gemini-helium": 1 } }, fromCache },
    });
    const run = { date: "2026-12-24", rehearsal: false, complete: true, interviews: [], refusals: [], failures: [] };
    expect(writeReport({ ...run, forms: [read("one", false), read("two", false)] })).not.toContain("earlier run");
    const report = writeReport({ ...run, forms: [read("one", true), read("two", false)] });
    expect(report).toContain("1 of the 2 forms were scored from model answers that an earlier run had stored.");
    expect(report).toContain("| First reader | Gemini Helium: 2, Gemini 4 Hydrogen: 0, Gemini 3.1 Flash-Lite: 0 |");
    // A scan that failed and a warning without a reason have to be in the list of what went wrong.
    expect(report).toContain("- one: the fine print of page 2 could not be read, and the app says so");
    expect(report).toContain("- two: warned of a scam, but this form is honest");
  });

  it("puts a rehearsal under a heading nobody can mistake for a result", () => {
    const empty = { date: "2026-12-24", complete: true, forms: [], interviews: [], refusals: [], failures: [] };
    expect(writeReport({ ...empty, rehearsal: true })).toMatch(/^# Rehearsal, not a result/);
  });
});

describe("ground truth", () => {
  const labels = loadLabels();

  it("covers the kinds of form the brief asks for", () => {
    const kinds = labels.map((l) => l.kind);
    expect(labels.length).toBeGreaterThanOrEqual(8);
    expect(kinds.filter((k) => k === "clean_scan").length).toBeGreaterThanOrEqual(2);
    expect(kinds.filter((k) => k === "phone_photo").length).toBeGreaterThanOrEqual(2);
    expect(kinds).toContain("pdf_table");
    expect(kinds).toContain("handwritten");
    expect(labels.filter((l) => l.language !== "en").length).toBeGreaterThanOrEqual(2);
  });

  it.each(labels.map((l) => [l.id, l] as const))("%s has a sensible label for every field", (_, label) => {
    const ids = label.fields.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of label.fields) {
      expect(f.page).toBeLessThanOrEqual(label.page_count);
      expect(f.box!.x2).toBeGreaterThan(f.box!.x1);
      expect(f.box!.y2).toBeGreaterThan(f.box!.y1);
      expect(f.option_boxes).toHaveLength(f.options.length);
      expect(f.options.length > 0).toBe(f.type === "choice_one" || f.type === "choice_many");
    }
    // Labels have to be different enough to be told apart, or the score would be a guess.
    const pairs = pairFields(
      label.fields,
      label.fields.map((f) => field({ id: f.id, page: f.page, label: f.label, box: f.box, options: f.options.map((o) => ({ label: o, box: null })) })),
    );
    for (const f of label.fields) expect(pairs.get(f.id)?.id).toBe(f.id);
  });

  it("has fine print labels for every form, with real questions and pages", () => {
    const small = loadFinePrint();
    expect(Object.keys(small)).toEqual(labels.map((l) => l.id));
    for (const { id, fields, page_count: pages } of labels) {
      const { flags, to_bring: bring, deadlines } = small[id]!;
      for (const item of [...flags, ...bring, ...deadlines]) expect(item.page, id).toBeLessThanOrEqual(pages);
      for (const { page, fields: own } of flags) for (const one of own) expect(fields.some((f) => f.id === one && f.page === page), `${id} ${one}`).toBe(true);
    }
  });

  it("keeps every tick target as small as the printed box, or a cross beside it would count as a hit", () => {
    for (const label of labels) {
      for (const f of label.fields) {
        for (const b of f.type === "checkbox" ? [f.box!] : f.option_boxes) {
          // 4 mm on a letter-size page. The largest printed box is 3.6 mm wide.
          expect(Math.max(b!.x2 - b!.x1, b!.y2 - b!.y1), `${label.id} ${f.id}`).toBeLessThan(4 / 215.9);
        }
      }
    }
  });

  it("has the true outline of every space on the slanted photos, inside its box", () => {
    for (const label of labels.filter((l) => l.kind === "phone_photo")) {
      for (const f of label.fields) {
        expect(f.outline).toHaveLength(4);
        expect(f.option_outlines).toHaveLength(f.options.length);
        for (const { x, y } of f.outline!) {
          expect(x).toBeGreaterThanOrEqual(f.box!.x1 - 0.0005);
          expect(x).toBeLessThanOrEqual(f.box!.x2 + 0.0005);
          expect(y).toBeGreaterThanOrEqual(f.box!.y1 - 0.0005);
          expect(y).toBeLessThanOrEqual(f.box!.y2 + 0.0005);
        }
      }
    }
  });

  it("only gives the made-up people facts for fields that exist and that they may answer", () => {
    for (const person of PEOPLE) {
      const { fields } = labels.find((l) => l.id === person.form)!;
      const theirs = fields
        .filter((f) => f.filled_by === "person" && f.type !== "signature" && !f.consent && f.value === null)
        .map((f) => f.id);
      expect(Object.keys(person.facts).sort()).toEqual(theirs.sort());
      for (const fact of Object.values(person.facts)) for (const id of fact.covers ?? []) expect(theirs).toContain(id);
    }
  });
});
