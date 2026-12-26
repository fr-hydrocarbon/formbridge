/**
 * Films the demo: a script uses the real app the way a person would. Waiting is cut out, and the film
 * says so. The words to speak become captions. Then the scenes are put together, with a camera that
 * goes close to what is spoken about.
 *
 *   npm run build && npm run film              A script plays the AI. For trying out the timing.
 *   npm run build && npm run film -- --real    The real AI, about 45 free requests. This one can be published.
 *   npm run film -- --real scam                Films only this scene again and puts the film together anew.
 *   npm run film -- --real --edit              Films nothing, and only puts the film together anew.
 *   npm run film -- --real --edit --look       Only two pictures for every sentence, to look at the camera quickly.
 *
 * Needs Google Chrome and ffmpeg. Film, captions and the text to speak go to .cache/film.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import path from "node:path";
import { chromium, type Locator, type Page } from "playwright-core";
import { loadLanguage, translator } from "@/lib/i18n/strings";
import { startFakeGemini } from "../tests/helpers/fake-gemini";
import { stayAwake } from "./lib/awake";
import { goodbye, numbers, paper, result } from "./lib/cards";
import { editFilm, recorded } from "./lib/edit";
import { CAMERA, Film } from "./lib/film";
import { loadLabels } from "./lib/labels";
import { pdfToPages } from "./lib/node-pages";
import { MARIA, sayingFor } from "./lib/people";
import { NUMBER, NUMBER_IS, photographForm } from "./lib/photo";
import { headline, type EvalResult } from "./lib/report";
import { createStandIn } from "./lib/stand-in";
import { answersOf, rightButton } from "./lib/visitor";

type Scene = (film: Film, page: Page) => Promise<void>;
const scenes = { clinic, scam } satisfies Record<string, Scene>;
type SceneName = keyof typeof scenes;
const order = Object.keys(scenes) as SceneName[];

const real = process.argv.includes("--real");
const wanted = process.argv.slice(2).filter((word) => !word.startsWith("--"));
const unknown = wanted.filter((word) => !order.includes(word as SceneName));
if (unknown.length) throw new Error(`There is no scene ${unknown.join(", ")}. There are: ${order.join(", ")}`);
const chosen = process.argv.includes("--edit") ? [] : order.filter((name) => !wanted.length || wanted.includes(name));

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
stayAwake();
if (chosen.length) await filmScenes();

const missing = order.filter((name) => !existsSync(path.join(folder, name, "scene.json")));
if (missing.length) console.log(`Not put together yet. Still to film: ${missing.join(", ")}`);
else {
  const sheets = ["sheet-1.png", "sheet-2.png"].map((file) => path.join(folder, "clinic", file)) as [string, string];
  const parts = [
    { name: "paper", ...paper(path.join(root, "samples/forms/clinic-intake.jpg")) },
    { name: "clinic", ...recorded("clinic", path.join(folder, "clinic")) },
    { name: "result", ...result(sheets) },
    { name: "scam", ...recorded("scam", path.join(folder, "scam")) },
    { name: "numbers", ...numbers(measured()) },
    { name: "goodbye", ...goodbye("formbridge-tawny.vercel.app", "github.com/fr-hydrocarbon/formbridge") },
  ];
  const { file, seconds } = editFilm(root, folder, parts, real ? "formbridge-demo" : "rehearsal", process.argv.includes("--look") ? "look" : real ? "delivery" : "draft");
  console.log(`${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")} minutes. ${path.relative(root, file)}`);
  if (seconds < 150 || seconds > 170) console.log("It should be between 2:30 and 2:50.");
  if (!real) console.log("A script played the AI, and the film shows the Test mode label. Do not publish this one.");
}
process.exit(0);

async function filmScenes(): Promise<void> {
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
  const browser = await chromium.launch(CAMERA);
  try {
    const context = await browser.newContext({
      viewport: null, // The window itself has the size of the picture.
      locale: "en-US",
      acceptDownloads: true,
      extraHTTPHeaders: { "x-vercel-ip-country": "US", "x-forwarded-for": "10.0.0.77" },
    });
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
}

// ---------------------------------------------------------------------------
// Scenes
// ---------------------------------------------------------------------------

/** The photo is made in a normal browser. In the one for filming it would look a little different. */
async function takePhoto(): Promise<Buffer> {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    return await photographForm(browser);
  } finally {
    await browser.close();
  }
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
  const photo = real ? await takePhoto() : readFileSync(path.join(root, "samples/forms/clinic-intake.jpg"));

  await page.goto(site);
  await film.action();
  film.say("FormBridge speaks 15 languages. It starts with yours, and with a photo of the form.");
  await film.lookAt(page.locator(".languages"), 1.7);
  await film.hold(1.2);
  await film.click(page.getByRole("button", { name: "Español", exact: true }));
  film.lookAtAll(0.8);
  await page.locator("main.add").waitFor();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), film.click(button("chooseFile"))]);
  await chooser.setFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: photo });
  await page.locator(".drafts li").waitFor();
  await film.scrollTo(page.locator(".promise"), 0.6);
  await film.lookAt([page.locator(".drafts li"), page.locator(".drafts-go")], 1.5, 0.9);
  await film.click(page.locator(".promise input"));
  await film.click(button("readMyForm"));

  await page.locator(".lane--working").first().waitFor();
  film.lookAtAll(0);
  await film.finishSpeaking(0.1);
  film.say("One AI model reads every question. A second one reads the page again, without seeing the first one's answers. Then the code compares.");
  await film.lookAt(page.locator(".lane"), 1.6);
  const read = page.locator("main.review, .reading .error-note").first();
  await Promise.race([film.hold(4.5), read.waitFor()]);
  await film.cut(() => read.waitFor());
  const failed = page.locator(".reading .error-note");
  if (await failed.isVisible()) throw new Error(`Reading failed: ${await failed.innerText()}`);
  film.lookAtAll(0);
  await film.finishSpeaking(0.2);

  const open = page.locator(".decision");
  const label = clinicForm.fields.find((f) => f.id === NUMBER.field)!.label;
  const doubt = real ? page.locator(".field", { hasText: label }).locator(".decision") : open.first();
  if (!(await doubt.isVisible())) throw new NothingToShow("The two readers read the corrected digit the same way.");
  film.say("Here somebody wrote one digit over another, and the two do not read the same. The app does not pick. You look at your paper, and you decide.");
  await film.scrollTo(doubt, 0.9);
  const writing = doubt.locator(".paper-frame"); // One digit over another. In a rehearsal nobody wrote anything.
  if (await writing.isVisible()) await film.lookAt(writing, 2.5);
  await film.hold(2.9);
  await film.lookAt(doubt, 1.9);
  await film.hold(4.3);
  const choose = async () => film.click(real ? await rightNumber(doubt) : await rightButton(doubt, clinicForm));
  await choose();
  if (await doubt.isVisible()) {
    await film.hold(0.6); // A tap right after an explanation has arrived does not count.
    if (await doubt.isVisible()) await choose();
  }
  film.lookAtAll();
  await film.finishSpeaking(0.8);
  await film.cut(async () => {
    while ((await open.count()) > 0) await (await rightButton(open.first(), clinicForm)).click();
    await page.waitForTimeout(600); // Right after a decision, no other tap counts.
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
  const talk = page.locator(".interview-talk");
  const reply = async (words: string) => {
    await film.type(page.locator("#answer"), words);
    await film.click(button("send"));
    film.lookAtAll(0.9);
    await film.hold(0.9);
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
  film.lookAtAll(0);
  film.say("The interview agent asks one question at a time, in Spanish. One sentence can answer two questions, and you see the answers land on your own paper.");
  // The agent may begin with either part of the name. A person says all of it.
  const first = await question();
  await film.hold(0.6);
  await film.lookAt(talk, 1.6);
  await film.hold(1.6);
  await reply(["first_name", "last_name"].includes(first.field.id) ? sayingFor(MARIA.facts.last_name!, 0) : first.says);
  await film.finishSpeaking();

  if (await goOnTo("dob")) {
    film.lookAtAll(0);
    film.say("Third of April, or March the fourth? On a form, that is a different person.");
    await film.lookAt(talk, 1.6);
    await reply("3/4/1988");
    await film.finishSpeaking(0);
    film.say("The code refuses to guess, so the agent has to ask.");
    await film.lookAt([page.locator(".question"), page.locator(".answer")], 1.9);
    await film.hold(2);
    const april = page.locator(".quick button", { hasText: /abril/i }).first();
    if (await april.isVisible()) {
      await film.click(april);
      await film.cut(answered);
    } else await reply("3 de abril de 1988");
    await film.finishSpeaking();
  }

  if (await goOnTo("insurer", "group_no")) {
    film.lookAtAll(0);
    film.say("Every question has a short explanation, in Spanish and in English, so that a helper can follow too.");
    await film.click(page.locator(".meaning summary"));
    await film.scrollTo(page.locator(".meaning"), 0.5);
    await film.lookAt(page.locator(".meaning"), 2);
    await film.finishSpeaking();
  }

  const illnesses = await goOnTo("conditions");
  if (illnesses) {
    film.say("She answers in Spanish, and the form is filled in English. Nothing gets in without her words: every answer keeps the quote it came from.");
    film.lookAtAll(0);
    await film.lookAt(talk, 1.5);
    await reply(illnesses.says);
    await film.lookAt(page.locator(".slip"), 2); // Her words, and what stands on the form because of them.
    await film.finishSpeaking();
  }
  await goOnTo();
  film.lookAtAll(0);

  await film.click(button("checkMyAnswers"));
  await page.locator("main.finish").waitFor();
  film.say("Some things only you can do. FormBridge does not sign for you, and it does not agree for you.");
  const pink = page.locator(".copy--pink");
  await film.scrollTo(pink.locator("li").first(), 1);
  await film.lookAt([pink.locator("h2"), pink.locator("li").first()], 1.8);
  await film.finishSpeaking();
  const cost = page.locator(".reason", { hasText: t("riskPay") }).first();
  const clause = pink.locator("li", { has: cost }).first();
  if (!(await clause.isVisible())) throw new Error("The risk scan did not flag the clause about paying. Film this scene again, or look into it");
  film.say("But it does say what you would agree to. This box can cost money: she pays for whatever the insurance does not cover.");
  await film.lookAt(clause, 2.3);
  await film.hold(1.2);
  await film.pointAt(clause.locator(".reason").first(), 0.8);
  await film.finishSpeaking();

  film.lookAtAll(0.9);
  await film.scrollTo(page.locator(".finish-head"), 0.8);
  const saved = page.waitForEvent("download");
  await film.click(button("download"));
  await film.hold(0.4);
  await film.cut(() => saved);
  // The film shows both sheets of the finished PDF next.
  const pdf = await pdfToPages(new Uint8Array(readFileSync(await (await saved).path())));
  pdf.slice(0, 2).forEach((sheet, i) => writeFileSync(path.join(folder, `clinic/sheet-${i + 1}.png`), sheet.bytes));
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
  await film.hold(0.7);
  await film.lookAt(warning, 1.5);
  await film.hold(2);
  await film.scrollTo(secret, 1);
  await film.lookAt(page.locator(".field", { has: secret }).first(), 2);
  await film.finishSpeaking();
  film.say("The form even tries to give orders to the AI. You are told about that too.");
  film.lookAtAll(0.8);
  await film.scrollTo(orders, 0.9);
  await film.lookAt(orders, 2);
  await film.finishSpeaking(0.8);
}

/** The numbers from docs/eval.json. */
function measured() {
  const file = path.join(root, "docs/eval.json");
  const last = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as EvalResult) : null;
  const best = last && !last.rehearsal && last.complete ? headline(last) : null;
  if (real && !best) throw new Error("docs/eval.json is not a complete measurement. Run npm run eval first");
  const of = (share?: readonly [number, number]) => (share ? `${share[0]} of ${share[1]}` : "TODO of TODO");
  const forms = String(best?.forms ?? labels.length);
  const realForms = labels.filter((l) => l.origin === "real").length;
  return {
    forms,
    found: of(best?.found),
    rows: [
      [of(best?.found), `questions found on ${forms} test forms`],
      [of(best?.planted), "planted mistakes caught by the second reader"],
      [of(best?.facts), "facts right on the form after test interviews"],
      [of(best?.clauses), "risky clauses flagged before signing"],
    ] as const,
    note: `${realForms} real US forms and ${labels.length - realForms} made for this project. Half of them were read within ${best?.timeToRead ?? "TODO"}. Everything that went wrong is in the repository.`,
  };
}

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  return port;
}
