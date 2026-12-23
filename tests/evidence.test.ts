import { describe, expect, it } from "vitest";
import { asciiDigits, digitsComeFrom, findQuote, isAmbiguousDate, normalizeForMatch, wasRespelled } from "@/lib/form/evidence";

describe("findQuote", () => {
  const said = ["Hola, me llamo María López", "nací el 3 de mayo de 1988", "১২৩৪৫৬", "我住在北京市海淀区", "sí"];

  it("finds exact words, ignoring accents, capitals and punctuation", () => {
    expect(findQuote("María López", said)).toBe(0);
    expect(findQuote("maria lopez.", said)).toBe(0);
    expect(findQuote("3 de mayo de 1988", said)).toBe(1);
    expect(findQuote("Sí", said)).toBe(4);
  });

  it("matches digits typed in another script", () => {
    expect(findQuote("123456", said)).toBe(2);
  });

  it("matches inside languages written without spaces", () => {
    expect(findQuote("北京市", said)).toBe(3);
  });

  it("rejects words the person never wrote", () => {
    expect(findQuote("María Fernanda López", said)).toBe(-1);
    expect(findQuote("Married", said)).toBe(-1);
  });

  it("rejects empty and punctuation-only quotes", () => {
    expect(findQuote("", said)).toBe(-1);
    expect(findQuote(" ... ", said)).toBe(-1);
  });

  it("does not accept part of a word or number as evidence", () => {
    expect(findQuote("198", said)).toBe(-1);
    expect(findQuote("ayo", said)).toBe(-1);
  });

  it("does not join words from two messages", () => {
    expect(findQuote("López nací", said)).toBe(-1);
  });
});

describe("digits", () => {
  it("reads digits in the scripts people type in", () => {
    expect(asciiDigits("০৩/০৫/১৯৮৮")).toBe("03/05/1988");
    expect(asciiDigits("٠٣/٠٥/١٩٨٨")).toBe("03/05/1988");
    expect(asciiDigits("۱۹۸۸ १९८८ ๑๙๘๘")).toBe("1988 1988 1988");
  });

  it("catches a number the model changed or completed", () => {
    expect(digitsComeFrom("555-010-4477", "mi número es 555 010 4477")).toBe(true);
    expect(digitsComeFrom("555-010-4478", "mi número es 555 010 4477")).toBe(false);
    expect(digitsComeFrom("+1 555-010-4477", "555 010 4477")).toBe(false);
  });
});

describe("isAmbiguousDate", () => {
  it("flags numeric dates that read two ways", () => {
    for (const text of ["03/04/1988", "3-4-88", "3.4.1988", "nací 03/04/1988", "০৩/০৪/১৯৮৮"]) {
      expect(isAmbiguousDate(text), text).toBe(true);
    }
  });

  it("accepts dates with only one meaning", () => {
    for (const text of ["23/04/1988", "04/23/1988", "05/05/1988", "3 April 1988", "3 de mayo de 1988", "1988-04-03"]) {
      expect(isAmbiguousDate(text), text).toBe(false);
    }
  });
});

describe("wasRespelled", () => {
  it("notices a change of alphabet, not a change of case or accent", () => {
    expect(wasRespelled("Rahima Begum", "রহিমা বেগম")).toBe(true);
    expect(wasRespelled("MARIA LOPEZ", "María López")).toBe(false);
    expect(wasRespelled("رحيمة", "رحيمة")).toBe(false);
  });
});

describe("normalizeForMatch", () => {
  it("is stable when applied twice", () => {
    const once = normalizeForMatch("  Calle 5ª, N.º 12-B ");
    expect(normalizeForMatch(once)).toBe(once);
  });
});
