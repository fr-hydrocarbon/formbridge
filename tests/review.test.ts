import { describe, expect, it } from "vitest";
import { addMissed, issueOf, keepFirst, removeField, takeSecond } from "@/lib/form/review";
import type { FormField } from "@/lib/form/schema";
import { seedAnswers } from "@/lib/form/state";
import { field, form } from "./helpers/forms";

type Check = NonNullable<FormField["check"]>;
const checked = (check: Partial<Check>): Check => ({
  verdict: "disagree",
  seenLabel: null,
  seenValue: null,
  reason: "",
  differsIn: "other" as never,
  ...check,
});
const at = (y: number) => ({ x1: 0.1, y1: y, x2: 0.5, y2: y + 0.02 });

describe("review decisions", () => {
  const label = field({
    id: "a",
    label: "Policy number",
    check: checked({ differsIn: "label", seenLabel: "Group number" }),
  });
  const value = field({
    id: "b",
    existingValue: "4471",
    check: checked({ differsIn: "existing_value", seenValue: "4477" }),
  });

  it("names what there is to decide", () => {
    expect(issueOf(field({ id: "x" }))).toBeNull();
    expect(issueOf(label)).toBe("label");
    expect(issueOf(value)).toBe("value");
    expect(issueOf(field({ id: "x", check: checked({ differsIn: "label" }) }))).toBe("other");
    expect(issueOf(field({ id: "x", check: checked({ differsIn: "not_on_page" }) }))).toBe("not_on_page");
    expect(issueOf(field({ id: "x", check: checked({ verdict: "unreadable" }) }))).toBe("unreadable");
    expect(issueOf(field({ id: "x", check: checked({ verdict: "not_checked" }) }))).toBeNull();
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
});
