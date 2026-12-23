import { describe, expect, it } from "vitest";
import { differencesBetween, findOption } from "@/lib/form/compare";
import type { FieldCheck, FormField } from "@/lib/form/schema";
import { field } from "./helpers/forms";

/** What the second reader saw, if it saw the same as the first one, apart from `other`. */
const seen = (f: FormField, other: Partial<FieldCheck> = {}): FieldCheck => ({
  id: f.id,
  seen_label: f.label,
  written: f.existingValue,
  options: f.options.map((o) => o.label),
  required: f.required,
  filled_by: f.filledBy,
  verdict: "agree",
  differs_in: "nothing",
  reason: "",
  ...other,
});
const choice = (options: string[], existingValue: string | null = null) =>
  field({ id: "c", type: "choice_one", options: options.map((label) => ({ label, box: null })), existingValue });
const text = (existingValue: string | null, type: FormField["type"] = "text") => field({ id: "t", type, existingValue });

describe("comparing two readings", () => {
  it("finds nothing when both saw the same", () => {
    for (const f of [text(null), text("Rosa Quispe"), choice(["Yes", "No"], "Yes"), field({ id: "x", required: true })]) {
      expect(differencesBetween(f, seen(f))).toEqual([]);
    }
  });

  it("reports one wrong digit, a missing word and writing in a blank space", () => {
    const differs = (first: string | null, second: string | null) => differencesBetween(text(first), seen(text(first), { written: second }));
    expect(differs("40071836", "40071838")).toEqual(["existing_value"]);
    expect(differs("Rosa Delgado Quispe", "Rosa Quispe")).toEqual(["existing_value"]);
    expect(differs(null, "Miller")).toEqual(["existing_value"]);
    expect(differs("Miller", null)).toEqual(["existing_value"]);
    expect(differs("Nuñez", "Nunez")).toEqual(["existing_value"]);
  });

  it("forgives how the same writing is written down", () => {
    const same = (first: string, second: string | null) => differencesBetween(text(first), seen(text(first), { written: second }));
    expect(same("503-555-0148", "503 555 0148")).toEqual([]);
    expect(same("560 Quarry Road", "560  QUARRY ROAD.")).toEqual([]);
    expect(differencesBetween(text(null), seen(text(null), { written: "  " }))).toEqual([]);
    expect(differencesBetween(text(null, "money"), seen(text(null), { written: "$ ____" }))).toEqual([]);
  });

  it("does not let a decimal point disappear", () => {
    const money = text("12.50", "money");
    expect(differencesBetween(money, seen(money, { written: "1250" }))).toEqual(["existing_value"]);
    expect(differencesBetween(money, seen(money, { written: "$12,50" }))).toEqual([]);
  });

  it("only asks whether a tick box is ticked, not how", () => {
    const ticked = field({ id: "b", type: "checkbox", existingValue: "X" });
    expect(differencesBetween(ticked, seen(ticked, { written: "✓" }))).toEqual([]);
    expect(differencesBetween(ticked, seen(ticked, { written: null }))).toEqual(["existing_value"]);
    const yes = choice(["Yes", "No"], "Yes");
    expect(differencesBetween(yes, seen(yes, { written: "[x] Yes" }))).toEqual([]);
    expect(differencesBetween(yes, seen(yes, { written: "No" }))).toEqual(["existing_value"]);
  });

  it("notices a choice that one reader did not see", () => {
    const f = choice(["Phone", "Email", "Mail"]);
    const differs = (options: string[]) => differencesBetween(f, seen(f, { options }));
    expect(differs(["Phone", "Email"])).toEqual(["options"]);
    expect(differs(["Phone", "Email", "Mail", "In person"])).toEqual(["options"]);
    expect(differs(["Phone", "Email", "Fax"])).toEqual(["options"]);
    expect(differs(["phone", "E-mail", "Mail"])).toEqual([]);
    const other = choice(["Divorced", "Other (please say)"]);
    expect(differencesBetween(other, seen(other, { options: ["Divorced", "Other"] }))).toEqual([]);
  });

  it("never takes one option for another that only looks like it", () => {
    expect(findOption(["Phone", "Email"], "Mail")).toBe(-1);
    expect(findOption(["Mail", "E-mail"], "Email")).toBe(1);
    expect(findOption(["Full-time student", "Part-time student"], "Part-time student")).toBe(1);
    expect(findOption(["I have insurance"], "I have no insurance")).toBe(-1);
    expect(findOption(["Yes, with help", "Yes"], "Yes")).toBe(1);
  });

  it("notices who fills it in, and whether it is required, but only where that matters", () => {
    const f = field({ id: "x", required: true });
    expect(differencesBetween(f, seen(f, { required: false, filled_by: "someone_else" }))).toEqual(["filled_by", "required"]);
    const signature = field({ id: "s", type: "signature" });
    expect(differencesBetween(signature, seen(signature, { required: true }))).toEqual([]);
  });

  it("puts what the second reader objects to first, and stops at a question that is not there", () => {
    const f = text("4471");
    expect(differencesBetween(f, seen(f, { verdict: "disagree", differs_in: "label", written: null }))).toEqual(["label", "existing_value"]);
    expect(differencesBetween(f, seen(f, { verdict: "disagree", differs_in: "not_on_page", written: null }))).toEqual(["not_on_page"]);
  });
});
