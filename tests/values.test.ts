import { describe, expect, it } from "vitest";
import { displayPair, displayValue, isIdLike, maskNumbersInText, maskValue } from "@/lib/form/mask";
import type { FieldType } from "@/lib/form/schema";
import { chosenOptions, normalizeValue, textForPaper } from "@/lib/form/values";
import { field } from "./helpers/forms";

const value = (type: FieldType, raw: string, options: string[] = []) => {
  const result = normalizeValue(
    field({ id: "x", type, options: options.map((label) => ({ label, box: null })) }),
    raw,
  );
  return result.ok ? result.value : null;
};

describe("normalizeValue", () => {
  it("accepts only real calendar dates", () => {
    expect(value("date", "1988-05-03")).toBe("1988-05-03");
    expect(value("date", "2024-02-29")).toBe("2024-02-29");
    expect(value("date", "2023-02-29")).toBeNull();
    expect(value("date", "1988-13-01")).toBeNull();
    expect(value("date", "05/03/1988")).toBeNull();
    expect(value("date", "0088-05-03")).toBeNull();
    expect(value("date", "2027-04")).toBe("2027-04");
  });

  it("reads both ways of writing thousands and decimals", () => {
    expect(value("money", "$1,200.50")).toBe("1200.50");
    expect(value("money", "1.200,50 €")).toBe("1200.50");
    expect(value("money", "1,200")).toBe("1200");
    expect(value("number", "٣")).toBe("3");
    expect(value("number", "007")).toBe("7");
    expect(value("number", "three")).toBeNull();
  });

  it("matches a choice to the printed option and refuses anything else", () => {
    const options = ["Single", "Married", "Widowed"];
    expect(value("choice_one", "single", options)).toBe("Single");
    expect(value("choice_one", "Soltera", options)).toBeNull();
    expect(value("choice_many", "Married | single", options)).toBe("Single | Married"); // As printed.
    expect(value("choice_many", "Married | Other", options)).toBeNull();
  });

  it("checks email, phone and tick boxes", () => {
    expect(value("email", "ana@example.com")).toBe("ana@example.com");
    expect(value("email", "ana@example")).toBeNull();
    expect(value("phone", "+880 1712-345678")).toBe("+880 1712-345678");
    expect(value("phone", "123")).toBeNull();
    expect(value("checkbox", "Yes")).toBe("yes");
    expect(value("checkbox", "maybe")).toBeNull();
  });

  it("wants the digits of an ID number, not a sentence about it", () => {
    expect(value("id_number", "٩٠٠ ٥٥ ٠١٢٣")).toBe("900 55 0123");
    expect(value("id_number", "XK 4471 9920")).toBe("XK 4471 9920");
    expect(value("id_number", "same as above")).toBeNull();
    expect(value("id_number", "نفس الرقم، أنا الموظف")).toBeNull();
  });

  it("never produces a signature", () => {
    expect(value("signature", "Maria Lopez")).toBeNull();
  });

  it("refuses empty values for every type", () => {
    for (const type of ["text", "date", "number", "choice_one", "address"] as const) {
      expect(value(type, "   ", ["A", "B"])).toBeNull();
    }
  });
});

describe("textForPaper", () => {
  const date = (dateFormat: string | null, iso = "1988-05-03", language = "en") =>
    textForPaper(field({ id: "d", type: "date", dateFormat }), iso, language);

  it("follows the pattern printed on the form", () => {
    expect(date("MM/DD/YYYY")).toBe("05/03/1988");
    expect(date("DD/MM/YYYY")).toBe("03/05/1988");
    expect(date("DD-MM-AAAA")).toBe("03-05-1988");
    expect(date("JJ/MM/AAAA")).toBe("03/05/1988");
    expect(date("TT.MM.JJJJ")).toBe("03.05.1988");
    expect(date("MMDDYYYY")).toBe("05031988");
    expect(date("mm/dd/yy")).toBe("05/03/88");
    expect(date("DD MMM YYYY")).toBe("03 May 1988");
    expect(date("MM/YYYY", "2027-04")).toBe("04/2027");
  });

  it("writes the month as a word when no pattern is printed or the pattern is unclear", () => {
    expect(date(null)).toBe("May 3, 1988");
    expect(date("see note 4")).toBe("May 3, 1988");
    expect(date("DD/MM/YYYY", "2027-04")).toBe("Apr 2027");
    expect(date(null, "1988-05-03", "es")).toMatch(/3.*may.*1988/);
    expect(date(null, "1988")).toBe("1988");
  });

  it("uses 0-9 and the Gregorian calendar whatever the language", () => {
    for (const language of ["ar", "fa", "th", "bn", "not a language"]) {
      expect(date(null, "1988-05-03", language), language).toMatch(/1988/);
    }
  });
});

describe("chosenOptions", () => {
  it("splits several answers but keeps a label that contains a bar", () => {
    const many = field({
      id: "m",
      type: "choice_many",
      options: ["A | B", "C"].map((label) => ({ label, box: null })),
    });
    expect(chosenOptions(many, "A | B")).toEqual(["A | B"]);
    expect(chosenOptions(many, "C")).toEqual(["C"]);
  });
});

describe("masking", () => {
  it("shows only the last four characters of an ID and keeps its shape", () => {
    expect(maskValue("123-45-6789")).toBe("•••-••-6789");
    expect(maskValue("AB1234567")).toBe("•••••4567");
    expect(maskValue("123")).toBe("••3");
  });

  it("recognises IDs by type, by label, and by shape", () => {
    expect(isIdLike({ type: "id_number", label: "No." }, "A12")).toBe(true);
    expect(isIdLike({ type: "text", label: "Número de pasaporte" }, "G1234567")).toBe(true);
    expect(isIdLike({ type: "text", label: "رقم الهوية" }, "784198")).toBe(true);
    expect(isIdLike({ type: "text", label: "Reference" }, "123456789")).toBe(true);
    expect(isIdLike({ type: "text", label: "Street" }, "1200 West Main Street")).toBe(false);
    expect(isIdLike({ type: "phone", label: "Phone" }, "5550104477")).toBe(false);
    expect(displayValue({ type: "text", label: "Full name" }, "Maria Lopez")).toBe("Maria Lopez");
  });

  it("masks long numbers in chat text but leaves dates and short numbers", () => {
    expect(maskNumbersInText("my ssn is 123-45-6789 ok")).toBe("my ssn is •••-••-6789 ok");
    const id = { type: "id_number", label: "Member number" } as const;
    // Two readings must never look the same, wherever the difference is.
    expect(displayPair(id, "40071838", "40071836")).toEqual(["••••1838", "••••1836"]);
    expect(displayPair(id, "40171836", "40071836")).toEqual(["••1•1836", "••0•1836"]);
    expect(displayPair(id, "4007183", "40071836")).toEqual(["4007183", "40071836"]);
    expect(displayPair(id, "40071836", null)).toEqual(["••••1836", null]);
    expect(displayPair({ type: "text", label: "City" }, "Gresham", "Grisham")).toEqual(["Gresham", "Grisham"]);
    expect(maskNumbersInText("born 03/05/1988, 3 children")).toBe("born 03/05/1988, 3 children");
    expect(maskNumbersInText("১২৩৪৫৬৭৮৯")).toBe("•••••৬৭৮৯");
  });
});
