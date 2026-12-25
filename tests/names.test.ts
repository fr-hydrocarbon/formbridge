import { describe, expect, it } from "vitest";
import { namesOf, partsToName } from "@/lib/form/names";
import { field } from "./helpers/forms";

const old = field({ id: "old_zip", label: "ZIP code", section: "Old address" });
const next = field({ id: "new_zip", label: "ZIP code *", section: "New address:" });

describe("the name of a question", () => {
  it("says which part of the form is meant if two labels are alike", () => {
    const city = field({ id: "city", label: "City", section: "New address" });
    expect([old, next, city].map(namesOf([old, next, city]))).toEqual(["Old address: ZIP code", "New address: ZIP code *", "City"]);
  });

  it("is only the label if the part would not help", () => {
    const again = field({ id: "again", label: "ZIP code", section: "Old address" });
    expect([old, again].map(namesOf([old, again]))).toEqual(["ZIP code", "ZIP code"]);
    const nowhere = field({ id: "nowhere", label: "ZIP code" });
    expect([old, nowhere].map(namesOf([old, nowhere]))).toEqual(["Old address: ZIP code", "ZIP code"]);
  });

  it("does not repeat a heading that is a whole paragraph", () => {
    const long = field({ id: "long", label: "ZIP code", section: "Tell us about every place where you have lived in the last five years, the newest first" });
    expect(partsToName([old, long]).get("long")).toBe("Tell us about every place where you have lived in the last…");
  });
});
