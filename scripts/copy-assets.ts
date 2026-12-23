/**
 * Puts files the browser needs into /public: the pdf.js worker with its fonts, and the
 * sample forms. Runs before `dev` and `build`, so nothing is stored twice in git.
 */
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const pdfjs = path.join(root, "node_modules", "pdfjs-dist");
const target = path.join(root, "public", "pdfjs");

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(path.join(pdfjs, "build", "pdf.worker.min.mjs"), path.join(target, "pdf.worker.min.mjs"));
for (const folder of ["standard_fonts", "cmaps", "wasm"]) {
  cpSync(path.join(pdfjs, folder), path.join(target, folder), { recursive: true });
}

const samples = path.join(root, "samples", "forms");
if (existsSync(samples)) {
  const samplesTarget = path.join(root, "public", "samples");
  rmSync(samplesTarget, { recursive: true, force: true });
  cpSync(samples, samplesTarget, { recursive: true });
}
