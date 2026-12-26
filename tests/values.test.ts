import { describe, expect, it } from "vitest";
import { displayPair, displayValue, isIdLike, maskNumbersInText, maskValue } from "@/lib/form/mask";
import type { FieldType } from "@/lib/form/schema";
import { charactersForBoxes, chosenOptions, normalizeValue, textForPaper } from "@/lib/form/values";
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
    expect(value("number", "three")).toBeNull();
    const ways: Record<string, string[]> = {
      1200: ["1 200", "1'200", "$1,200", "Rs 1,200", "US$ 1200"],
      "1200.50": ["1 200,50", "١٢٠٠٫٥٠", "١٬٢٠٠٫٥٠"], // The last two from an Arabic keyboard.
      100000: ["1,00,000"], // As in India.
      500: ["Rs.500", "S/.500"],
      50: ["Rs.50", "S/.50"],
      "-20": ["-20", "-$20", "−20"],
      0.125: ["0.125", "0,125"],
      0.5: [".5", "0,5"],
    };
    for (const [number, texts] of Object.entries(ways)) for (const text of texts) expect(value("money", text), text).toBe(number);
  });

  it("does not change what is not one clear number, such as a range or a code", () => {
    for (const text of ["02139", "02139-4307", "10-15", "2 or 3", "1/2", "1,2,3", "1.5.2020", "XK 4471 9920", "A-4471", "3B", "5k"]) {
      expect(value("number", text), text).toBe(text);
    }
    for (const text of ["850-900", "5k", "Rs500"]) expect(value("money", text), text).toBe(text);
    // A word may change the number, or belong to another one.
    for (const text of ["5 mil", "3万", "12 hours 30 min", "4: 2 adults and 2 children", "dice XK 4471"]) {
      expect(value("number", text), text).toBeNull();
      expect(value("money", text), text).toBeNull();
    }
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

describe("charactersForBoxes", () => {
  const boxes = (type: FieldType, cells: number, text: string) => charactersForBoxes(field({ id: "x", type, cells }), text)?.join("") ?? null;

  it("leaves out the strokes that are printed already, but never the point of an amount", () => {
    expect(boxes("id_number", 9, "123-45-6789")).toBe("123456789");
    expect(boxes("date", 8, "05/03/1988")).toBe("05031988");
    expect(boxes("number", 5, "1200")).toBe("1200");
    expect(boxes("number", 2, "7.5")).toBeNull();
    expect(boxes("money", 6, "1200.50")).toBeNull();
    expect(boxes("money", 3, "-20")).toBeNull();
    expect(boxes("number", 2, "1/2")).toBeNull();
    expect(boxes("number", 8, "4007 1836")).toBe("40071836");
    expect(boxes("id_number", 8, "123-45-6789")).toBeNull();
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
    // A reader can call a member number a "number". How many people live in a home stays readable.
    expect(isIdLike({ type: "number", label: "Member number" }, "40071836")).toBe(true);
    expect(isIdLike({ type: "number", label: "How many people live in your home?" }, "4")).toBe(false);
    expect(isIdLike({ type: "number", label: "ZIP code" }, "02139")).toBe(false);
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
