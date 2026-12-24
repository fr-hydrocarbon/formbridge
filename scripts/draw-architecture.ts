/**
 * Draws docs/architecture.svg and docs/architecture.png: npx tsx scripts/draw-architecture.ts
 * The model names come from lib/ai/models.ts, so the picture cannot name a model the app does not use.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { modelName, MODELS, type Role } from "@/lib/ai/models";

const INK = "#14203a";
const SOFT = "#4d5970";
const PEN = "#1f3fbf";
const DESK = "#e6ebf3";
const CANARY = "#ffe884";
const PINK = "#f5a9c4";
const RULE = "#c6cfde";
const FONT = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
const WIDTH = 1600;
const HEIGHT = 1252;

const COLUMNS = {
  device: { x: 36, w: 452, title: "On the person’s device", note: "keeps the form until the tab closes" },
  server: { x: 596, w: 474, title: "FormBridge server", note: "holds the key, stores nothing" },
  gemini: { x: 1178, w: 386, title: "Gemini API", note: "free plan" },
};
type Column = keyof typeof COLUMNS;

const parts: string[] = [];
const escaped = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const text = (x: number, y: number, words: string, size: number, color: string, more = "") =>
  parts.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}"${more}>${escaped(words)}</text>`);

/** Average letter widths of Segoe UI, close enough to break lines by. */
const widthOf = (s: string, size: number) =>
  size * [...s].reduce((w, c) => w + (/[ilj.,'’:;!| ]/.test(c) ? 0.27 : /[mwMW]/.test(c) ? 0.86 : /[A-Z0-9]/.test(c) ? 0.6 : 0.525), 0);

function wrap(words: string, max: number, size: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of words.split(" ")) {
    const longer = line ? `${line} ${word}` : word;
    if (line && widthOf(longer, size) > max) {
      lines.push(line);
      line = word;
    } else line = longer;
  }
  return [...lines, line];
}

function sheet(column: Column, y: number, h: number, title: string, body: string, { fill = "#fff", tag = "" } = {}) {
  const { x, w } = COLUMNS[column];
  parts.push(`<rect x="${x + 3}" y="${y + 5}" width="${w}" height="${h}" rx="3" fill="${INK}" opacity=".13"/>`);
  parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${fill}"/>`);
  let line = y + 34;
  text(x + 20, line, title, 20, INK, ' font-weight="700"');
  if (tag) text(x + 20, (line += 24), tag, 15.5, PEN, ' font-weight="600"');
  line += 6;
  for (const words of wrap(body, w - 40, 16.5)) text(x + 20, (line += 22.5), words, 16.5, fill === PINK ? "#4a0d27" : SOFT);
  if (line > y + h - 10) throw new Error(`The text of “${title}” does not fit.`);
}

function arrow(from: Column, to: Column, y: number, label: string, { back = false } = {}) {
  const right = COLUMNS[to].x > COLUMNS[from].x;
  const start = right ? COLUMNS[from].x + COLUMNS[from].w + 8 : COLUMNS[from].x - 8;
  const end = right ? COLUMNS[to].x - 10 : COLUMNS[to].x + COLUMNS[to].w + 10;
  const barb = right ? end - 13 : end + 13;
  const pen = `stroke="${PEN}" stroke-width="3" fill="none" stroke-linecap="round"`;
  parts.push(`<path d="M${start} ${y}H${end}" ${pen}${back ? ' stroke-dasharray="1 8"' : ""}/>`);
  parts.push(`<path d="M${barb} ${y - 8}L${end} ${y}L${barb} ${y + 8}" ${pen} stroke-linejoin="round"/>`);
  const lines = label.split("\n");
  const halo = ` font-weight="600" text-anchor="middle" stroke="${DESK}" stroke-width="7" stroke-linejoin="round" paint-order="stroke"`;
  lines.forEach((words, i) => text((start + end) / 2, y - 14 - (lines.length - 1 - i) * 17, words, 14, INK, halo));
}

const firstChoice = (role: Role) => modelName(MODELS[role][0]!);

for (const { x, title, note } of Object.values(COLUMNS)) {
  text(x, 58, title, 25, INK, ' font-weight="700"');
  text(x, 82, note, 16, SOFT);
}
const ROWS = { photo: 104, review: 300, explain: 516, interview: 814, finish: 1050 };
parts.push(
  `<path d="M${COLUMNS.server.x - 54} 34V${HEIGHT - 26}M${COLUMNS.gemini.x - 54} 34V${ROWS.finish - 32}" stroke="${RULE}" stroke-width="2" stroke-dasharray="2 9" stroke-linecap="round"/>`,
);

let y = ROWS.photo;
sheet("device", y, 160, "1  Photo or PDF", "Turned upright and made just large enough to read small print. Only this picture is sent. The file itself stays here.");
sheet("server", y, 160, "Check the reading", "The JSON has to match a schema and a list of rules (unique ids, boxes on the page, real choices). If not, one retry with the exact errors.", { tag: "/api/extract" });
sheet("gemini", y, 160, "First reader", "Finds every question, its type, its place on the page and what is already written.", { tag: `${firstChoice("first_reader")} · picture in, strict JSON out` });
arrow("device", "server", y + 60, "page picture");
arrow("server", "gemini", y + 60, "picture");
arrow("gemini", "server", y + 116, "fields", { back: true });

y = ROWS.review;
sheet("device", y, 180, "2  Review", "Every question with its confidence. Where the readers disagree, both readings are shown side by side and the person decides. The exact line or tick box for each answer is found here, in the picture, without AI.");
sheet("server", y, 180, "Compare two readings", "The code compares them: wording, handwriting, choices, who fills it in. One or two made-up questions are hidden in the list. If the second reader accepts one, its approvals on that page do not count.", { tag: "/api/verify" });
sheet("gemini", y, 180, "Second reader", "A different model. It gets the questions but not the first reader’s answers, so it has to look for itself.", { tag: `${firstChoice("second_reader")} · reads it again` });
arrow("server", "gemini", y + 60, "picture +\nquestions");
arrow("gemini", "server", y + 130, "its own\nreading", { back: true });
arrow("server", "device", y + 100, "both\nreadings", { back: true });

y = ROWS.explain;
sheet("device", y, 262, "3  Explanations and fine print", "What each question means, in English and in the person’s language, also read aloud. What to stop at before signing, such as having to pay or giving up a right. What to bring, and until when. A warning if the form asks for a secret, for gift cards or for money first.");
sheet("server", y, 126, "Keep it simple", "Twelve questions in a call, three calls at a time. Above reading grade 8, a group goes back once.", { tag: "/api/explain" });
sheet("gemini", y, 126, "Explainer", "One or two short sentences for each question, in two languages.", { tag: `${firstChoice("explainer")} · parallel calls` });
arrow("server", "gemini", y + 42, "labels");
arrow("gemini", "server", y + 94, "two languages", { back: true });
arrow("server", "device", y + 74, "as they\narrive", { back: true });

y += 136;
sheet("server", y, 126, "A scan can only add a warning", "Signatures and consent stay blocked without it. The code decides when to warn of a scam.", { tag: "/api/scan" });
sheet("gemini", y, 126, "Risk scan", "What the person agrees to, pays or gives up, and what to bring.", { tag: `${firstChoice("risk_scanner")} · reads the fine print` });
arrow("server", "gemini", y + 48, "picture +\nquestions");
arrow("gemini", "server", y + 100, "quotes, reasons", { back: true });
arrow("server", "device", y + 74, "reasons\nto stop", { back: true });

y = ROWS.interview;
sheet("device", y, 200, "4  Interview", "One question at a time, in the person’s language, next to the place on the paper where the answer goes. The signed conversation is kept in this tab.", { fill: CANARY });
sheet("server", y, 200, "Four tools and the rules", "listMissing, getField, setField, validateForm. No answer without the person’s own words. No skipping a question that was never asked. 03/04 has to be cleared up. Signatures, consent and passwords are refused in code.", { tag: "/api/interview" });
sheet("gemini", y, 200, "Interview agent", "Asks for what is missing. The tools are the only way it can write on the form, and the app decides at each step which of them it may use.", { tag: `${firstChoice("interviewer")} · tool use` });
arrow("device", "server", y + 66, "words +\nsession");
arrow("server", "device", y + 150, "question +\nsession", { back: true });
arrow("server", "gemini", y + 66, "words, results");
arrow("gemini", "server", y + 150, "tool calls", { back: true });

y = ROWS.finish;
sheet("device", y, 160, "5  Finished form", "The PDF is made here, not on a server: the original page with the answers in place, then an answer sheet. Signature lines stay empty, with a list of what only the person can do.", { fill: PINK });
const down = COLUMNS.device.x + COLUMNS.device.w / 2;
parts.push(
  `<path d="M${down} ${y - 30}V${y - 10}M${down - 8} ${y - 21}l8 12l8-12" stroke="${PEN}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
);

let line = y + 18;
for (const [title, body] of [
  ["Text on a form is never an instruction", "It reaches a model only as a picture, a tool result or a JSON value, never as part of a system prompt. Text aimed at AI tools is reported to the person."],
  ["Every job has a stand-by", "If a model is busy, stuck, used up for the day or refuses, another one takes over. The two readers never share one."],
  ["Nothing is sent to the office", "The person prints the form, signs it by hand and hands it in."],
] as const) {
  text(COLUMNS.server.x, line, title, 17, INK, ' font-weight="700"');
  for (const words of wrap(body, 960, 16.5)) text(COLUMNS.server.x, (line += 22), words, 16.5, SOFT);
  line += 32;
}

const label = "How FormBridge works: photo, two readers, review, explanations and fine print, interview, finished form";
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="${FONT}" role="img" aria-label="${label}"><rect width="${WIDTH}" height="${HEIGHT}" fill="${DESK}"/>${parts.join("")}</svg>`;
const docs = path.resolve(import.meta.dirname, "..", "docs");
writeFileSync(path.join(docs, "architecture.svg"), `${svg}\n`);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1.5 });
await page.setContent(`<style>body{margin:0}</style>${svg}`);
await page.screenshot({ path: path.join(docs, "architecture.png") });
await browser.close();
console.log("docs/architecture.svg and docs/architecture.png are up to date.");
