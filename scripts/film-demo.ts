/**
 * Films the demo: a script uses the real app the way a person would, with a pointer that can be
 * seen. Waiting is cut out, and the film says so. The words to speak become captions.
 *
 *   npm run build && npm run film              A script plays the AI. For trying out the timing.
 *   npm run build && npm run film -- --real    The real AI, about 45 free requests. This one can be published.
 *   npm run film -- --real numbers             Films only this scene again and puts the film together anew.
 *
 * Needs Google Chrome and ffmpeg. Film, captions and the text to speak go to .cache/film.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import path from "node:path";
import { chromium, type Locator, type Page } from "playwright-core";
import { loadLanguage, translator } from "@/lib/i18n/strings";
import { startFakeGemini } from "../tests/helpers/fake-gemini";
import { Film, joinScenes, VIEWPORT } from "./lib/film";
import { loadLabels } from "./lib/labels";
import { pdfToPages } from "./lib/node-pages";
import { MARIA, sayingFor } from "./lib/people";
import { DESK, NUMBER, NUMBER_IS, photographForm } from "./lib/photo";
import { headline, type EvalResult } from "./lib/report";
import { createStandIn } from "./lib/stand-in";
import { answersOf, rightButton } from "./lib/visitor";

type Scene = (film: Film, page: Page) => Promise<void>;
const scenes = { paper, clinic, scam, numbers } satisfies Record<string, Scene>;
type SceneName = keyof typeof scenes;
const order = Object.keys(scenes) as SceneName[];

const real = process.argv.includes("--real");
const wanted = process.argv.slice(2).filter((word) => !word.startsWith("--"));
const unknown = wanted.filter((word) => !order.includes(word as SceneName));
if (unknown.length) throw new Error(`There is no scene ${unknown.join(", ")}. There are: ${order.join(", ")}`);
const chosen = order.filter((name) => !wanted.length || wanted.includes(name));

const root = path.resolve(import.meta.dirname, "..");
const folder = path.join(root, ".cache/film", real ? "real" : "rehearsal");
if (!existsSync(path.join(root, ".next/BUILD_ID"))) throw new Error("Run npm run build first");

const labels = loadLabels();
const clinicForm = labels.find((l) => l.id === "clinic-intake")!;
/** A take in which the readers agree has nothing to show about disagreeing. */
class NothingToShow extends Error {}
const MOST_TAKES = 6;
await loadLanguage("es");
const t = translator("es");

const site = `http://127.0.0.1:${await freePort()}`;
const ai = real ? null : await startFakeGemini((await createStandIn({ paceMs: 400 })).respond);
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", new URL(site).port], {
  cwd: root,
  stdio: "ignore",
  env: {
    ...process.env,
    ...(ai ? { GEMINI_BASE_URL: ai.url, GEMINI_API_KEY: "test-key-not-real", GEMINI_PAID: "" } : { GEMINI_BASE_URL: "" }),
    FORMBRIDGE_DEV_CACHE: "", // Every take is really read. A stored answer would make the app look faster than it is.
  },
});
for (let i = 0; i < 120 && !(await fetch(`${site}/api/status`).catch(() => null))?.ok; i++) await new Promise((r) => setTimeout(r, 250));

/** Pages of the film that are not the app. They use its colours and letters. */
const cards = new Map<string, string>();
const home = await (await fetch(site)).text();

const browser = await chromium.launch({ channel: "chrome" });
try {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    locale: "en-US",
    acceptDownloads: true,
    extraHTTPHeaders: { "x-vercel-ip-country": "US", "x-forwarded-for": "10.0.0.77" },
  });
  await context.route(`${site}/film/**`, (route) => route.fulfill({ contentType: "text/html", body: cards.get(new URL(route.request().url()).pathname) ?? "" }));
  for (let i = 0, take = 1; i < chosen.length; ) {
    const name = chosen[i]!;
    const page = await context.newPage();
    page.setDefaultTimeout(real ? 300_000 : 20_000);
    page.on("dialog", (dialog) => void dialog.accept());
    const film = await Film.start(page, path.join(folder, name));
    try {
      await scenes[name](film, page);
      console.log(`${name}: ${Math.round(await film.finish())} s${take > 1 ? `, take ${take}` : ""}`);
      i++;
      take = 1;
    } catch (error) {
      if (!(error instanceof NothingToShow) || ++take > MOST_TAKES) throw error;
      console.log(`${name}: ${error.message} Once more.`);
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
  await ai?.close();
}

const missing = order.filter((name) => !existsSync(path.join(folder, name, "scene.json")));
if (missing.length) console.log(`Not put together yet. Still to film: ${missing.join(", ")}`);
else {
  const { file, seconds } = real ? joinScenes(folder, order, "formbridge-demo", "medium") : joinScenes(folder, order, "rehearsal", "ultrafast");
  console.log(`${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")} minutes. ${path.relative(root, file)}`);
  if (seconds < 150 || seconds > 170) console.log("It should be between 2:30 and 2:50.");
  if (!real) console.log("A script played the AI, and the film shows the Test mode label. Do not publish this one.");
}
process.exit(0);

// ---------------------------------------------------------------------------
// Scenes
// ---------------------------------------------------------------------------

/** The problem: a form on a table, closer and closer to the hard parts. */
async function paper(film: Film, page: Page): Promise<void> {
  await show(
    page,
    card(
      `body{${DESK};display:grid;place-items:center}
       .paper{width:700px;box-shadow:0 14px 50px #0009;transform-origin:50% 0;animation:look 15s ease-in-out forwards}
       @keyframes look{0%,14%{transform:rotate(-1.2deg)}48%,56%{transform:rotate(-1.2deg) translateY(-1010px) scale(2.75)}88%,100%{transform:rotate(-1.2deg) translateY(-1660px) scale(2.75)}}
       .source{position:fixed;right:24px;bottom:20px;padding:8px 18px;border-radius:4px;background:#14203a;color:#fff;font-size:20px;opacity:0;transition:opacity .4s}`,
      `<img class="paper" src="/samples/clinic-intake.jpg" alt=""><p class="source">KFF Survey on Racism, Discrimination and Health, 2023</p>`,
    ),
  );
  await film.action();
  film.say("This is a form from a clinic. If you read slowly, or are still learning English, this page can stand between you and a doctor.");
  await film.finishSpeaking(0);
  await page.locator(".source").evaluate((source: HTMLElement) => {
    source.style.opacity = "1";
  });
  film.say("In a KFF survey, 34% of adults with limited English said that made health forms hard to fill out.");
  await film.finishSpeaking();
}

/** The button beside the number that was meant. If neither reader has it, she wants to be asked. */
async function rightNumber(decision: Locator): Promise<Locator> {
  const bare = (words: string) => [...words.replace(/[\s-]/g, "")];
  for (const card of await decision.locator(".reading-card").all()) {
    const shown = bare(await card.locator("b").innerText()); // Digits that both read the same are masked.
    const meant = bare(NUMBER_IS);
    if (shown.length === meant.length && shown.every((c, i) => c === "•" || c === meant[i])) return card.getByRole("button");
  }
  return decision.locator(".link");
}

/** From a photo to a finished form. The only scene that needs the AI. */
async function clinic(film: Film, page: Page): Promise<void> {
  const button = (key: Parameters<typeof t>[0]) => page.getByRole("button", { name: t(key), exact: true });
  // The script that plays the AI only knows the samples.
  const photo = real ? await photographForm(browser) : readFileSync(path.join(root, "samples/forms/clinic-intake.jpg"));

  await page.goto(site);
  await film.action();
  film.say("FormBridge speaks 15 languages. It starts with yours, and with a photo of the form.");
  await film.hold(0.8);
  await film.click(page.getByRole("button", { name: "Español", exact: true }));
  await page.locator("main.add").waitFor();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), film.click(button("chooseFile"))]);
  await chooser.setFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: photo });
  await page.locator(".drafts li").waitFor();
  await film.scrollTo(page.locator(".promise"), 0.7);
  await film.click(page.locator(".promise input"));
  await film.click(button("readMyForm"));

  await page.locator(".lane--working").first().waitFor();
  film.say("One AI model reads every question. A second one reads the page again, without seeing the first one's answers. Then the code compares.");
  await film.hold(4);
  await film.cut(() => page.locator("main.review, .reading .error-note").first().waitFor());
  const failed = page.locator(".reading .error-note");
  if (await failed.isVisible()) throw new Error(`Reading failed: ${await failed.innerText()}`);
  await film.finishSpeaking(0);

  const open = page.locator(".decision");
  const label = clinicForm.fields.find((f) => f.id === NUMBER.field)!.label;
  const doubt = real ? page.locator(".field", { hasText: label }).locator(".decision") : open.first();
  if (!(await doubt.isVisible())) throw new NothingToShow("The two readers read the corrected digit the same way.");
  film.say("Here somebody wrote one digit over another, and the two do not read the same. The app does not pick. You look at your paper, and you decide.");
  await film.scrollTo(doubt, 1.2);
  await film.pointAt(doubt, 0.9);
  await film.hold(4);
  await film.click(real ? await rightNumber(doubt) : await rightButton(doubt, clinicForm));
  await film.finishSpeaking();
  await film.cut(async () => {
    while ((await open.count()) > 0) await (await rightButton(open.first(), clinicForm)).click();
  });
  await film.click(button("startQuestions"));

  const next = answersOf(clinicForm, MARIA);
  type Asked = ReturnType<typeof next>;
  const ready = () => page.locator(".question, .interview-talk .error-note").first().waitFor();
  const question = async (): Promise<Asked> => {
    const error = page.locator(".interview-talk .error-note");
    if (await error.isVisible()) throw new Error(`Interview failed: ${await error.innerText()}`);
    return next(await page.locator(".caption b").innerText());
  };
  /** Until the agent has thought about the answer and asks the next question. */
  const answered = async () => {
    await page.locator(".interview-talk .working").waitFor({ state: "detached" });
    await ready();
  };
  /** Answers without the camera until one of these questions comes up. Says how many are left out. */
  const goOnTo = async (...fields: string[]): Promise<Asked | null> => {
    let skipped = 0;
    let found: Asked | null = null;
    await film.cut(async () => {
      while (!found && !(await button("checkMyAnswers").isVisible())) {
        const now = await question();
        if (fields.includes(now.field.id)) {
          found = now;
        } else {
          await page.locator("#answer").fill(now.says);
          await button("send").click();
          await page.waitForFunction((words) => document.querySelector<HTMLTextAreaElement>("#answer")?.value !== words, now.says);
          await answered();
          skipped++;
        }
      }
    });
    if (skipped) film.note(`Not shown: ${skipped} more ${skipped === 1 ? "question" : "questions"}`);
    return found;
  };
  const reply = async (words: string) => {
    await film.type(page.locator("#answer"), words);
    await film.click(button("send"));
    await film.hold(0.6);
    // The answer lands on the paper a little before the next question comes. That is worth seeing.
    const ink = page.locator(".ink, .ink-cross");
    const working = page.locator(".interview-talk .working");
    const before = await ink.count();
    await film.cut(async () => {
      while ((await ink.count()) === before && (await working.isVisible())) await page.waitForTimeout(50);
    });
    if ((await ink.count()) > before) await film.hold(1.2);
    if (await working.isVisible()) await film.cut(answered);
    else await answered();
  };

  await film.cut(ready);
  film.say("The interview agent asks one question at a time, in Spanish. One sentence can answer two questions, and you see the answers land on your own paper.");
  // The agent may begin with either part of the name. A person says all of it.
  const first = await question();
  await reply(["first_name", "last_name"].includes(first.field.id) ? sayingFor(MARIA.facts.last_name!, 0) : first.says);
  await film.finishSpeaking();

  if (await goOnTo("dob")) {
    film.say("Third of April, or March the fourth? On a form, that is a different person.");
    await reply("3/4/1988");
    await film.finishSpeaking(0);
    film.say("The code refuses to guess, so the agent has to ask.");
    const april = page.locator(".quick button", { hasText: /abril/i }).first();
    if (await april.isVisible()) {
      await film.click(april);
      await film.cut(answered);
    } else await reply("3 de abril de 1988");
    await film.finishSpeaking();
  }

  const insurance = await goOnTo("insurer", "group_no");
  if (insurance) {
    film.say("Every question has a short explanation, in Spanish and in English, so that a helper can follow too.");
    await film.click(page.locator(".meaning summary"));
    await film.finishSpeaking();
    await reply(insurance.says);
  }

  const illnesses = await goOnTo("conditions");
  if (illnesses) {
    film.say("She answers in Spanish, and the form is filled in English. Nothing gets in without her words: every answer keeps the quote it came from.");
    await reply(illnesses.says);
    await film.finishSpeaking();
  }
  await goOnTo();

  await film.click(button("checkMyAnswers"));
  await page.locator("main.finish").waitFor();
  film.say("Some things only you can do. FormBridge does not sign for you, and it does not agree for you.");
  await film.scrollTo(page.locator(".copy--pink"), 1);
  await film.pointAt(page.locator(".copy--pink li").first(), 0.8);
  await film.finishSpeaking();
  const cost = page.locator(".copy--pink .reason", { hasText: t("riskPay") }).first();
  if (!(await cost.isVisible())) throw new Error("The risk scan did not flag the clause about paying. Film this scene again, or look into it");
  film.say("But it does say what you would agree to. This box can cost money: she pays for whatever the insurance does not cover.");
  await film.pointAt(cost, 0.8);
  await film.finishSpeaking();

  await film.scrollTo(page.locator(".finish-head"), 0.8);
  const saved = page.waitForEvent("download");
  await film.click(button("download"));
  await film.hold(0.5);
  await film.cut(() => saved);
  await film.behindTheScenes(async () => {
    const pdf = await pdfToPages(new Uint8Array(readFileSync(await (await saved).path())));
    const pictures = pdf.slice(0, 2).map((p) => `<img src="data:${p.type};base64,${Buffer.from(p.bytes).toString("base64")}">`);
    await show(
      page,
      card(
        `body{display:flex;justify-content:center;gap:44px;padding-top:32px;background:var(--desk)}
         img{height:1160px;max-width:none;box-shadow:var(--sheet-shadow);animation:down 11s ease-in-out forwards}
         @keyframes down{0%,25%{transform:none}100%{transform:translateY(-264px)}}`,
        pictures.join(""),
      ),
    );
  });
  film.say("The result is her own form, ready to print and sign, and a sheet in Spanish that says what is left to do. It is made on her device. Nothing is sent to the office.");
  await film.finishSpeaking();
}

/** Opens a sample in English. Its answers are stored, so this takes no time and no request. */
async function openSample(page: Page, id: string): Promise<void> {
  await page.goto(site);
  await page.getByRole("button", { name: "English", exact: true }).click();
  await page.locator(".samples button", { has: page.locator(`img[src*="${id}-thumb"]`) }).click();
  await page.locator(".drafts li").waitFor();
  await page.getByRole("button", { name: "Read my form", exact: true }).click();
  await page.locator("main.review").waitFor();
}

/** A form that nobody should fill in. */
async function scam(film: Film, page: Page): Promise<void> {
  await openSample(page, "prize-scam");
  const warning = page.locator(".scam-warning");
  await warning.waitFor();
  const secret = page.locator(".reason", { hasText: "Asks for a secret" }).first();
  const orders = page.locator(".notice").first();
  await film.action();
  film.say("This form wants gift cards and a password. FormBridge warns you, and it will not take them.");
  await film.pointAt(warning, 0.8);
  await film.hold(1.8);
  await film.scrollTo(secret, 1.2);
  await film.pointAt(secret, 0.8);
  await film.finishSpeaking();
  film.say("The form even tries to give orders to the AI. You are told about that too.");
  await film.scrollTo(orders, 1);
  await film.pointAt(orders, 0.8);
  await film.finishSpeaking(0.8);
}

/** What was measured, and where to find it. */
async function numbers(film: Film, page: Page): Promise<void> {
  const file = path.join(root, "docs/eval.json");
  const result = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as EvalResult) : null;
  const measured = result && !result.rehearsal && result.complete ? headline(result) : null;
  if (real && !measured) throw new Error("docs/eval.json is not a complete measurement. Run npm run eval first");
  const of = (share?: readonly [number, number]) => (share ? `${share[0]} of ${share[1]}` : "TODO of TODO");
  const forms = measured?.forms ?? labels.length;
  const realForms = labels.filter((l) => l.origin === "real").length;
  const rows = [
    [of(measured?.found), `questions found on ${forms} test forms`],
    [of(measured?.planted), "planted mistakes caught by the second reader"],
    [of(measured?.facts), "facts right on the form after test interviews"],
    [of(measured?.clauses), "risky clauses flagged before signing"],
  ];

  await show(
    page,
    card(
      `body{display:grid;align-content:center;gap:1.5rem;padding:0 6rem;background:var(--desk)}h1{font-size:2.6rem;margin-bottom:.8rem}
       p{display:grid;grid-template-columns:19rem 1fr;align-items:baseline;font-size:1.7rem}b{color:var(--pen);font-size:3rem;line-height:1}
       small{margin-top:1.2rem;font-size:1.15rem;color:var(--ink-soft)}`,
      `<h1>Measured, with every mistake</h1>${rows.map(([number, what]) => `<p><b>${number}</b><span>${what}</span></p>`).join("")}
       <small>${realForms} real US forms and ${labels.length - realForms} made for this project. Half of them were read within ${measured?.timeToRead ?? "TODO"}. Everything that went wrong is in the repository.</small>`,
    ),
  );
  await film.action();
  film.say(`On ${forms} test forms it found ${of(measured?.found)} questions. What it got wrong is in the repository too.`);
  await film.finishSpeaking();
  const logo = /<span class="brand">.*?FormBridge<\/span><\/span>/s.exec(home)?.[0] ?? "";
  await film.cut(() =>
    show(
      page,
      card(
        `body{display:grid;align-content:center;justify-items:center;gap:1.1rem;background:var(--ink);color:#fff}
         .brand{font-size:4.6rem;gap:1.6rem}.brand svg{width:7rem;height:auto}p{font-size:2.1rem}p+p{color:var(--canary)}small{margin-top:1.6rem;font-size:1.1rem;opacity:.8}`,
        `${logo}<p>Paper forms, in your language.</p><p>formbridge-tawny.vercel.app</p><p>github.com/fr-hydrocarbon/formbridge</p>
         <small>26 million: KFF, 2024. FormBridge runs on free AI models. This is not legal, medical, or immigration advice.</small>`,
      ),
    ),
  );
  film.say("About 26 million people in the United States speak English less than very well.");
  await film.finishSpeaking();
  film.say("FormBridge. Paper forms, in your language.");
  await film.finishSpeaking(1.5);
}

// ---------------------------------------------------------------------------
// Pictures that are not the app
// ---------------------------------------------------------------------------

function card(css: string, body: string): string {
  const looks = (home.match(/<link rel="stylesheet"[^>]*>/g) ?? []).join("");
  const fonts = /<html[^>]*class="([^"]*)"/.exec(home)?.[1] ?? "";
  return `<!doctype html><html lang="en" class="${fonts}"><meta charset="utf-8">${looks}<style>body{height:100vh;overflow:hidden}${css}</style><body>${body}</body></html>`;
}

async function show(page: Page, html: string): Promise<void> {
  const address = `/film/${cards.size}`;
  cards.set(address, html);
  await page.goto(site + address);
}

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  return port;
}
