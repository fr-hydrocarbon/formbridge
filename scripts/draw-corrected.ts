/**
 * Draws samples/hard: the handwritten form as a phone photo, with digits that somebody corrected
 * by writing over them. npx tsx scripts/draw-corrected.ts
 *
 * These photos are not part of the measurement. They show where two readers can go wrong, and the
 * film uses the third one. The handwriting and the photo are simulated, like all the others.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { addressChange } from "./samples/made-forms";
import { BASE_CSS } from "./samples/paper";

/** The answer with # in place of the digit, the digit that was there first, and the one written over it. */
type Correction = [answer: string, first: string, second: string];
const PHOTOS: Record<string, Correction>[] = [
  { member_no: ["400718#6", "8", "3"], new_zip: ["970#0", "8", "3"] },
  { member_no: ["4007183#", "8", "6"], cell: ["503-555-0#48", "7", "1"] },
  { member_no: ["4007#836", "7", "1"], new_zip: ["970#0", "5", "3"] },
];
const PHOTO = { width: 828, height: 1104 };
const CSS = `body{width:${PHOTO.width}px;height:${PHOTO.height}px;overflow:hidden;background:repeating-linear-gradient(92deg,#8d6a4c 0 7px,#957254 7px 15px,#866347 15px 21px);display:grid;place-items:center;perspective:1900px}
.page{flex:none;background:#fbfaf5;box-shadow:0 14px 50px #0007;transform:rotateX(9deg) rotateY(-5deg) rotateZ(-1.8deg) scale(.93)}
.lamp{position:absolute;inset:0;background:radial-gradient(circle at 70% 12%,#fff3d800 0 25%,#3a2a1433 95%)}
.fix{position:relative;display:inline-block}.fix i{font-style:normal;position:absolute;left:0;top:0;-webkit-text-stroke:.7px #1d2c86}`;

const folder = path.resolve(import.meta.dirname, "../samples/hard");
mkdirSync(folder, { recursive: true });
const form = addressChange();
const browser = await chromium.launch({ channel: "chrome" });
await Promise.all(
  PHOTOS.map(async (corrections, i) => {
    const page = await browser.newPage({ viewport: PHOTO, deviceScaleFactor: 2 });
    await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><style>${BASE_CSS}${form.css}${CSS}</style><body><div class="page">${form.pages[0]}</div><div class="lamp"></div></body></html>`);
    await page.evaluate((all) => {
      for (const [id, [answer, first, second]] of Object.entries(all)) {
        const [before, after] = answer.split("#");
        document.querySelector(`[data-field="${id}"] .hand`)!.innerHTML = `${before}<span class="fix">${first}<i>${second}</i></span>${after}`;
      }
    }, corrections);
    await page.evaluate(() => document.fonts.ready);
    const file = path.join(folder, `corrected-${i + 1}.jpg`);
    await sharp(await page.screenshot({ type: "png" })).flatten({ background: "#fff" }).blur(0.7).jpeg({ quality: 78 }).toFile(file);
    console.log(path.relative(process.cwd(), file));
  }),
);
await browser.close();