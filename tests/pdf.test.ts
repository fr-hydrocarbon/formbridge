import { readFileSync } from "node:fs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { degrees, PDFDocument, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { NOTHING } from "@/lib/form/fine-print";
import type { Answer, Answers, FinePrint, FormField, Explanation } from "@/lib/form/schema";
import { buildFilledPdf, type PageBackground } from "@/lib/pdf/build";
import { fitText, paperFor, toPdfPoint, toRotation, wrapText, type Measure } from "@/lib/pdf/layout";
import type { TextPainter } from "@/lib/pdf/pen";
import type { SheetWords } from "@/lib/pdf/sheet";
import { clinicForm, field, form } from "./helpers/forms";

const fonts = {
  regular: new Uint8Array(readFileSync("public/fonts/NotoSans-Regular.ttf")),
  bold: new Uint8Array(readFileSync("public/fonts/NotoSans-Bold.ttf")),
};
const words = Object.fromEntries(
  ["title", "forYou", "yourAnswers", "onlyYou", "onlyYouIntro", "signHere", "agreeHere", "secretHere", "finePrintFailed", "readItYourself", "scamTitle", "scamText", "bringThese", "byWhen", "someoneElse", "someoneElseIntro", "stillBlank", "checkSpelling", "alreadyOnForm", "writeByHand", "alreadyTaken", "disclaimer"].map((k) => [k, `[${k}]`]),
) as Record<Exclude<keyof SheetWords, "page" | "risk">, string>;

const painted: string[] = [];
const paintedOnWhite: string[] = [];
const paint: TextPainter = async ({ text, size, maxWidth, onWhite }) => {
  painted.push(text);
  if (onWhite) paintedOnWhite.push(text);
  const canvas = createCanvas(40, 20);
  const picture = onWhite ? { jpeg: new Uint8Array(canvas.toBuffer("image/jpeg")) } : { png: new Uint8Array(canvas.toBuffer("image/png")) };
  return { ...picture, width: Math.min(maxWidth, text.length * size * 0.5), height: size * 1.3 };
};

const answered = (value: string, extra: Partial<Answer> = {}): Answer => ({
  status: "answered",
  value,
  quote: null,
  via: "typed",
  respelled: false,
  ...extra,
});

function blankImage(width = 850, height = 1100): PageBackground {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  return { image: { bytes: new Uint8Array(canvas.toBuffer("image/png")), type: "image/png", width, height }, pdf: null };
}

async function build(
  fields: FormField[],
  answers: Answers,
  pages: PageBackground[] = [blankImage()],
  language = "en",
  small: { finePrint: FinePrint; scanFailed: boolean; explanations?: Record<string, Explanation> } = { finePrint: NOTHING, scanFailed: false },
) {
  painted.length = paintedOnWhite.length = 0;
  return buildFilledPdf({
    pages,
    form: form(fields, { language, pageCount: pages.length }),
    answers,
    explanations: {},
    ...small,
    translated: true,
    words: { ...words, page: (n) => `[page ${n}]`, risk: (kind) => `[${kind}]` },
    englishDisclaimer: "[english]",
    rightToLeft: false,
    fonts,
    paint,
  });
}

/** Reads the text back out of a finished PDF, with positions as fractions of the page as seen. */
async function read(bytes: Uint8Array, pageNumber = 1) {
  const doc = await getDocument({ data: bytes.slice(), standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/", verbosity: 0 }).promise;
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  return items
    .filter((i) => "str" in i && i.str.trim())
    .map((i) => {
      const item = i as { str: string; transform: number[]; width: number };
      const [x, y] = viewport.convertToViewportPoint(item.transform[4]!, item.transform[5]!) as [number, number];
      return { text: item.str, x: x / viewport.width, y: y / viewport.height };
    });
}

/** Where a text begins and ends, in points from the top left of the page as seen. */
async function endsOf(bytes: Uint8Array, wanted: string) {
  const doc = await getDocument({ data: bytes.slice(), standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/", verbosity: 0 }).promise;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  const item = (await page.getTextContent()).items.find((i) => "str" in i && i.str === wanted) as { transform: number[]; width: number };
  const [a, b, , , x, y] = item.transform as [number, number, number, number, number, number];
  const step = item.width / Math.hypot(a, b);
  const seen = (px: number, py: number) => viewport.convertToViewportPoint(px, py) as [number, number];
  return { start: seen(x, y), end: seen(x + a * step, y + b * step), width: viewport.width, height: viewport.height };
}

/** Share of dark pixels in a region of the rendered page, to see marks that are not text. */
async function inkIn(bytes: Uint8Array, box: { x1: number; y1: number; x2: number; y2: number }) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas: canvas as never, canvasContext: canvas.getContext("2d") as never, viewport }).promise;
  const [x, y] = [Math.round(box.x1 * canvas.width), Math.round(box.y1 * canvas.height)];
  const [w, h] = [Math.round((box.x2 - box.x1) * canvas.width), Math.round((box.y2 - box.y1) * canvas.height)];
  const { data } = canvas.getContext("2d").getImageData(x, y, w, h);
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i]! < 110) dark += 1;
  return dark / (w * h);
}

const measure: Measure = (text, size) => text.length * size * 0.5;

describe("layout", () => {
  it("maps the corners of a turned page to where a person sees them", () => {
    const base = { x: 10, y: 20, width: 600, height: 800 };
    expect(toPdfPoint({ ...base, rotation: 0 }, 0, 0)).toEqual({ x: 10, y: 820 });
    expect(toPdfPoint({ ...base, rotation: 90 }, 0, 0)).toEqual({ x: 10, y: 20 });
    expect(toPdfPoint({ ...base, rotation: 180 }, 0, 0)).toEqual({ x: 610, y: 20 });
    expect(toPdfPoint({ ...base, rotation: 270 }, 0, 0)).toEqual({ x: 610, y: 820 });
    expect([0, 90, -90, 450, 360].map(toRotation)).toEqual([0, 90, 270, 90, 0]);
  });

  it("wraps without losing a character", () => {
    const text = "Flat 12, Rose Court, Llanfairpwllgwyngyllgogerychwyrndrobwll\nUK";
    const lines = wrapText(text, 60, 10, measure);
    expect(lines.every((l) => measure(l, 10) <= 60)).toBe(true);
    expect(lines.join("").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
  });

  it("shrinks to fit, wraps when there is height, and refuses rather than print something unreadable", () => {
    expect(fitText("Ana", 200, 16, measure)).toEqual({ size: 12, lines: ["Ana"] });
    expect(fitText("Maria Fernanda Lopez Garcia", 100, 16, measure)!.size).toBeLessThan(12);
    expect(fitText("12 Long Street Springfield 12345", 90, 60, measure)!.lines.length).toBeGreaterThan(1);
    expect(fitText("x".repeat(200), 100, 14, measure)).toBeNull();
  });

  it("chooses Letter or A4 by the shape of the picture", () => {
    expect(paperFor({ width: 850, height: 1100 }).paper.height).toBe(792);
    expect(paperFor({ width: 1240, height: 1754 }).paper.height).toBeCloseTo(841.89);
    expect(paperFor({ width: 1100, height: 850 }).paper.width).toBe(792);
  });
});

describe("filled PDF", () => {
  it("puts each answer inside its box", async () => {
    const fields = [
      field({ id: "name", box: { x1: 0.1, y1: 0.2, x2: 0.6, y2: 0.225 } }),
      field({ id: "dob", type: "date", dateFormat: "MM/DD/YYYY", box: { x1: 0.65, y1: 0.2, x2: 0.9, y2: 0.225 } }),
    ];
    const { bytes, notPlaced } = await build(fields, { name: answered("María López"), dob: answered("1988-05-03") });
    const text = await read(bytes);
    const name = text.find((t) => t.text === "María López")!;
    expect(name.x).toBeGreaterThan(0.1);
    expect(name.x).toBeLessThan(0.12);
    expect(name.y).toBeGreaterThan(0.2);
    expect(name.y).toBeLessThan(0.225);
    expect(text.find((t) => t.text === "05/03/1988")!.x).toBeGreaterThan(0.65);
    expect(notPlaced.size).toBe(0);
  });

  it("writes along the line on a tilted photo, also if the PDF stores its page sideways", async () => {
    const long = "2210 Cedar Street, Salem, Oregon 97301";
    const box = { x1: 0.1, y1: 0.2, x2: 0.7, y2: 0.224 };
    for (const angle of [null, 0, 90, 180, 270]) {
      const source = await PDFDocument.create();
      source.addPage(angle === 90 || angle === 270 ? [792, 612] : [612, 792]).setRotation(degrees(angle ?? 0));
      const page = angle === null ? blankImage() : { ...blankImage(), pdf: { bytes: await source.save(), index: 0 } };
      for (const tilt of [0.05, -0.05]) {
        const { bytes } = await build([field({ id: "n", box, tilt })], { n: answered(long) }, [page]);
        const { start, end, width, height } = await endsOf(bytes, long);
        const name = `turned by ${angle}, tilt ${tilt}`;
        // How far each end is above the printed line, which goes through the middle of the bottom of the box.
        const above = ([x, y]: [number, number]) => (box.y2 + tilt * (x / width - 0.4)) * height - y;
        expect(above(start), name).toBeGreaterThan(1);
        expect(above(start), name).toBeLessThan(9);
        expect(above(end), name).toBeCloseTo(above(start), 1);
        expect(start[0] / width, name).toBeGreaterThan(0.095);
        expect(start[0] / width, name).toBeLessThan(0.11);
        expect(end[0], name).toBeGreaterThan(start[0] + 150);
      }
    }
  });

  it("ticks the chosen option and no other", async () => {
    const boxAt = (y: number) => ({ x1: 0.1, y1: y, x2: 0.12, y2: y + 0.0155 });
    const marital = field({
      id: "m",
      type: "choice_one",
      options: [{ label: "Single", box: boxAt(0.3) }, { label: "Married", box: boxAt(0.35) }],
    });
    const { bytes } = await build([marital], { m: answered("Married") });
    expect(await inkIn(bytes, boxAt(0.35))).toBeGreaterThan(0.08);
    expect(await inkIn(bytes, boxAt(0.3))).toBe(0);
  });

  it("leaves a tick box empty when the answer is no", async () => {
    const box = { x1: 0.1, y1: 0.3, x2: 0.12, y2: 0.3155 };
    const { bytes, notPlaced } = await build([field({ id: "c", type: "checkbox", box })], { c: answered("no") });
    expect(await inkIn(bytes, box)).toBe(0);
    expect(notPlaced.size).toBe(0);
  });

  it("spreads an ID over its printed cells", async () => {
    const ssn = field({ id: "ssn", type: "id_number", cells: 9, box: { x1: 0.1, y1: 0.4, x2: 0.55, y2: 0.42 } });
    const digits = (await read((await build([ssn], { ssn: answered("123-45-6789") })).bytes)).filter((t) => /^\d+$/.test(t.text));
    expect(digits.map((d) => d.text).join("")).toBe("123456789");
    expect(digits.at(-1)!.x).toBeGreaterThan(0.5);
  });

  it("writes an amount with a point across the boxes, because 7.5 is not 75", async () => {
    const months = field({ id: "months", type: "number", cells: 2, box: { x1: 0.1, y1: 0.4, x2: 0.2, y2: 0.42 } });
    expect((await read((await build([months], { months: answered("7.5") })).bytes)).map((t) => t.text)).toEqual(["7.5"]);
  });

  it("never prints on a signature or consent line, even if an answer got in", async () => {
    const answers = Object.fromEntries(clinicForm().fields.map((f) => [f.id, answered(f.type === "date" ? "1988-05-03" : "yes")]));
    const { bytes, formPages } = await build(clinicForm().fields, answers);
    expect(formPages).toBe(1);
    // Fields share one box in this fixture, so count what was written: only the askable text fields.
    const written = (await read(bytes)).map((t) => t.text);
    expect(written.filter((t) => t === "yes")).toHaveLength(2);
  });

  it("does not write over what is already on the paper", async () => {
    const { bytes } = await build([field({ id: "name" })], { name: answered("Ana Ruiz", { via: "on_form" }) });
    expect(await read(bytes)).toEqual([]);
    expect((await read(bytes, 2)).map((t) => t.text).join(" ")).toContain("Ana Ruiz");
  });

  it("does not print on top of handwriting when the person gives another answer", async () => {
    const doubted = { verdict: "disagree", differences: ["existing_value"], seenLabel: null, seenValue: "Miller", seenOptions: [], reason: "" } as const;
    const fields = [
      field({ id: "other", existingValue: "XK 447 9920" }),
      field({ id: "same", existingValue: "xk-4471 9920" }),
      // Only the second reader saw something here. It may be right.
      field({ id: "maybe", check: { ...doubted, differences: [...doubted.differences], seenOptions: [] } }),
      // A person has looked, and it is empty after all.
      field({ id: "looked", check: { ...doubted, verdict: "decided", differences: [], seenOptions: [] } }),
      field({ id: "price", type: "money", existingValue: "$" }),
      field({ id: "free" }),
    ];
    const { bytes, notPlaced } = await build(fields, {
      other: answered("XK 4471 9920"),
      same: answered("XK 4471 9920"),
      maybe: answered("Haddad"),
      looked: answered("Rosa"),
      price: answered("120"),
      free: answered("Ana"),
    });
    expect((await read(bytes)).map((t) => t.text).sort()).toEqual(["120", "Ana", "Rosa"]);
    expect(Object.fromEntries(notPlaced)).toEqual({ other: "taken", maybe: "taken" });
    expect((await read(bytes, 2)).filter((t) => t.text.includes("[alreadyTaken]"))).toHaveLength(2);
  });

  it("sends answers it cannot place to the answer sheet", async () => {
    const fields = [
      field({ id: "a", label: "Reason", box: null }),
      field({ id: "b", label: "Notes", box: { x1: 0.1, y1: 0.1, x2: 0.15, y2: 0.112 } }),
    ];
    const long = "A long explanation that cannot possibly fit in a very small box on this form";
    const { bytes, notPlaced } = await build(fields, { a: answered("Moved house"), b: answered(long) });
    expect(Object.fromEntries(notPlaced)).toEqual({ a: "no_position", b: "too_long" });
    const sheet = (await read(bytes, 2)).map((t) => t.text).join(" ");
    expect(sheet).toContain("Moved house");
    expect(sheet.replace(/\s+/g, " ")).toContain("cannot possibly fit");
    expect(sheet.match(/\[writeByHand\]/g)).toHaveLength(2);
  });

  it("keeps the original PDF page sharp and lands in the right place on a turned, cropped page", async () => {
    for (const angle of [0, 90, 180, 270]) {
      const source = await PDFDocument.create();
      const page = source.addPage([700, 900]);
      page.setCropBox(50, 50, 600, 800);
      page.setRotation(degrees(angle));
      page.drawText("ORIGINAL", { x: 100, y: 500, font: await source.embedFont(StandardFonts.Helvetica) });
      const pdf = { bytes: await source.save(), index: 0 };
      const box = { x1: 0.2, y1: 0.1, x2: 0.7, y2: 0.13 };
      const { bytes } = await build([field({ id: "n", box })], { n: answered("HERE") }, [{ ...blankImage(), pdf }]);
      const text = await read(bytes);
      expect(text.some((t) => t.text === "ORIGINAL"), `${angle}`).toBe(true);
      const here = text.find((t) => t.text === "HERE")!;
      expect(here.x, `${angle}`).toBeGreaterThan(0.2);
      expect(here.x, `${angle}`).toBeLessThan(0.22);
      expect(here.y, `${angle}`).toBeGreaterThan(0.1);
      expect(here.y, `${angle}`).toBeLessThan(0.13);
    }
  });

  it("flattens a fillable PDF so its boxes do not cover the answers", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([612, 792]);
    source.getForm().createTextField("name").addToPage(page, { x: 60, y: 600, width: 200, height: 20 });
    const { bytes } = await build([field({ id: "n" })], { n: answered("Ana") }, [
      { ...blankImage(), pdf: { bytes: await source.save(), index: 0 } },
    ]);
    expect((await PDFDocument.load(bytes)).getForm().getFields()).toEqual([]);
    expect((await read(bytes)).map((t) => t.text)).toContain("Ana");
  });

  it("falls back to the page picture when the PDF cannot be opened", async () => {
    const { bytes, formPages } = await build([field({ id: "n" })], { n: answered("Ana") }, [
      { ...blankImage(), pdf: { bytes: new Uint8Array([37, 80, 68, 70, 1, 2, 3]), index: 0 } },
    ]);
    expect(formPages).toBe(1);
    expect((await read(bytes)).map((t) => t.text)).toContain("Ana");
  });

  it("leaves the dot under Vietnamese letters, and every other i without one", async () => {
    const space = (id: string, y: number) => field({ id, box: { x1: 0.1, y1: y, x2: 0.9, y2: y + 0.03 } });
    const { bytes } = await build([space("a", 0.1), space("b", 0.2)], { a: answered("Nguyễn Thị Ánh Tuyết, họ và tên"), b: answered("María Rivera") });
    expect((await read(bytes)).map(({ text }) => text)).toEqual(["Nguyễn Thị Ánh Tuyết, họ và tên", "María Rivera"]);
  });

  it("draws scripts the font cannot shape as pictures", async () => {
    const name = field({ id: "n", box: { x1: 0.1, y1: 0.1, x2: 0.6, y2: 0.13 } });
    await build([name], { n: answered("রহিমা বেগম") });
    // Once on the form, where the printed line has to show through, and once on the white sheet.
    expect(painted.filter((text) => text === "রহিমা বেগম")).toHaveLength(2);
    expect(paintedOnWhite).toEqual(["রহিমা বেগম"]);
    await build([name], { n: answered("Nguyễn Thị Ánh, Łódź, Αθήνα") });
    expect(painted).toEqual([]);
  });

  it("writes a sheet that lists what only the person can do and what is still blank", async () => {
    const { bytes, sheetPages } = await build(clinicForm().fields, {
      full_name: answered("Rahima Begum", { respelled: true }),
      phone: { status: "skipped", value: "", quote: "no sé", via: "chat", respelled: false },
      ssn: { status: "not_applicable", value: "", quote: "no tengo", via: "chat", respelled: false },
    });
    expect(sheetPages).toBeGreaterThan(0);
    const sheet = (await read(bytes, 2)).map((t) => t.text).join(" ");
    // Not [signHere]: this form asks for a PIN, so it may be a scam.
    for (const part of ["[title]", "[forYou]", "[onlyYou]", "[agreeHere]", "[secretHere]", "[checkSpelling]", "[stillBlank]", "[disclaimer]", "[english]"]) {
      expect(sheet, part).toContain(part);
    }
    expect(sheet).not.toContain("Social Security number");
  });

  it("prints why to stop at a clause, also at one between the questions", async () => {
    const pay = field({ id: "pay", label: "I agree to pay the rest", type: "checkbox", consent: true });
    const flag = { page: 1, quote: "Do not tell your bank", english: "They want a secret.", translated: "Quieren un secreto.", fieldId: null };
    const flags = [
      { ...flag, kind: "pressure" as const },
      { ...flag, kind: "pay" as const, quote: pay.label, translated: "Usted paga el resto.", fieldId: "pay" },
    ];
    const sheet = async (scanFailed: boolean) => {
      const { bytes } = await build([pay], {}, undefined, "en", { finePrint: { ...NOTHING, flags }, scanFailed });
      return (await read(bytes, 2)).map((t) => t.text).join(" ");
    };
    const text = await sheet(false);
    for (const part of ["[pay]", "Usted paga el resto.", "[agreeHere]", "“Do not tell your bank”", "[pressure]", "Quieren un secreto."]) expect(text).toContain(part);
    expect(text).not.toContain("[finePrintFailed]");
    expect(await sheet(true)).toContain("[finePrintFailed] [readItYourself]");
  });

  it("prints what to bring and until when, and warns of a scam only if there is a reason", async () => {
    const bring = { page: 1, quote: "Bring your lease", english: "Your lease", translated: "Su contrato de alquiler" };
    const until = { page: 1, quote: "within 10 days", english: "Within 10 days", translated: "Dentro de 10 días" };
    const secret = { page: 1, quote: "Your password", english: "A secret.", translated: "Un secreto.", kind: "secret" as const, fieldId: null };
    const sheet = async (finePrint: Partial<FinePrint>) => {
      const { bytes } = await build([field({ id: "n" })], {}, undefined, "en", { finePrint: { ...NOTHING, ...finePrint }, scanFailed: false });
      return (await read(bytes, 2)).map((t) => t.text).join(" ");
    };
    const text = await sheet({ toBring: [bring], deadlines: [until] });
    for (const part of ["[bringThese]", "Su contrato de alquiler", "“Bring your lease”", "[byWhen]", "Dentro de 10 días"]) expect(text).toContain(part);
    expect(text).not.toContain("[scamTitle]");
    const warned = await sheet({ flags: [secret] });
    expect(warned).toContain("[scamTitle]");
    expect(warned).toContain("[scamText]");
    expect(warned).not.toContain("[bringThese]");
  });

  it("says which part of the form is meant if two questions have the same label", async () => {
    const zip = (id: string, section: string) => field({ id, label: "ZIP code", section, box: null });
    const { bytes } = await build([zip("a", "Old address"), zip("b", "New address")], { a: answered("97206"), b: answered("97030") });
    const text = (await read(bytes, 2)).map((t) => t.text).join(" ");
    for (const name of ["1. Old address: ZIP code", "2. New address: ZIP code"]) expect(text).toContain(name);
  });

  it("neither sends people to the office nor tells them to sign if the form looks like a scam", async () => {
    const sign = field({ id: "sign", label: "Signature", type: "signature" });
    const explanations = { sign: { english: "You can ask the office.", translated: "Puede preguntar en la oficina." } };
    const sheet = async (...fields: FormField[]) => {
      const { bytes } = await build(fields, {}, undefined, "en", { finePrint: NOTHING, scanFailed: true, explanations });
      return (await read(bytes, 2)).map((t) => t.text).join(" ");
    };
    const honest = await sheet(sign);
    const scam = await sheet(sign, field({ id: "secret", label: "Online banking password" }));
    expect(scam).toContain("[scamTitle]"); // Although nobody could read the small print.
    expect(scam).toContain("[finePrintFailed]");
    for (const advice of ["preguntar en la oficina", "[signHere]", "[readItYourself]"]) {
      expect(honest).toContain(advice);
      expect(scam).not.toContain(advice);
    }
  });

  it("survives a form with 90 fields and long labels", async () => {
    const many = Array.from({ length: 90 }, (_, i) => field({ id: `f${i}`, label: `Question ${i} `.repeat(8) }));
    const { sheetPages, bytes } = await build(many, Object.fromEntries(many.map((f) => [f.id, answered("ok")])));
    expect(sheetPages).toBeGreaterThan(3);
    expect(bytes.length).toBeLessThan(3_000_000);
  });

  it("produces a page image other software can open", async () => {
    expect((await loadImage(Buffer.from(blankImage().image.bytes))).width).toBe(850);
  });
});
