/**
 * Puts files the browser needs into /public: the pdf.js worker with its fonts, and the
 * sample forms. Runs before `dev` and `build`, so nothing is stored twice in git.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const pdfjs = path.join(root, "node_modules", "pdfjs-dist");
const target = path.join(root, "public", "pdfjs");

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
// The build for older browsers, like the one that lib/client/pages.ts loads. It still expects two functions from
// 2023 and 2024. Without the second one, parts of a page would be missing. `npm run e2e -- old:` tests this.
const missing = `Promise.withResolvers??=function(){let a,b;const promise=new this((x,y)=>{a=x;b=y});return{promise,resolve:a,reject:b}};
ArrayBuffer.prototype.transferToFixedLength??=function(size=this.byteLength){const copy=new Uint8Array(size);copy.set(new Uint8Array(this,0,Math.min(size,this.byteLength)));return copy.buffer};
`;
const worker = readFileSync(path.join(pdfjs, "legacy", "build", "pdf.worker.min.mjs"), "utf8");
writeFileSync(path.join(target, "pdf.worker.min.mjs"), missing + worker);
for (const folder of ["standard_fonts", "cmaps", "wasm"]) {
  cpSync(path.join(pdfjs, folder), path.join(target, folder), { recursive: true });
}

const samples = path.join(root, "samples", "forms");
if (existsSync(samples)) {
  const samplesTarget = path.join(root, "public", "samples");
  rmSync(samplesTarget, { recursive: true, force: true });
  cpSync(samples, samplesTarget, { recursive: true });
}
