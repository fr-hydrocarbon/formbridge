import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFPage } from "pdf-lib";
import type { Answers, Explanation, FinePrint, FormDoc } from "@/lib/form/schema";
import { fillPage, type NotPlaced } from "./fill";
import { paperFor, toRotation, type Frame } from "./layout";
import { breathe, Pen, type TextPainter } from "./pen";
import { writeSheet, type SheetWords } from "./sheet";

export type PageImageData = { bytes: Uint8Array; type: "image/png" | "image/jpeg"; width: number; height: number };

/** What one page of the form is printed on: the original PDF page, or the photo of it. */
export type PageBackground = {
  image: PageImageData;
  pdf: { bytes: Uint8Array; index: number } | null;
};

export type FilledPdf = { bytes: Uint8Array; notPlaced: Map<string, NotPlaced>; formPages: number; sheetPages: number };

/**
 * Builds the finished document: the form with the answers on it, then the answer sheet.
 * Runs in the browser, so the completed form is never uploaded anywhere.
 */
export async function buildFilledPdf(options: {
  pages: readonly PageBackground[];
  form: FormDoc;
  answers: Answers;
  explanations: Record<string, Explanation>;
  finePrint: FinePrint;
  scanFailed: boolean;
  translated: boolean;
  words: SheetWords;
  englishDisclaimer: string;
  rightToLeft: boolean;
  fonts: { regular: Uint8Array; bold: Uint8Array };
  paint: TextPainter;
}): Promise<FilledPdf> {
  const { form, answers } = options;
  // The layout asks how tall a text is before it draws it. Painting it once is enough.
  const painted = new Map<string, ReturnType<TextPainter>>();
  const paint: TextPainter = (request) => {
    const key = JSON.stringify(request);
    const known = painted.get(key) ?? options.paint(request);
    painted.set(key, known);
    return known;
  };
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  // "ccmp" takes a Vietnamese ị apart into an i and a loose dot. The dot then ends up beside the letter. The others work
  // out finer places for letters, which takes most of the time, and the PDF library does not use them.
  const how = { subset: true, features: { ccmp: false, kern: false, mark: false, mkmk: false } };
  const regular = await doc.embedFont(options.fonts.regular, how);
  await breathe();
  const fonts = { regular, bold: await doc.embedFont(options.fonts.bold, how) };
  await breathe();
  const glyphs = new Set(regular.getCharacterSet());
  const originals = new Map<Uint8Array, PDFDocument | null>();

  const notPlaced = new Map<string, NotPlaced>();
  for (const [i, background] of options.pages.entries()) {
    const { page, frame } =
      (await addOriginalPage(doc, background, originals)) ?? (await addPicturePage(doc, background.image));
    const pen = new Pen(doc, page, frame, fonts, paint, glyphs);
    for (const [id, reason] of await fillPage(pen, form, answers, i + 1)) notPlaced.set(id, reason);
  }
  const formPages = doc.getPageCount();
  const paper = doc.getPage(0).getSize();
  const portrait = { width: Math.min(paper.width, paper.height), height: Math.max(paper.width, paper.height) };

  const sheetPages = await writeSheet({
    newPage: () => {
      const page = doc.addPage([portrait.width, portrait.height]);
      return new Pen(doc, page, { x: 0, y: 0, ...portrait, rotation: 0 }, fonts, (request) => paint({ ...request, onWhite: true }), glyphs);
    },
    form,
    answers,
    explanations: options.explanations,
    finePrint: options.finePrint,
    scanFailed: options.scanFailed,
    translated: options.translated,
    notPlaced,
    words: options.words,
    englishDisclaimer: options.englishDisclaimer,
    rightToLeft: options.rightToLeft,
  });

  doc.setTitle(form.title ?? "Completed form");
  doc.setCreator("FormBridge");
  doc.setProducer("FormBridge");
  return { bytes: await doc.save(), notPlaced, formPages, sheetPages };
}

type Added = { page: PDFPage; frame: Frame };

/**
 * Copies the page from the PDF the person uploaded, which keeps it sharp in print. Returns
 * null for a locked or damaged PDF, and the page image is used instead.
 */
async function addOriginalPage(
  doc: PDFDocument,
  { pdf }: PageBackground,
  originals: Map<Uint8Array, PDFDocument | null>,
): Promise<Added | null> {
  if (!pdf) return null;
  if (!originals.has(pdf.bytes)) originals.set(pdf.bytes, await openOriginal(pdf.bytes));
  const original = originals.get(pdf.bytes);
  if (!original || pdf.index >= original.getPageCount()) return null;
  try {
    const [copy] = await doc.copyPages(original, [pdf.index]);
    const page = doc.addPage(copy);
    const crop = page.getCropBox();
    return { page, frame: { ...crop, rotation: toRotation(page.getRotation().angle) } };
  } catch {
    return null;
  }
}

async function openOriginal(bytes: Uint8Array): Promise<PDFDocument | null> {
  try {
    const original = await PDFDocument.load(bytes);
    // Fillable boxes are drawn on top of the page and would cover the answers.
    const form = original.getForm();
    if (form.getFields().length > 0) {
      try {
        form.flatten();
      } catch {
        form.flatten({ updateFieldAppearances: false });
      }
    }
    return original;
  } catch {
    return null; // Encrypted, or not something pdf-lib can read.
  }
}

async function addPicturePage(doc: PDFDocument, image: PageImageData): Promise<Added> {
  const { paper, frame } = paperFor(image);
  const page = doc.addPage([paper.width, paper.height]);
  const picture = image.type === "image/png" ? await doc.embedPng(image.bytes) : await doc.embedJpg(image.bytes);
  page.drawImage(picture, { x: frame.x, y: frame.y, width: frame.width, height: frame.height });
  return { page, frame };
}
