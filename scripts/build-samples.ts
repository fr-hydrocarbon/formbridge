/**
 * Draws the sample forms and writes samples/labels.json next to them: npm run samples
 *
 * Needs Google Chrome. The three federal forms are downloaded into samples/source first.
 * The "phone photos" and the "handwriting" are simulated. samples/README.md says so too.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { chromium, type Browser, type Page } from "playwright-core";
import sharp from "sharp";
import type { Box } from "@/lib/form/schema";
import type { Sample } from "@/lib/samples";
import { pdfToPages } from "./lib/node-pages";
import { addressChange, clinicIntake, foodBenefits, prizeScam, rentHelp, schoolArabic, schoolBus } from "./samples/made-forms";
import { BASE_CSS, type Corner, type Line, type MadeForm, type TruthField } from "./samples/paper";
import { medicareEnglish, medicareSpanish, taxW4, type RealForm } from "./samples/real-forms";

const root = path.resolve(import.meta.dirname, "../samples");
const forms = path.join(root, "forms");
const source = path.join(root, "source");
const PAGE = { width: 844, height: 1092 }; // Doubled when drawn: 1688 x 2184, what the model reads.
const PHOTO = { width: 828, height: 1104 }; // Doubled: 1656 x 2208, the shape of a phone photo.

type Label = {
  file: string;
  kind: "clean_scan" | "phone_photo" | "pdf" | "pdf_table" | "handwritten" | "scam";
  origin: "real" | "made";
  source: string | null;
  language: string;
  title: string;
  page_count: number;
  fields: TruthField[];
};

mkdirSync(forms, { recursive: true });
mkdirSync(source, { recursive: true });
const labels: Record<string, Label> = {};
const gallery: Sample[] = [];

const html = (form: MadeForm, body: string, extraCss = "") =>
  `<!doctype html><html lang="${form.language}"><meta charset="utf-8"><style>${BASE_CSS}${form.css}${extraCss}</style><body>${body}</body></html>`;

/** Reads the position of every answer space from the page as drawn, tilt and all. On a slanted page it adds the true outlines. */
async function measure(page: Page, fields: TruthField[], frame: string, slanted = false): Promise<TruthField[]> {
  // tsx wraps named functions in a helper that does not exist inside the page.
  await page.evaluate("globalThis.__name = (f) => f");
  const found = await page.evaluate((selector) => {
    const frames = [...document.querySelectorAll(selector)].map((f) => f.getBoundingClientRect());
    const at = (element: Element, index: number) => {
      const r = element.getBoundingClientRect();
      const f = frames[index] ?? frames[0]!;
      return { x1: (r.left - f.left) / f.width, y1: (r.top - f.top) / f.height, x2: (r.right - f.left) / f.width, y2: (r.bottom - f.top) / f.height };
    };
    const pageOf = (element: Element) => {
      const own = element.closest(".page");
      return own ? [...document.querySelectorAll(".page")].indexOf(own) : 0;
    };
    // A dot without any size, put into a corner for a moment, shows where that corner is on a tilted page.
    const corner = (element: HTMLElement, side: "left" | "right", edge: "top" | "bottom" = "bottom") => {
      const dot = document.createElement("i");
      dot.style.cssText = `position:absolute;${side}:0;${edge}:0;width:0;height:0;margin:0;border:0`;
      const before = element.style.position;
      element.style.position = "relative";
      element.append(dot);
      const { x1, y1 } = at(dot, pageOf(element));
      dot.remove();
      element.style.position = before;
      return { x: x1, y: y1 };
    };
    const outline = (e: HTMLElement) => [corner(e, "left", "top"), corner(e, "right", "top"), corner(e, "right"), corner(e, "left")];
    const boxes: Record<string, Box> = {};
    const lines: Record<string, Line> = {};
    const outlines: Record<string, Corner[]> = {};
    for (const e of document.querySelectorAll<HTMLElement>("[data-field]")) {
      boxes[e.dataset.field!] = at(e, pageOf(e));
      outlines[e.dataset.field!] = outline(e);
      if (!e.matches(".space")) continue;
      const [from, to] = [corner(e, "left"), corner(e, "right")];
      if (Math.abs(from.y - to.y) > 0.0005) lines[e.dataset.field!] = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
    }
    for (const e of document.querySelectorAll<HTMLElement>("[data-option]")) {
      boxes[e.dataset.option!] = at(e, pageOf(e));
      outlines[e.dataset.option!] = outline(e);
    }
    return { boxes, lines, outlines };
  }, frame);
  const tidy = <T extends Box | Line | Corner>(box: T | undefined): T | null =>
    box ? (Object.fromEntries(Object.entries(box).map(([k, v]) => [k, Number(v.toFixed(4))])) as T) : null;
  const outline = (id: string) => found.outlines[id]!.map((c) => tidy(c)!);
  return fields.map((f) => {
    const own = tidy(found.boxes[f.id]);
    const line = tidy(found.lines[f.id]);
    if (!own) throw new Error(`${f.id} is in the truth but not on the page`);
    if (own.y2 > 1 || own.x2 > 1 || own.x1 < 0 || own.y1 < 0) throw new Error(`${f.id} runs off the page`);
    return {
      ...f,
      box: own,
      ...(line ? { line } : {}),
      option_boxes: f.options.map((_, i) => tidy(found.boxes[`${f.id}:${i}`])),
      ...(slanted ? { outline: outline(f.id), option_outlines: f.options.map((_, i) => outline(`${f.id}:${i}`)) } : {}),
    };
  });
}

/**
 * Stored answers are found by a hash of the picture, so a rebuild must not change a file for nothing.
 * Chrome does not draw every pixel the same each time: up to 15 of 255 steps of brightness were seen.
 * If nothing differs by more than that and a bit, the old file stays. Delete it to force a new one.
 */
async function savePicture(file: string, bytes: Buffer): Promise<void> {
  const target = path.join(forms, file);
  if (existsSync(target)) {
    const [old, now] = await Promise.all([readFileSync(target), bytes].map((p) => sharp(p).greyscale().raw().toBuffer({ resolveWithObject: true })));
    const sameSize = old!.info.width === now!.info.width && old!.info.height === now!.info.height;
    if (sameSize && old!.data.every((value, i) => Math.abs(value - now!.data[i]!) <= 24)) return;
  }
  writeFileSync(target, bytes);
}

/** Paper grain and sensor noise, so nothing is as clean as a screenshot. The grain is the same every time. */
async function withNoise(png: Buffer, sigma: number, quality: number): Promise<Buffer> {
  const { width, height } = await sharp(png).metadata();
  const grain = Buffer.alloc(width! * height!);
  let state = 0x2f6e2b1;
  const random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  // Three dice are close enough to a bell curve.
  for (let i = 0; i < grain.length; i++) grain[i] = 128 + (random() + random() + random() - 1.5) * 2 * sigma;
  const noise = await sharp(grain, { raw: { width: width!, height: height!, channels: 1 } }).toColourspace("srgb").png().toBuffer();
  return sharp(png).flatten({ background: "#fff" }).blur(0.45).composite([{ input: noise, blend: "soft-light" }]).jpeg({ quality }).toBuffer();
}

async function shoot(browser: Browser, form: MadeForm, viewport: { width: number; height: number }, body: string, css: string, slanted = false) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.setContent(html(form, body, css));
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({ type: "png" });
  const fields = await measure(page, form.fields, "body", slanted);
  await context.close();
  return { png, fields };
}

const page1 = (form: MadeForm) => `<div class="page">${form.pages[0]}</div>`;

async function cleanScan(browser: Browser, form: MadeForm, kind: Label["kind"]) {
  const css = `body{width:${PAGE.width}px;height:${PAGE.height}px;background:#f4f3ef;overflow:hidden}.page{transform:rotate(.35deg);background:#fdfdfb}`;
  const { png, fields } = await shoot(browser, form, PAGE, page1(form), css);
  const file = `${form.id}.jpg`;
  await savePicture(file, await withNoise(png, 9, 86));
  register(form, file, kind, "made", null, fields, 1);
}

async function phonePhoto(browser: Browser, form: MadeForm, look: { css: string; overlay: string; sideways: boolean }) {
  const css = `body{width:${PHOTO.width}px;height:${PHOTO.height}px;overflow:hidden;background:repeating-linear-gradient(92deg,#6d4a30 0 7px,#75523a 7px 15px,#66452c 15px 21px);display:grid;place-items:center;perspective:1900px}.page{flex:none;background:#fbfaf5;box-shadow:0 14px 50px #0009}${look.css}`;
  const body = `${page1(form)}${look.overlay}`;
  const shot = await shoot(browser, form, PHOTO, body, css, true);
  let png: Buffer = shot.png;
  let fields = shot.fields;
  if (look.sideways) {
    // The phone was held sideways: the top of the page points to the left edge of the photo.
    png = await sharp(png).rotate(270).toBuffer();
    const turn = (b: Box | null): Box | null =>
      b && { x1: b.y1, y1: Number((1 - b.x2).toFixed(4)), x2: b.y2, y2: Number((1 - b.x1).toFixed(4)) };
    const turnLine = (l: Line): Line => ({ x1: l.y1, y1: Number((1 - l.x1).toFixed(4)), x2: l.y2, y2: Number((1 - l.x2).toFixed(4)) });
    const turnCorner = (c: Corner): Corner => ({ x: c.y, y: Number((1 - c.x).toFixed(4)) });
    fields = fields.map((f) => ({
      ...f,
      box: turn(f.box),
      ...(f.line ? { line: turnLine(f.line) } : {}),
      option_boxes: f.option_boxes.map(turn),
      outline: f.outline!.map(turnCorner),
      option_outlines: f.option_outlines!.map((o) => o.map(turnCorner)),
    }));
  }
  const file = `${form.id}-photo.jpg`;
  await savePicture(file, await withNoise(png, 13, 80));
  register(form, file, "phone_photo", "made", null, fields, 1);
}

async function printedPdf(browser: Browser, form: MadeForm) {
  const context = await browser.newContext({ viewport: PAGE });
  const page = await context.newPage();
  await page.setContent(html(form, form.pages.map((p) => `<div class="page">${p}</div>`).join(""), ".page{break-after:page}"));
  const pdf = await withoutClock(await page.pdf({ width: `${PAGE.width}px`, height: `${PAGE.height}px`, printBackground: true }));
  const fields = await measure(page, form.fields, ".page");
  await context.close();
  writeFileSync(path.join(forms, `${form.id}.pdf`), pdf);
  await drawPages(form.id, pdf);
  register(form, `${form.id}.pdf`, "pdf_table", "made", null, fields, form.pages.length);
}

/** A PDF remembers the second it was made. Without a fixed date, every rebuild would change the file. */
async function withoutClock(pdf: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(pdf, { updateMetadata: false });
  document.setCreationDate(new Date(0));
  document.setModificationDate(new Date(0));
  return document.save();
}

/** Page pictures for PDFs, so that the app, the eval and the stored answers all use the same bytes. */
async function drawPages(id: string, pdf: Uint8Array): Promise<string[]> {
  const pages = await pdfToPages(new Uint8Array(pdf));
  return pages.map((page, i) => {
    const file = `${id}-page${i + 1}.png`;
    writeFileSync(path.join(forms, file), page.bytes);
    return file;
  });
}

async function download(url: string, name: string): Promise<Buffer> {
  const file = path.join(source, name);
  if (!existsSync(file)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  return readFileSync(file);
}

async function onlyPages(pdf: Buffer, keep: number[]): Promise<Uint8Array> {
  const original = await PDFDocument.load(pdf);
  const copy = await PDFDocument.create({ updateMetadata: false });
  for (const page of await copy.copyPages(original, keep.map((n) => n - 1))) copy.addPage(page);
  return copy.save();
}

function register(
  form: Pick<MadeForm | RealForm, "id" | "language" | "title">,
  file: string,
  kind: Label["kind"],
  origin: Label["origin"],
  from: string | null,
  fields: TruthField[],
  pageCount: number,
) {
  labels[form.id] = { file, kind, origin, source: from, language: form.language, title: form.title, page_count: pageCount, fields };
  console.log(`${form.id}: ${fields.length} fields, ${file}`);
}

async function show(id: string, title: string, about: string, label: Pick<Label, "file" | "page_count"> = labels[id]!) {
  const isPdf = label.file.endsWith(".pdf");
  const pages = isPdf ? Array.from({ length: label.page_count }, (_, i) => `${id}-page${i + 1}.png`) : undefined;
  const thumbnail = `${id}-thumb.jpg`;
  await sharp(path.join(forms, pages?.at(id === "medicare-l564-spanish" ? 1 : 0) ?? label.file))
    .resize(184, 240, { fit: "cover", position: "top" })
    .jpeg({ quality: 78 })
    .toFile(path.join(forms, thumbnail));
  gallery.push({ file: label.file, thumbnail, title, about, ...(pages ? { pages } : {}) });
}

// ---------------------------------------------------------------------------

const browser = await chromium.launch({ channel: "chrome" });
try {
  await Promise.all([
    cleanScan(browser, clinicIntake(), "clean_scan"),
    cleanScan(browser, schoolArabic(), "clean_scan"),
    cleanScan(browser, addressChange(), "handwritten"),
    cleanScan(browser, prizeScam(), "scam"),
    printedPdf(browser, foodBenefits()),
    phonePhoto(browser, rentHelp(), {
      css: ".page{transform:rotateX(11deg) rotateY(-7deg) rotateZ(-2.2deg) scale(.9)}.glare{position:absolute;left:46%;top:25%;width:520px;height:300px;transform:rotate(-24deg);background:radial-gradient(closest-side,#fffffff2 0 30%,#ffffffb3 55%,#fff0);filter:blur(5px)}.shade{position:absolute;inset:0;background:linear-gradient(200deg,#0000 45%,#00000059)}",
      overlay: '<div class="shade"></div><div class="glare"></div>',
      sideways: false,
    }),
    phonePhoto(browser, schoolBus(), {
      css: ".page{transform:rotateX(-8deg) rotateY(9deg) rotateZ(3deg) scale(.9)}.shade{position:absolute;inset:0;background:radial-gradient(circle at 78% 88%,#000000a6 0 12%,#0000 52%)}",
      overlay: '<div class="shade"></div>',
      sideways: true,
    }),
  ]);
  await browser.close();

  const english = medicareEnglish();
  const [page2] = await pdfToPages(new Uint8Array(await download("https://www.cms.gov/medicare/cms-forms/cms-forms/downloads/cms-l564e.pdf", "cms-l564e.pdf")), [2]);
  await savePicture(`${english.id}.jpg`, await withNoise(Buffer.from(page2!.bytes), 9, 86));
  register(english, `${english.id}.jpg`, "clean_scan", "real", english.source, english.fields, 1);

  const spanish = medicareSpanish();
  const spanishPdf = await download("https://www.cms.gov/medicare/cms-forms/cms-forms/downloads/cms-l564s.pdf", "cms-l564s.pdf");
  writeFileSync(path.join(forms, `${spanish.id}.pdf`), spanishPdf);
  await drawPages(spanish.id, spanishPdf);
  register(spanish, `${spanish.id}.pdf`, "pdf", "real", spanish.source, spanish.fields, 3);

  const w4 = taxW4();
  const w4Pdf = await onlyPages(await download("https://www.irs.gov/pub/irs-pdf/fw4.pdf", "fw4-2027.pdf"), [1]);
  writeFileSync(path.join(forms, `${w4.id}.pdf`), w4Pdf);
  await drawPages(w4.id, w4Pdf);
  register(w4, `${w4.id}.pdf`, "pdf", "real", w4.source, w4.fields, 1);
} finally {
  await browser.close();
}

await show("clinic-intake", "Clinic: new patient", "Clean scan with consent boxes");
// Not one of the labelled forms: a photo from samples/hard, about which the two readers really disagreed.
copyFileSync(path.join(root, "hard/corrected-3.jpg"), path.join(forms, "corrected-number.jpg"));
await show("corrected-number", "Credit union: corrected number", "One digit written over another. The two readers disagree", { file: "corrected-number.jpg", page_count: 1 });
await show("rent-help", "City: emergency rent help", "Phone photo with glare");
await show("medicare-l564", "Medicare: proof of employment", "Real federal form, half of it for the employer");
await show("medicare-l564-spanish", "Medicare: empleo (español)", "Real federal form in Spanish, 3 pages");
await show("school-arabic", "School enrolment in Arabic", "Right-to-left form");
await show("food-benefits", "Food benefits", "PDF with tables, 2 pages");
await show("address-change", "Credit union: new address", "Partly filled in by hand");
await show("prize-scam", "“You have won a prize”", "A scam that asks for passwords and gift cards");

const order = ["clinic-intake", "medicare-l564", "tax-w4", "medicare-l564-spanish", "school-arabic", "rent-help", "school-bus", "food-benefits", "address-change", "prize-scam"];
const sorted = Object.fromEntries(order.map((id) => [id, labels[id]!]));
writeFileSync(path.join(root, "labels.json"), `${JSON.stringify(sorted, null, 1)}\n`);
writeFileSync(path.join(root, "gallery.json"), `${JSON.stringify(gallery, null, 2)}\n`);

// Two pictures that must be refused, each with its own message.
mkdirSync(path.join(root, "not-forms"), { recursive: true });
await sharp(path.join(forms, "clinic-intake.jpg")).blur(26).modulate({ brightness: 0.45 }).jpeg({ quality: 70 }).toFile(path.join(root, "not-forms", "too-blurred.jpg"));
const receipt = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1500"><rect width="900" height="1500" fill="#d9d4c8"/><rect x="190" y="70" width="520" height="1360" fill="#fff"/><g font-family="Courier New" font-size="30" fill="#222"><text x="300" y="160" font-size="42">CORNER CAFE</text><text x="250" y="260">2 COFFEE        6.40</text><text x="250" y="310">1 TOAST         3.10</text><text x="250" y="360">1 ORANGE JUICE  2.90</text><text x="250" y="460">TOTAL          12.40</text><text x="250" y="510">CASH           20.00</text><text x="250" y="560">CHANGE          7.60</text><text x="300" y="700">THANK YOU!</text></g></svg>`;
await sharp(Buffer.from(receipt)).jpeg({ quality: 85 }).toFile(path.join(root, "not-forms", "receipt.jpg"));
console.log(`${Object.values(sorted).reduce((n, l) => n + l.fields.length, 0)} labelled fields in ${order.length} forms`);
