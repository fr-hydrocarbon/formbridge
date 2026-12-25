import { describe, expect, it } from "vitest";
import { addMissed, hasSecondReading, issueOf, keepFirst, openDecisions, removeField, reopen, settledDecisions, takeSecond } from "@/lib/form/review";
import type { FormField } from "@/lib/form/schema";
import { seedAnswers } from "@/lib/form/state";
import { field, form } from "./helpers/forms";

type Check = NonNullable<FormField["check"]>;
const checked = (check: Partial<Check>): Check => ({
  verdict: "disagree",
  differences: [],
  seenLabel: null,
  seenValue: null,
  seenOptions: [],
  reason: "",
  ...check,
});
const at = (y: number) => ({ x1: 0.1, y1: y, x2: 0.5, y2: y + 0.02 });

describe("review decisions", () => {
  const label = field({
    id: "a",
    label: "Policy number",
    check: checked({ differences: ["label"], seenLabel: "Group number" }),
  });
  const value = field({
    id: "b",
    existingValue: "4471",
    check: checked({ differences: ["existing_value"], seenValue: "4477" }),
  });

  it("names what there is to decide", () => {
    expect(issueOf(field({ id: "x" }))).toBeNull();
    expect(issueOf(label)).toBe("label");
    expect(issueOf(value)).toBe("existing_value");
    expect(issueOf(field({ id: "x", check: checked({ differences: ["not_on_page"] }) }))).toBe("not_on_page");
    expect(issueOf(field({ id: "x", check: checked({ verdict: "unreadable" }) }))).toBe("unreadable");
    expect(issueOf(field({ id: "x", check: checked({ verdict: "not_checked" }) }))).toBeNull();
  });

  it("offers a second reading only if there is one", () => {
    expect([label, value].map(hasSecondReading)).toEqual([true, true]);
    const without = [checked({ differences: ["label"] }), checked({ differences: ["type"] }), checked({ differences: ["options"], seenOptions: ["Yes"] })];
    for (const check of without) {
      const f = field({ id: "x", check });
      expect(hasSecondReading(f)).toBe(false);
      expect(takeSecond(form([f]), "x").fields[0]).toEqual(f);
    }
  });

  it("settles one difference after the other, and drops none", () => {
    const box = at(0.1);
    const start = form([
      field({
        id: "c",
        type: "choice_one",
        options: [{ label: "Phone", box }, { label: "Email", box }],
        check: checked({ differences: ["options", "filled_by", "required"], seenOptions: ["phone", "Email", "Mail"] }),
      }),
    ]);
    const first = takeSecond(start, "c");
    expect(first.fields[0]!.options).toEqual([{ label: "phone", box }, { label: "Email", box }, { label: "Mail", box: null }]);
    expect(issueOf(first.fields[0]!)).toBe("filled_by");
    const second = keepFirst(first, "c");
    expect(second.fields[0]).toMatchObject({ filledBy: "person", check: { verdict: "disagree", differences: ["required"] } });
    expect(takeSecond(second, "c").fields[0]).toMatchObject({ required: true, check: { verdict: "decided", differences: [] } });
  });

  it("asks once when the readers differ in the same way about a whole part of the form", () => {
    const differs = (id: string, over: Partial<FormField> = {}) =>
      field({ id, section: "Section B: To be completed by employer", check: checked({ differences: ["filled_by"] }), ...over });
    const start = form([
      differs("b1", { filledBy: "someone_else" }),
      label,
      differs("b2", { filledBy: "someone_else" }),
      differs("b3", { filledBy: "person" }), // The other way round, so it is another question.
      differs("c1", { section: "Section C", filledBy: "someone_else" }),
      field({ id: "fine" }),
    ]);
    const open = openDecisions(start).map((group) => group.map((f) => f.id));
    expect(open).toEqual([["b1", "b2"], [label.id], ["b3"], ["c1"]]);
    const after = takeSecond(start, "b1", "b2");
    expect(after.fields.filter((f) => f.check?.verdict === "decided").map((f) => [f.id, f.filledBy])).toEqual([["b1", "person"], ["b2", "person"]]);
  });

  it("applies exactly what the person chose", () => {
    const start = form([label, value]);
    expect(keepFirst(start, "a").fields[0]).toMatchObject({ label: "Policy number", check: { verdict: "decided" } });
    expect(takeSecond(start, "a").fields[0]).toMatchObject({ label: "Group number", check: { verdict: "decided" } });
    expect(takeSecond(start, "b").fields[1]).toMatchObject({ existingValue: "4477", check: { verdict: "decided" } });
    expect(removeField(start, "a").fields.map((f) => f.id)).toEqual(["b"]);
    expect(start.fields).toEqual([label, value]);
  });

  it("uses disputed handwriting only after a person has decided", () => {
    const start = form([value]);
    expect(seedAnswers(start)).toEqual({});
    expect(seedAnswers(keepFirst(start, "b"))).toMatchObject({ b: { value: "4471" } });
    expect(seedAnswers(takeSecond(start, "b"))).toMatchObject({ b: { value: "4477" } });
  });

  it("adds a missed field in its place on the page", () => {
    const start = form([
      field({ id: "one", box: at(0.1) }),
      field({ id: "two", box: at(0.5) }),
      field({ id: "next_page", page: 2, box: at(0.1) }),
    ]);
    const missed = (box: FormField["box"]) => field({ id: "m", source: "second_reader", box, check: checked({}) });
    expect(addMissed(start, missed(at(0.3))).fields.map((f) => f.id)).toEqual(["one", "m", "two", "next_page"]);
    expect(addMissed(start, missed(null)).fields.map((f) => f.id)).toEqual(["one", "two", "m", "next_page"]);
    expect(addMissed(start, missed(at(0.01))).fields[0]!.id).toBe("m");
  });

  describe("after a decision", () => {
    const fine = field({ id: "fine", box: at(0.05) });
    const last = field({ id: "last", box: at(0.9) });
    const extra = field({ id: "m", source: "second_reader", box: at(0.3), check: checked({ differences: ["not_on_page"] }) });
    const read = { form: form([fine, label, value, last]), missed: [extra] };
    const ids = (reading: { form: { fields: readonly FormField[] } }) => reading.form.fields.map((f) => f.id);
    const made = (now: Parameters<typeof settledDecisions>[1]) => settledDecisions(read, now).map((s) => [s.before[0].id, s.now?.id ?? null]);

    it("knows what was decided, also about questions that are gone or new", () => {
      expect(made(read)).toEqual([]);
      expect(made({ form: takeSecond(read.form, "b"), missed: [extra] })).toEqual([["b", "b"]]);
      expect(made({ form: removeField(read.form, "a"), missed: [] })).toEqual([["a", null], ["m", null]]);
      expect(made({ form: addMissed(read.form, extra), missed: [] })).toEqual([["m", "m"]]);
    });

    it("does not call a question decided while something about it is open", () => {
      const twice = field({ id: "t", check: checked({ differences: ["filled_by", "required"] }) });
      const start = { form: form([twice]), missed: [] };
      const once = { ...start, form: keepFirst(start.form, "t") };
      expect(settledDecisions(start, once)).toEqual([]);
      expect(settledDecisions(start, { ...start, form: keepFirst(once.form, "t") })).toHaveLength(1);
      expect(reopen(start, { ...start, form: takeSecond(once.form, "t") }, ["t"])).toEqual(start);
    });

    it("takes any decision back, and leaves the others alone", () => {
      const all = { form: addMissed(removeField(takeSecond(read.form, "b"), "a"), extra), missed: [] };
      expect(ids(all)).toEqual(["fine", "b", "last", "m"].sort((x, y) => ids(all).indexOf(x) - ids(all).indexOf(y)));
      const withA = reopen(read, all, ["a"]);
      expect(ids(withA).filter((id) => id !== "m")).toEqual(["fine", "a", "b", "last"]);
      expect(withA.form.fields.find((f) => f.id === "a")).toEqual(label);
      expect(withA.form.fields.find((f) => f.id === "b")).toMatchObject({ existingValue: "4477", check: { verdict: "decided" } });
      expect(withA.missed).toEqual([]);
      const withM = reopen(read, withA, ["m"]);
      expect(ids(withM)).toEqual(["fine", "a", "b", "last"]);
      expect(withM.missed).toEqual([extra]);
      expect(reopen(read, withM, ["b"])).toEqual(read);
    });

    it("gives back a question that was removed at the end of the form", () => {
      const end = { form: form([fine, label]), missed: [] };
      expect(reopen(end, { ...end, form: removeField(end.form, "a") }, ["a"])).toEqual(end);
    });
  });
});
