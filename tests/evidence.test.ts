import { describe, expect, it } from "vitest";
import { ambiguousDates, asciiDigits, dateAsSaid, digitsComeFrom, findQuote, normalizeForMatch, restOfName, wasRespelled } from "@/lib/form/evidence";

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

  it("notices a digit that was left out, wherever it is", () => {
    for (const short of ["90055012", "00550123", "9005503"]) expect(digitsComeFrom(short, "900550123"), short).toBe(false);
    expect(digitsComeFrom("900-55-0123", "900550123")).toBe(true);
    expect(digitsComeFrom("0123", "900-55-0123")).toBe(true); // "The last four digits"
    expect(digitsComeFrom("555 010 8899", "mío 555 010 4477, de Ana 555 010 8899")).toBe(true);
    expect(digitsComeFrom("900550123", "٩٠٠ ٥٥ ٠١٢٣")).toBe(true);
  });

  it("reads amounts however people write them", () => {
    for (const quote of ["1350", "$1,350", "1.350 euros", "1 350", "每个月1350块"]) expect(digitsComeFrom("1350", quote), quote).toBe(true);
    expect(digitsComeFrom("1350.50", "1,350.50 a month")).toBe(true);
    for (const wrong of ["13500", "135", "1530"]) expect(digitsComeFrom(wrong, "pago 1350 al mes"), wrong).toBe(false);
  });
});

describe("ambiguousDates", () => {
  it("finds numeric dates that read two ways", () => {
    for (const text of ["03/04/1988", "3-4-88", "3.4.1988", "nací 03/04/1988", "০৩/০৪/১৯৮৮", "03041988", "030488", "3/4", "el 3/4", "3 / 4", "٣/٤"]) {
      expect(ambiguousDates(text), text).toHaveLength(1);
    }
    expect(ambiguousDates("del 3/4/2020 al 5/6/2021")).toEqual(["3/4/2020", "5/6/2021"]);
  });

  it("accepts dates with only one meaning", () => {
    const clear = ["23/04/1988", "04/23/1988", "05/05/1988", "3 April 1988", "3 de mayo de 1988", "1988-04-03", "1988/04/03", "1988年4月3日", "88.4.3"];
    for (const text of [...clear, "19880403", "23041988", "04/1988", "05/20", "198804", "1988", "24/7", "yes", "555-010-4477", "10 1/2"]) {
      expect(ambiguousDates(text), text).toEqual([]);
    }
  });
});

describe("dateAsSaid", () => {
  it("takes the day and the year that the person wrote, in any language and order", () => {
    const quotes = ["3 May 1988", "May 3rd, 1988", "3 de mayo de 1988", "le 3 mai 1988", "1988年5月3日", "1988년 5월 3일", "٣ مايو ١٩٨٨", "5/3/88", "3 de mayo", "03.05.1988", "1988-05-03", "el 3 de mayo del 88"];
    for (const quote of quotes) expect(dateAsSaid("1988-05-03", quote, "es"), quote).toBe("1988-05-03");
    for (const wrong of ["1989-05-03", "1988-05-13", "1988-05-30", "1988-05-01"]) expect(dateAsSaid(wrong, "3 May 1988", "en"), wrong).toBeNull();
    // The number of the month does not stand for another day.
    for (const wrong of ["2005-05-07", "2005-05-01"]) expect(dateAsSaid(wrong, "5 mayo 2005", "es"), wrong).toBeNull();
    expect(dateAsSaid("1989-05-01", "May 88", "en")).toBeNull();
    // Where the month is counted, it is not the day, and neither may change places with the other.
    for (const quote of ["1988年3月1日", "1988년 3월 1일", "1 tháng 3, 1988", "ngay 1 thang 3 nam 1988"]) {
      expect(dateAsSaid("1988-03-01", quote, "zh"), quote).toBe("1988-03-01");
      for (const wrong of ["1988-03-03", "1988-01-03", "1988-03-02"]) expect(dateAsSaid(wrong, quote, "zh"), `${quote} ${wrong}`).toBeNull();
    }
    expect(dateAsSaid("2001-01-01", "01/01/01", "es")).toBe("2001-01-01");
    expect(dateAsSaid("2026-03-26", "3/26", "en")).toBe("2026-03-26");
    // Without a year, the day is no short year either.
    for (const quote of ["12月12日", "12월 12일", "ngày 12 tháng 12"]) expect(dateAsSaid("2012-12-12", quote, "zh"), quote).toBe("2012-12-12");
    for (const quote of ["1月1日", "1월 1일", "1/1"]) expect(dateAsSaid("2001-01-01", quote, "zh"), quote).toBe("2001-01-01");
  });

  it("cuts off a day or a month that nobody has said", () => {
    for (const quote of ["mayo de 1988", "in May 1988", "May 88", "5/1988", "1988年5月", "1988년 5월"]) expect(dateAsSaid("1988-05-01", quote, "es"), quote).toBe("1988-05");
    for (const quote of ["1988", "en 1988", "desde 1988", "since 1988"]) expect(dateAsSaid("1988-01-01", quote, "es"), quote).toBe("1988");
    const january = [
      ["enero de 1988", "es"], ["ene. 1988", "es"], ["janvier 1988", "fr"], ["janvye 1988", "ht"], ["January 1988", "es"], ["1/1988", "es"], ["1/88", "es"], ["в январе 1988", "ru"], ["янв. 1988 г.", "ru"], ["thg 1 1988", "vi"], ["1월", "ko"],
      ["ม.ค. 2531", "th"], ["जन॰ 1988", "hi"], ["জানু ১৯৮৮", "bn"],
      ["يناير 1988", "ar"], ["كانون الثاني 1988", "ar"], ["1988年1月", "zh"], ["1988年一月", "zh"], ["เดือนมกราคม 2531", "th"], ["tháng 1 năm 1988", "vi"], ["জানুয়ারি ১৯৮৮", "bn"], ["जनवरी 1988", "hi"],
    ] as const;
    for (const [quote, language] of january) expect(dateAsSaid("1988-01-01", quote, language), quote).toBe("1988-01");
    expect(dateAsSaid("1988-12-01", "كانون الأول 1988", "ar")).toBe("1988-12");
    expect(dateAsSaid("1988-01-01", "জানি না, ১৯৮৮", "bn")).toBe("1988");
    expect(dateAsSaid("1988-05", "mayo de 1988", "es")).toBe("1988-05");
    expect(dateAsSaid("1988", "en 1988", "es")).toBe("1988");
  });

  it("keeps the first of a month if it was said", () => {
    // Also as the answer to "Which day in January?".
    const quotes = ["1 de enero de 1988", "1/1/1988", "primero de enero de 1988", "le premier janvier 1988", "January first, 1988", "1988年1月1日", "1988年一月一日", "ngày 1 tháng 1 năm 1988", "1", "el 1", "primero"];
    for (const quote of quotes) expect(dateAsSaid("1988-01-01", quote, "es"), quote).toBe("1988-01-01");
  });

  it("leaves words, a yes and other calendars to the person", () => {
    for (const quote of ["sí", "tres de mayo", "el tres de mayo de 1988", "3 พฤษภาคม 2531", "23051988"]) expect(dateAsSaid("1988-05-03", quote, "es"), quote).toBe("1988-05-03");
    // 13 Ordibehesht 1367 is 3 May 1988. That is for the person to confirm.
    expect(dateAsSaid("1988-05-03", "1367/2/13", "fa")).toBeNull();
  });
});

describe("restOfName", () => {
  it("finds the part of a name that is nowhere on the form", () => {
    expect(restOfName("López", "Me llamo María López Rivera", ["María", "López"])).toBe("Rivera");
    expect(restOfName("Lopez", "maria lopez rivera", ["Maria", "Lopez"])).toBe("rivera");
    expect(restOfName("María", "María José López, y nací en 1988", ["María", "López"])).toBe("José");
    expect(restOfName("López", "María López de la Cruz", ["María", "López"])).toBe("de la Cruz");
    expect(restOfName("García", "Ana García-López", ["Ana", "García"])).toBe("López");
    expect(restOfName("Blue River", "Trabajo en Blue River Cafe.", ["Blue River"])).toBe("Cafe");
  });

  it("is content when every part has its place", () => {
    const name = "María López Rivera";
    expect(restOfName("López Rivera", name, ["López Rivera", "María"])).toBeNull();
    expect(restOfName("María", name, ["López Rivera", "María"])).toBeNull();
    expect(restOfName("María", "María José López", ["María", "J", "López"])).toBeNull();
    expect(restOfName("Youssef Haddad", "اسمي يوسف حداد", ["Youssef Haddad"])).toBeNull();
  });

  it("does not take the next sentence for a name", () => {
    for (const said of ["María López", "María López. Vivo en Salem", "María López, Ana es mi hermana", "María López y nací el 3 de abril", "My name is María López and I was born on 3/4/1988", "maria lopez y naci el 3 de abril", "maria lopez vivo en salem"]) {
      expect(restOfName("López", said, ["María", "López"]), said).toBeNull();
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
