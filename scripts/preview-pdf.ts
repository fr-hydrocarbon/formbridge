/** Draws the pages of a PDF as PNG files, to look at them: tsx scripts/preview-pdf.ts <file.pdf> <folder> */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pdfToPages } from "./lib/node-pages";

const [file, folder] = process.argv.slice(2);
if (!file || !folder) throw new Error("Usage: tsx scripts/preview-pdf.ts <file.pdf> <folder>");
mkdirSync(folder, { recursive: true });
const pages = await pdfToPages(new Uint8Array(readFileSync(file)));
pages.forEach((page, i) => {
  const out = path.join(folder, `${path.basename(file, ".pdf")}-${i + 1}.png`);
  writeFileSync(out, page.bytes);
  console.log(out, `${page.width}x${page.height}`, `${Math.round(page.bytes.length / 1024)} KB`);
});
