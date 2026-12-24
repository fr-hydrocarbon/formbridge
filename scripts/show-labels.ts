/**
 * Makes one sheet for each sample page, so a person can check the ground truth by eye:
 * npx tsx scripts/show-labels.ts [form ...]
 *
 * On the left the page with every labelled space outlined and numbered, on the right what the
 * label says about each number. Blue is for the person, red for someone else, orange is one tick
 * box of a choice. Needs Google Chrome. The sheets go to .cache/labels.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import sharp from "sharp";
import type { Box, FieldType } from "@/lib/form/schema";
import { loadLabels, pagesOf, turnFields, turnPicture, type Label } from "./lib/labels";
import type { NodePage } from "./lib/node-pages";
import type { Corner, TruthField } from "./samples/paper";

const out = path.resolve(import.meta.dirname, "../.cache/labels");
const WIDTH = 1000;
const SHARPNESS = 1.6;
const BLUE = "#1d4ed8";
const RED = "#c81e1e";
const ORANGE = "#d95f02";
const TYPES: Record<FieldType, string> = {
  text: "text",
  long_text: "longer text",
  date: "date",
  number: "number",
  money: "amount of money",
  phone: "phone number",
  email: "email",
  address: "address",
  id_number: "ID or account number",
  checkbox: "one tick box",
  choice_one: "choose one",
  choice_many: "choose any",
  signature: "signature or its date",
};

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cornersOf = ({ x1, y1, x2, y2 }: Box): Corner[] => [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];

/** The sideways photo is shown upright. Its writing runs up the page, so a line's end is above its start. */
async function upright(page: NodePage, fields: TruthField[]): Promise<{ page: NodePage; fields: TruthField[] }> {
  const [from, to] = fields.find((f) => f.outline)?.outline ?? [];
  if (!from || !to || Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)) return { page, fields };
  const degrees = to.y < from.y ? 90 : 270;
  return { page: await turnPicture(page, degrees), fields: turnFields(fields, degrees) };
}

function drawing(fields: TruthField[], height: number, rtl: boolean): string {
  const shape = (corners: Corner[], colour: string) =>
    `<polygon points="${corners.map((c) => `${(c.x * WIDTH).toFixed(1)},${(c.y * height).toFixed(1)}`).join(" ")}" fill="${colour}20" stroke="${colour}" stroke-width="1.5"/>`;
  const number = (at: Corner, dx: number, anchor: "start" | "end", colour: string, n: number) =>
    `<text x="${(at.x * WIDTH + dx).toFixed(1)}" y="${(at.y * height - 4).toFixed(1)}" text-anchor="${anchor}" fill="${colour}">${n}</text>`;
  return fields
    .map((f, i) => {
      const colour = f.filled_by === "someone_else" ? RED : BLUE;
      const corners = f.outline ?? (f.box ? cornersOf(f.box) : []);
      const options = f.option_outlines ?? f.option_boxes.flatMap((b) => (b ? [cornersOf(b)] : []));
      if (corners.length === 0) return "";
      const byX = [...corners].sort((a, b) => a.x - b.x);
      const right = byX.slice(2).sort((a, b) => b.y - a.y)[0]!;
      const left = byX.slice(0, 2).sort((a, b) => b.y - a.y)[0]!;
      // Beside a tick box, on the side without its words. Elsewhere at the end of the line, where little is written.
      const tag =
        f.type !== "checkbox" && f.options.length === 0
          ? number(right, -4, "end", colour, i + 1)
          : rtl
            ? number(right, 4, "start", colour, i + 1)
            : number(left, -4, "end", colour, i + 1);
      return shape(corners, colour) + options.map((o) => shape(o, ORANGE)).join("") + tag;
    })
    .join("");
}

function row(f: TruthField, i: number): string {
  const facts = [
    TYPES[f.type],
    f.cells ? `${f.cells} boxes, one for each character` : "",
    f.required ? "<b>required</b>" : "",
    f.consent ? "<b>agreeing or signing</b>" : "",
    f.filled_by === "someone_else" ? `<b style="color:${RED}">for someone else</b>` : "",
    f.value === null ? "" : `<b>already filled in:</b> <q dir="auto">${escape(f.value)}</q>`,
  ].filter(Boolean);
  const options = f.options.length ? `<div class="options">${f.options.map((o) => `<span dir="auto">☐ ${escape(o)}</span>`).join("")}</div>` : "";
  return `<li><b class="n" style="color:${f.filled_by === "someone_else" ? RED : BLUE}">${i + 1}</b><div><div class="question" dir="auto">${escape(f.label)}</div>${options}<div class="facts">${facts.join(" · ")}</div></div></li>`;
}

async function sheet(label: Label, number: number, picture: NodePage): Promise<{ name: string; html: string }> {
  const { page, fields } = await upright(picture, label.fields.filter((f) => f.page === number));
  const jpeg = await sharp(page.bytes).resize({ width: WIDTH * SHARPNESS }).jpeg({ quality: 88 }).toBuffer();
  const height = Math.round((WIDTH * page.height) / page.width);
  const html = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
body{width:1660px;padding:14px;background:#fff;color:#111;font:13px/1.35 "Segoe UI",Arial,sans-serif}
header{margin-bottom:10px;font-size:14px}h1{display:inline;margin-right:14px;font-size:20px}
main{display:flex;gap:18px;align-items:start}
.page{position:relative;flex:none;width:${WIDTH}px;height:${height}px;outline:1px solid #999}
.page img,.page svg{position:absolute;inset:0;width:100%;height:100%}
svg text{font:700 13px Arial;paint-order:stroke;stroke:#fff;stroke-width:4px;stroke-linejoin:round}
ol{flex:1;list-style:none}li{display:flex;gap:9px;padding:4px 0;border-bottom:1px solid #ddd}
.n{flex:none;width:22px;text-align:right}li>div{flex:1}.question{font-weight:600}.facts{color:#444}
.options{display:flex;flex-wrap:wrap;gap:0 14px;color:${ORANGE}}
</style><header><h1>${label.id}, page ${number}</h1>Blue: the person fills it in. <span style="color:${RED}">Red: someone else does.</span> <span style="color:${ORANGE}">Orange: one choice to tick.</span></header>
<main><div class="page"><img src="data:image/jpeg;base64,${jpeg.toString("base64")}"><svg viewBox="0 0 ${WIDTH} ${height}">${drawing(fields, height, label.language === "ar")}</svg></div><ol>${fields.map(row).join("")}</ol></main>`;
  return { name: `${label.id}-${number}.jpg`, html };
}

mkdirSync(out, { recursive: true });
const wanted = process.argv.slice(2);
const labels = loadLabels().filter((l) => wanted.length === 0 || wanted.includes(l.id));
const browser = await chromium.launch({ channel: "chrome" });
try {
  await Promise.all(
    labels.map(async (label) => {
      const pictures = await pagesOf(label);
      for (const number of [...new Set(label.fields.map((f) => f.page))]) {
        const { name, html } = await sheet(label, number, pictures[number - 1]!);
        const page = await browser.newPage({ viewport: { width: 1660, height: 900 }, deviceScaleFactor: SHARPNESS });
        await page.setContent(html);
        await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
        await page.screenshot({ path: path.join(out, name), type: "jpeg", quality: 84, fullPage: true });
        await page.close();
        console.log(path.join(out, name));
      }
    }),
  );
} finally {
  await browser.close();
}
