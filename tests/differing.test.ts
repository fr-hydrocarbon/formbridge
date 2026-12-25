import { describe, expect, it } from "vitest";
import { displayPair } from "@/lib/form/mask";
import { markDifferences, type Piece } from "@/lib/form/differing";
import { field } from "./helpers/forms";

/** The marked parts in [brackets]. */
const shown = (pieces: readonly Piece[]) => pieces.map(({ text, differs }) => (differs ? `[${text}]` : text)).join("");
const marked = (first: string, second: string) => markDifferences(first, second).map(shown);

describe("where two readings differ", () => {
  it("is the digit that somebody wrote over", () => {
    expect(marked("40071836", "400717836")).toEqual(["40071836", "40071[7]836"]);
    expect(marked("40071836", "40074836")).toEqual(["4007[1]836", "4007[4]836"]);
    expect(marked("01/09/2027", "01/04/2027")).toEqual(["01/0[9]/2027", "01/0[4]/2027"]);
    expect(marked("Apt 7", "Apt 1")).toEqual(["Apt [7]", "Apt [1]"]);
  });

  it("is found between hidden digits too", () => {
    const [first, second] = displayPair(field({ id: "x", type: "id_number" }), "XK 4477 9920", "XK 4471 9920");
    expect(marked(first!, second!)).toEqual(["•• •••[7] 9920", "•• •••[1] 9920"]);
  });

  it("is a few letters of a word, or the whole word if it is another one", () => {
    expect(marked("Rosa Delgado Quispe", "Rosa Delgado Quispo")).toEqual(["Rosa Delgado Quisp[e]", "Rosa Delgado Quisp[o]"]);
    expect(marked("Date of birth", "Date of marriage")).toEqual(["Date of [birth]", "Date of [marriage]"]);
  });

  it("is everything that only one of them has, in one piece", () => {
    expect(marked("First name *", "First name * (if different from above)")).toEqual(["First name *", "First name * [(if different from above)]"]);
    expect(marked("Female · Male", "Female · Male · Other")).toEqual(["Female · Male", "Female · Male · [Other]"]);
  });

  it("is a whole word where letters lean on each other", () => {
    expect(marked("اسم الطالب", "اسم الطالبة")).toEqual(["اسم [الطالب]", "اسم [الطالبة]"]);
    expect(marked("जन्म की तारीख", "जन्म का तारीख")).toEqual(["जन्म [की] तारीख", "जन्म [का] तारीख"]);
  });

  it("does not count capital letters, and does not tear an accent off its letter", () => {
    expect(marked("phone 12", "Phone 13")).toEqual(["phone 1[2]", "Phone 1[3]"]);
    expect(marked("Nun\u0303ez", "Nunez")).toEqual(["Nu[n\u0303]ez", "Nu[n]ez"]);
  });

  it("is not marked if they have nothing in common", () => {
    expect(marked("Gresham", "Portland")).toEqual(["Gresham", "Portland"]);
    expect(marked("", "X")).toEqual(["", "X"]);
  });

  it("never changes what was read", () => {
    const readings = ["", " ", "40071836", "400717836", "•• •••7 9920", "560  Quarry Road ", "الاسم الكامل", "两个 选项", "a · b", "Straße 5", "👍🏽 ok"];
    for (const first of readings) {
      for (const second of readings) {
        const together = markDifferences(first, second).map((pieces) => pieces.map((p) => p.text).join(""));
        expect(together).toEqual([first, second]);
      }
    }
  });
});
