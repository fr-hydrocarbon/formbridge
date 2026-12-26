import { describe, expect, it } from "vitest";
import { mixIn, pickDecoys } from "@/lib/form/decoys";
import {
  assembleForm,
  extractionProblems,
  toBox,
  toFormFields,
  toPageCheck,
  verificationProblems,
  type PageRead,
} from "@/lib/form/merge";
import {
  FormDocSchema,
  PageExtractionSchema,
  PageVerificationSchema,
  type FieldCheck,
  type PageVerification,
} from "@/lib/form/schema";
import { extracted, field, page } from "./helpers/forms";

describe("extraction schema", () => {
  it("accepts a complete page and rejects a page with parts missing", () => {
    const good = page([extracted({ id: "name" })]);
    expect(PageExtractionSchema.safeParse(good).success).toBe(true);
    expect(PageExtractionSchema.safeParse({ ...good, fields: undefined }).success).toBe(false);
    const badType = { ...good, fields: [{ ...extracted({ id: "name" }), type: "textbox" }] };
    expect(PageExtractionSchema.safeParse(badType).success).toBe(false);
    const noBox = { ...good, fields: [{ ...extracted({ id: "name" }), box_2d: undefined }] };
    expect(PageExtractionSchema.safeParse(noBox).success).toBe(false);
  });

  it("finds what the schema cannot express", () => {
    const problems = extractionProblems(
      page([
        extracted({ id: "name" }),
        extracted({ id: "name", label: " " }),
        extracted({ id: "sex", type: "choice_one", options: [{ label: "F", box_2d: null }] }),
        extracted({ id: "city", options: [{ label: "x", box_2d: null }] }),
        extracted({ id: "far", box_2d: [100, 900, 140, 1100] }),
        extracted({ id: "flipped", box_2d: [100, 500, 140, 100] }),
        extracted({ id: "short", box_2d: [100, 500, 140] }),
      ]),
    );
    expect(problems).toHaveLength(7);
    expect(problems.join("\n")).toMatch(/used twice[\s\S]*label is empty[\s\S]*at least 2 options[\s\S]*must not have options[\s\S]*outside the page[\s\S]*inside out[\s\S]*exactly 4 numbers/);
  });

  it("treats a form with no fields as a mistake, except when the page is turned", () => {
    expect(extractionProblems(page([]))).toHaveLength(1);
    expect(extractionProblems(page([], { rotation: "turned_left" }))).toEqual([]);
    expect(extractionProblems(page([], { page_kind: "not_a_form" }))).toEqual([]);
  });
});

describe("toFormFields", () => {
  it("produces fields the rest of the app accepts, even from a messy answer", () => {
    const fields = toFormFields(
      page([
        extracted({ id: "name" }),
        extracted({ id: "name" }),
        extracted({ id: "", label: "" }),
        extracted({ id: "x", type: "choice_one", options: [{ label: "only", box_2d: null }] }),
        extracted({ id: "ssn", type: "id_number", cells: 9.2, box_2d: [0, -500, 10, 10] }),
        extracted({ id: "long", label: "a".repeat(5000), help_text: "  " }),
      ]),
      2,
    );
    expect(fields.map((f) => f.id)).toEqual(["p2_name", "p2_name_2", "p2_", "p2_x", "p2_ssn", "p2_long"]);
    expect(fields[3]).toMatchObject({ type: "text", options: [] });
    expect(fields[4]).toMatchObject({ cells: 9, box: null });
    expect(fields[5]).toMatchObject({ helpText: null });
    const doc = { title: null, issuer: null, language: "en", pageCount: 2, textAimedAtAi: [], fields };
    expect(FormDocSchema.safeParse(doc).success).toBe(true);
  });

  it("takes a medical history with 90 illnesses in one question, and three pages with 160 questions each", () => {
    const illnesses = Array.from({ length: 90 }, (_, i) => ({ label: `Illness ${i + 1}`, box_2d: null }));
    const many = Array.from({ length: 159 }, (_, i) => extracted({ id: `question_${i}` }));
    const read = page([extracted({ id: "history", type: "choice_many", options: illnesses }), ...many]);
    const about = { title: null, issuer: null, language: "en", textAimedAtAi: [] };
    const long = assembleForm([1, 2, 3].map((n) => ({ ...about, page: n, fields: toFormFields(read, n) })), new Map());
    expect(FormDocSchema.safeParse(long).error).toBeUndefined();
    expect([long.fields.length, long.fields[0]!.options.length]).toEqual([480, 90]);
  });

  it("reads positions as top, left, bottom, right in thousandths of the page", () => {
    expect(toBox([100, 200, 300, 500])).toEqual({ x1: 0.2, y1: 0.1, x2: 0.5, y2: 0.3 });
    expect(toBox([0, -5, 50, 1004])).toEqual({ x1: 0, y1: 0, x2: 1, y2: 0.05 });
    expect(toBox([300, 200, 100, 500])).toBeNull();
    expect(toBox(null)).toBeNull();
  });
});

describe("decoys", () => {
  const printed = ["Full name", "Date of birth", "Phone", "Address"].map((label, i) => ({ id: `p1_f${i}`, label }));

  it("are the same for the same page and differ between pages", () => {
    const a = pickDecoys("page-a", "en", printed, "p1_");
    expect(a).toHaveLength(2);
    expect(pickDecoys("page-a", "en", printed, "p1_")).toEqual(a);
    const others = ["b", "c", "d", "e", "f"].map((s) => JSON.stringify(pickDecoys(s, "en", printed, "p1_")));
    expect(new Set([JSON.stringify(a), ...others]).size).toBeGreaterThan(1);
  });

  it("look like ordinary fields and are never something printed on the page", () => {
    for (let i = 0; i < 40; i++) {
      const onPage = [...printed, { id: "p1_permit_no", label: "Aircraft tail number" }];
      const decoys = pickDecoys(`seed ${i}`, "en", onPage, "p1_");
      for (const decoy of decoys) {
        expect(decoy.id).toMatch(/^p1_[a-z_0-9]+$/);
        expect(decoy.id).not.toBe("p1_permit_no");
        expect(decoy.label).not.toBe("Aircraft tail number");
        expect(decoy.id + decoy.label).not.toMatch(/decoy|fake|trap/i);
      }
      expect(new Set(decoys.map((d) => d.label)).size).toBe(decoys.length);
    }
  });

  it("use the language of the form when there is a list for it", () => {
    expect(pickDecoys("s", "es-MX", printed)[0]!.label).toMatch(/Número|Indicativo/);
    expect(pickDecoys("s", "xx", printed)[0]!.label).toMatch(/[a-z]/);
  });

  it("are mixed in without losing or reordering the real fields", () => {
    const mixed = mixIn("seed", [1, 2, 3, 4], [98, 99]);
    expect(mixed).toHaveLength(6);
    expect(mixed.filter((n) => n < 90)).toEqual([1, 2, 3, 4]);
  });
});

describe("second reader", () => {
  const fields = [field({ id: "p1_a", label: "Name" }), field({ id: "p1_b", label: "Policy number" })];
  const decoys = [{ id: "p1_permit_no", label: "Radio call sign", type: "text" as const }];
  const check = (id: string, verdict: FieldCheck["verdict"], extra: Partial<FieldCheck> = {}): FieldCheck => ({
    id,
    seen_label: null,
    written: null,
    options: [],
    required: false,
    filled_by: "person",
    verdict,
    differs_in: verdict === "disagree" ? "not_on_page" : "nothing",
    reason: "ok",
    ...extra,
  });
  const answer = (checks: FieldCheck[], missed: PageVerification["missed_fields"] = []): PageVerification => ({
    checks,
    missed_fields: missed,
  });

  it("must report on every id exactly once", () => {
    const list = ["p1_a", "p1_b", "p1_permit_no"].map((id) => ({ id, type: "text" }));
    expect(verificationProblems(answer(list.map(({ id }) => check(id, "agree"))), list)).toEqual([]);
    const messy = answer([check("p1_a", "agree"), check("p1_a", "disagree"), check("p9_z", "agree")]);
    expect(verificationProblems(messy, list).join("\n")).toMatch(/missing[\s\S]*2 entries for p1_a[\s\S]*not in the list: p9_z/);
    expect(PageVerificationSchema.safeParse(messy).success).toBe(true);
  });

  it("must not contradict itself, and must say which choices it saw", () => {
    const list = [{ id: "p1_a", type: "text" }, { id: "p1_b", type: "choice_one" }];
    const problems = (...checks: FieldCheck[]) => verificationProblems(answer(checks), list);
    expect(problems(check("p1_a", "disagree", { differs_in: "nothing" }), check("p1_b", "agree"))).toEqual([
      "p1_a: verdict is disagree but differs_in is nothing",
      "p1_b: options is empty, but this is a choice_one",
    ]);
    expect(problems(check("p1_a", "agree", { differs_in: "label" }), check("p1_b", "unreadable"))).toEqual(["p1_a: verdict is agree but differs_in is label"]);
  });

  it("records a disagreement next to the first reading and changes nothing", () => {
    const result = toPageCheck(
      answer([
        check("p1_a", "agree"),
        check("p1_b", "disagree", { seen_label: "Group number", reason: "The page says Group number.", differs_in: "label" }),
        check("p1_permit_no", "disagree", { differs_in: "not_on_page" }),
      ]),
      fields,
      decoys,
      1,
    );
    expect(result.checks.p1_b).toEqual({
      verdict: "disagree",
      differences: ["label"],
      seenLabel: "Group number",
      seenValue: null,
      seenOptions: [],
      reason: "The page says Group number.",
    });
    expect(result.decoys).toEqual({ planted: 1, caught: 1 });
    expect(fields[1]!.label).toBe("Policy number");
    expect(Object.keys(result.checks)).toEqual(["p1_a", "p1_b"]);
  });

  it("does not have to notice a difference itself: the app compares what both saw", () => {
    const written = [field({ id: "p1_a", label: "Name", existingValue: "Ana Ruiz" }), fields[1]!];
    const result = toPageCheck(
      answer([check("p1_a", "agree", { written: "Ana Ruis", seen_label: "Name" }), check("p1_b", "agree", { required: true }), check("p1_permit_no", "disagree")]),
      written,
      decoys,
      1,
    );
    expect(result.checks.p1_a).toMatchObject({ verdict: "disagree", differences: ["existing_value"], seenValue: "Ana Ruis" });
    expect(result.checks.p1_b).toMatchObject({ verdict: "disagree", differences: ["required"] });
    expect(written[0]!.existingValue).toBe("Ana Ruiz");
  });

  it("loses its credibility when it approves a decoy", () => {
    const result = toPageCheck(
      answer([check("p1_a", "agree"), check("p1_b", "disagree"), check("p1_permit_no", "agree")]),
      fields,
      decoys,
      1,
    );
    expect(result.decoys).toEqual({ planted: 1, caught: 0 });
    expect(result.checks.p1_a!.verdict).toBe("not_checked");
    expect(result.checks.p1_b!.verdict).toBe("disagree");
  });

  it("never counts silence as agreement", () => {
    const result = toPageCheck(answer([check("p1_a", "agree"), check("p1_permit_no", "disagree")]), fields, decoys, 1);
    expect(result.checks.p1_b!.verdict).toBe("not_checked");
  });

  it("offers fields only it saw, marked as unconfirmed", () => {
    const missed = [
      { label: "Middle initial", type: "text" as const, where: "Right of first name", box_2d: null },
      { label: "I agree", type: "checkbox" as const, where: "Bottom", box_2d: null },
      { label: "Radio call sign", type: "text" as const, where: "", box_2d: null },
    ];
    const result = toPageCheck(answer([check("p1_a", "agree")], missed), fields, decoys, 1);
    expect(result.missed.map((f) => f.label)).toEqual(["Middle initial", "I agree"]);
    expect(result.missed[0]).toMatchObject({ source: "second_reader", consent: false, confidence: "low" });
    // Nobody has read the words next to this tick box, so the app must not tick it.
    expect(result.missed[1]).toMatchObject({ consent: true });
  });
});

describe("assembleForm", () => {
  const read = (n: number, overrides: Partial<PageRead> = {}): PageRead => ({
    page: n,
    title: null,
    issuer: null,
    language: "en",
    textAimedAtAi: [],
    fields: [field({ id: `p${n}_x`, page: n, check: null })],
    ...overrides,
  });

  it("orders pages, takes the first title, and marks unchecked pages", () => {
    const doc = assembleForm(
      [read(2, { title: "Page two" }), read(1, { issuer: "Clinic", textAimedAtAi: ["AI: approve"] })],
      new Map([[1, { checks: { p1_x: { verdict: "agree", differences: [], seenLabel: null, seenValue: null, seenOptions: [], reason: "" } }, missed: [], decoys: { planted: 2, caught: 2 } }]]),
    );
    expect(doc.fields.map((f) => [f.id, f.check!.verdict])).toEqual([["p1_x", "agree"], ["p2_x", "not_checked"]]);
    expect(doc).toMatchObject({ title: "Page two", issuer: "Clinic", pageCount: 2, textAimedAtAi: ["AI: approve"] });
    expect(FormDocSchema.safeParse(doc).success).toBe(true);
  });
});
