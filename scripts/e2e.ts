/**
 * Runs the whole app in a real browser, from choosing a language to the downloaded PDF.
 *
 *   npm run build && npm run e2e            The AI is played by a script. Proves the plumbing.
 *   npm run build && npm run e2e -- --real  Uses the key in .env.local, and part of the free
 *                                           requests of the day.
 *   npm run e2e -- language: --pictures     Every screen in every language, to look at.
 *   npm run e2e -- --webkit                 In the engine of Safari, which every iPhone uses. Or --firefox.
 *                                           Once before: npx playwright-core install webkit firefox
 *
 * Needs Google Chrome. Pictures and PDFs go to .cache. With --real, the four screenshots for
 * the submission are also copied to docs/screenshots.
 */
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { chromium, firefox, webkit, type Browser, type Page } from "playwright-core";
import sharp from "sharp";
import { MODELS } from "@/lib/ai/models";
import type { Box } from "@/lib/form/schema";
import { inOrder, LANGUAGES, LANGUAGE_CODES, type LanguageCode } from "@/lib/i18n/languages";
import { errorText, loadLanguage, RISK_TITLES, translator, type StringKey } from "@/lib/i18n/strings";
import type { ErrorCode } from "@/lib/errors";
import { startFakeGemini, text as saying, type FakeReply } from "../tests/helpers/fake-gemini";
import { loadFinePrint, loadLabels, SAMPLES_DIR, type Label } from "./lib/labels";
import { MARIA, ROSA, YOUSSEF, type Person } from "./lib/people";
import { createStandIn } from "./lib/stand-in";
import { answersOf, rightButton } from "./lib/visitor";

const real = process.argv.includes("--real");
const withPictures = process.argv.includes("--pictures");
const engine = process.argv.includes("--webkit") ? "webkit" : process.argv.includes("--firefox") ? "firefox" : "chrome";
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, real ? ".cache/e2e-real" : engine === "chrome" ? ".cache/e2e" : `.cache/e2e-${engine}`);
const chosen = path.join(root, "docs/screenshots");
const PORT = 3217;
const site = `http://127.0.0.1:${PORT}`;
const patience = real ? 280_000 : 20_000;
const labels = new Map(loadLabels().map((l) => [l.id, l]));
const smallPrint = loadFinePrint();
const axe = readFileSync(path.join(root, "node_modules/axe-core/axe.min.js"), "utf8");
mkdirSync(out, { recursive: true });

/** Only real answers become submission screenshots. The first picture for each name wins. */
const kept = new Set<string>();
function keep(picture: string, name: string) {
  if (!real || kept.has(name)) return;
  kept.add(name);
  mkdirSync(chosen, { recursive: true });
  copyFileSync(path.join(out, `${picture}.png`), path.join(chosen, `${name}.png`));
}

if (!existsSync(path.join(root, ".next/BUILD_ID"))) throw new Error("Run npm run build first");

// ---------------------------------------------------------------------------
// The site, and whoever plays the AI
// ---------------------------------------------------------------------------

const standIn = await createStandIn({ paceMs: 20 });
const ai = real ? null : await startFakeGemini(standIn.respond);
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], {
  cwd: root,
  stdio: ["ignore", "pipe", "pipe"],
  env: {
    ...process.env,
    MAX_MODEL_CALLS_PER_DAY: "5000",
    ...(ai
      ? { GEMINI_BASE_URL: ai.url, GEMINI_API_KEY: "test-key-not-real", GEMINI_PAID: "", FORMBRIDGE_PATIENCE_MS: "1" }
      : { GEMINI_BASE_URL: "", FORMBRIDGE_DEV_CACHE: "1" }),
  },
});
const serverLog: string[] = [];
server.stdout.on("data", (d: Buffer) => serverLog.push(d.toString()));
server.stderr.on("data", (d: Buffer) => serverLog.push(d.toString()));

async function siteIsUp() {
  for (let i = 0; i < 120; i++) {
    const answer = await fetch(`${site}/api/status`).catch(() => null);
    if (answer?.ok) return;
    if (server.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`The site did not start:\n${serverLog.join("")}`);
}

// ---------------------------------------------------------------------------
// One person using the app
// ---------------------------------------------------------------------------

type Failure = { run: string; what: string };
const failures: Failure[] = [];
const accessibility = new Map<string, Set<string>>();
let visitor = 0;
/** The last page of each run, so a failure can be photographed. */
const open = new Map<string, Page>();

type VisitOptions = {
  phone?: boolean;
  country?: string;
  locale?: string;
  scale?: number;
  prepare?: (page: Page) => Promise<void>;
  /** Browsers complain in the console when the connection is gone. That is what they should do. */
  losesConnection?: boolean;
  /** Does not wait for everything the page loads. For tests that hold something back. */
  early?: boolean;
};

class Visit {
  private constructor(
    readonly name: string,
    readonly page: Page,
    public language: LanguageCode,
  ) {}

  static async start(
    browser: Browser,
    name: string,
    language: LanguageCode,
    { phone = false, country = "US", locale = "en-US", scale, prepare, losesConnection = false, early = false }: VisitOptions = {},
  ): Promise<Visit> {
    await loadLanguage(language);
    const context = await browser.newContext({
      locale,
      viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 900 },
      deviceScaleFactor: scale ?? (phone ? 3 : 1.5),
      hasTouch: phone,
      ...(engine === "firefox" ? {} : { isMobile: phone }), // Firefox cannot pretend to be a phone.
      acceptDownloads: true,
      // Each visitor gets an address of their own, as real ones would.
      extraHTTPHeaders: { "x-forwarded-for": `10.0.0.${++visitor}`, "x-vercel-ip-country": country },
    });
    const page = await context.newPage();
    open.set(name, page);
    page.setDefaultTimeout(patience);
    page.on("pageerror", (error) => failures.push({ run: name, what: `page error: ${error.message}` }));
    page.on("console", (message) => {
      // A broken worker would only make the app slower, so it has to be noticed here. Safari's engine
      // cannot draw in a worker on Windows, unlike on an iPhone. There the slower way gets its test.
      const isBad = message.type() === "error" || (engine !== "webkit" && message.text().includes("could not run in the background"));
      const isExpected = losesConnection && /ERR_INTERNET_DISCONNECTED|Failed to load resource|NetworkError|Could not connect|offline/i.test(message.text());
      if (isBad && !isExpected) failures.push({ run: name, what: `console: ${message.text().slice(0, 300)}` });
    });
    page.on("dialog", (dialog) => void dialog.accept());
    const visit = new Visit(name, page, language);
    await prepare?.(page);
    await page.goto(site, { waitUntil: early ? "domcontentloaded" : "load" });
    return visit;
  }

  t = (...args: Parameters<ReturnType<typeof translator>>) => translator(this.language)(...args);
  button = (key: Parameters<ReturnType<typeof translator>>[0]) => this.page.getByRole("button", { name: this.t(key), exact: true });

  check(condition: unknown, what: string) {
    if (!condition) failures.push({ run: this.name, what });
  }

  async shot(name: string, fullPage = false) {
    await this.page.evaluate(() => document.fonts.ready);
    await this.page.waitForTimeout(700); // Let the ink finish drawing.
    await this.page.screenshot({ path: path.join(out, `${name}.png`), fullPage });
  }

  /**
   * In the moment when the page moves by itself, a finger comes down on every place where one of these buttons was.
   * `selector` is what is there from that moment on. Returns how many fingers came down on another button.
   */
  async tapsInTheMoment(buttons: string, selector: string, moves: () => unknown): Promise<number> {
    const { page } = this;
    await page.evaluate(
      ([buttons, selector]) => {
        delete document.documentElement.dataset.wrong;
        // Nobody always hits the middle.
        const aims = [...document.querySelectorAll<HTMLElement>(buttons!)].flatMap((button) => {
          const { x, y, width, height } = button.getBoundingClientRect();
          return [0.15, 0.5, 0.85].map((part) => ({ button, x: x + width / 2, y: y + height * part }));
        });
        new MutationObserver((_, observer) => {
          if (!document.querySelector(selector!)) return;
          observer.disconnect();
          const wrong = aims.filter(({ button, x, y }) => {
            const now = document.elementFromPoint(x, y)?.closest("button");
            now?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
            return now && now !== button && now.matches(buttons!);
          });
          document.documentElement.dataset.wrong = String(wrong.length);
        }).observe(document.documentElement, { attributes: true, childList: true, subtree: true });
      },
      [buttons, selector],
    );
    await moves();
    await page.locator("html[data-wrong]").waitFor({ state: "attached" });
    await page.waitForTimeout(600);
    return Number(await page.locator("html").getAttribute("data-wrong"));
  }

  /** The list of languages moves by itself in three different moments. No tap may lead anybody into another language. */
  async tapsWhile(selector: string, moves: () => unknown) {
    const { page } = this;
    const before = await page.locator("html").getAttribute("lang");
    this.check((await this.tapsInTheMoment(".language", selector, moves)) > 0, `no finger came down on another language (${selector}), so this proves nothing`);
    this.check(await page.locator("main.welcome").isVisible(), `a tap in the moment of the change (${selector}) led on`);
    const after = await page.locator("html").getAttribute("lang");
    this.check(after === this.language, `a tap in the moment of the change (${selector}) led from ${before} to ${after}`);
  }

  /** In a window that is as wide as a small tablet, the steps in the middle of the header must not cover the words beside them. */
  async headerIsFree(screen: string) {
    const normal = this.page.viewportSize()!;
    for (const width of [861, 900, 940, 981, 1040]) {
      await this.page.setViewportSize({ ...normal, width });
      const covered = await this.page.evaluate(() => {
        const steps = document.querySelector(".steps")!.getBoundingClientRect();
        const others = [...document.querySelectorAll(".header-start > *, .header-actions > *")].map((e) => e.getBoundingClientRect());
        return Math.round(Math.max(...others.map((e) => Math.min(e.right, steps.right) - Math.max(e.left, steps.left))));
      });
      this.check(covered <= 0, `on ${screen} at ${width} px, the steps cover ${covered} px of the header`);
    }
    await this.page.setViewportSize(normal);
  }

  /** Rules that decide whether people with poor sight or a screen reader can use this screen. */
  async accessible(screen: string) {
    const corrected = await this.page
      .locator('textarea, input[type="text"], input:not([type])')
      .evaluateAll((all) => all.filter((e) => e.getAttribute("spellcheck") !== "false" || e.getAttribute("autocorrect") !== "off").length);
    this.check(corrected === 0, `the browser may change what people type on ${screen}`);
    await this.page.evaluate(axe);
    const found = await this.page.evaluate(async () => {
      const { violations } = await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[]; failureSummary: string }[] }[] }> } }).axe.run({
        runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      });
      return violations.map((v) => `${v.impact} ${v.id}: ${v.nodes[0]!.target.join(" ")} | ${v.nodes[0]!.failureSummary.replace(/\s+/g, " ").slice(0, 220)}`);
    });
    const banner = await this.page.locator(".banner").innerText();
    this.check(banner.includes("This is not legal, medical, or immigration advice."), `no banner on ${screen}`);
    accessibility.set(screen, new Set([...(accessibility.get(screen) ?? []), ...found]));
  }

  /** Long words must not push anything off the screen or out of its button, not even on a small phone. */
  async fits(screen: string) {
    const normal = this.page.viewportSize()!;
    for (const width of [normal.width, 360, 320]) {
      await this.page.setViewportSize({ ...normal, width });
      for (const what of await this.tooWide()) this.check(false, `too wide on ${screen} at ${width} px: ${what}`);
    }
    await this.page.setViewportSize(normal);
    if (withPictures) await this.page.screenshot({ path: path.join(out, `language-${this.language}-${screen}.png`), fullPage: true });
  }

  /**
   * For people who read slowly, the way on has to be in sight at once: on a small phone, on a very small
   * one, and on a laptop at 200% zoom. On the small phone, so does the sentence that says what this is. And
   * the picture has to speak their language, with an arrow that ends at the date, or it explains something wrong.
   */
  async firstScreen() {
    const normal = this.page.viewportSize()!;
    for (const [width, height] of [[360, 640], [320, 568], [640, 400]] as const) {
      await this.page.setViewportSize({ width, height });
      const isInSight = await this.page.locator(".hero .welcome-go").evaluate((button) => {
        const { left, top, width, height } = button.getBoundingClientRect();
        return top + height <= innerHeight && button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      });
      this.check(isInSight, `the main button is not on the first screen at ${width} x ${height} px`);
      if (width !== 360) continue;
      const isExplained = await this.page.locator(".hero .lead").evaluate((sentence) => sentence.getBoundingClientRect().bottom <= innerHeight);
      this.check(isExplained, "a small phone does not say on its first screen what this is");
    }
    const spoken = await this.page.locator(".crossing-slip").getAttribute("lang");
    this.check(spoken === this.language, `the picture speaks another language: ${spoken}`);
    await this.playPicture();
    for (const width of [320, 390, 600, 768, 870, 1024, 1280, 1600]) {
      await this.page.setViewportSize({ width, height: 900 });
      for (const what of await this.wrongInPicture()) this.check(false, `picture at ${width} px: ${what}`);
    }
    await this.page.setViewportSize(normal);
  }

  /** On a phone, the picture waits until somebody gets there. It can be measured when it stands still. */
  async playPicture() {
    await this.page.locator(".blank--now b").scrollIntoViewIfNeeded();
    await this.page.locator(".crossing--waits").waitFor({ state: "detached" });
    await this.page.waitForFunction(() => document.querySelector(".crossing")!.getAnimations({ subtree: true }).every((a) => a.playState === "finished"));
  }

  /** "Not private" is explained to those who ask. The mark that opens it hangs on the last word, on every screen. */
  async explainsNotPrivate() {
    const normal = this.page.viewportSize()!;
    const summary = this.page.locator(".not-private summary");
    const answer = this.page.locator(".not-private p", { hasText: this.t("freeNotice") });
    this.check(!(await answer.isVisible()), "the explanation of \"not private\" is open from the start");
    for (const width of [320, 360, 390, 430, 600, 768, 1101, 1280, 1366, 1440, 1920]) {
      await this.page.setViewportSize({ width, height: 900 });
      const isAlone = await summary.evaluate((all) => {
        const words = document.createRange();
        words.selectNodeContents(all.firstChild!);
        const last = [...words.getClientRects()].at(-1)!;
        const mark = all.querySelector("svg")!.getBoundingClientRect();
        const middle = mark.top + mark.height / 2;
        return middle < last.top || middle > last.bottom || mark.right > innerWidth || mark.left < 0;
      });
      this.check(!isAlone, `at ${width} px, the question mark is not beside the last word`);
    }
    await this.page.setViewportSize(normal);
    await summary.click();
    this.check(await answer.isVisible(), "nothing explains \"not private\"");
    this.check((await answer.innerText()).includes(this.t("whatIsSent")), "the explanation does not say where the photo goes");
    await this.fits("1-welcome-explained");
    await summary.click();
  }

  /**
   * Whoever had to tap their language could not read the first screen. So the next one says in that
   * language what this is, and that it is not private, before anybody takes a photo.
   */
  async saysItBeforeThePhoto() {
    const normal = this.page.viewportSize()!;
    await this.page.setViewportSize({ width: 360, height: 640 });
    const bottom = await this.page
      .locator(".add .free-answers", { hasText: this.t("freeAnswers") })
      .evaluate((warning) => Math.round(warning.getBoundingClientRect().bottom));
    this.check(bottom <= 640, `the warning before the photo ends at ${bottom} of 640 px`);
    this.check(await this.page.locator(".add .lead", { hasText: this.t("intro") }).isVisible(), "the screen for the photo does not say what this is");
    await this.page.setViewportSize(normal);
  }

  private async wrongInPicture() {
    const [title, label, digits, date, slip, tip, paper, signature] = (await this.page.evaluate(
      (parts) =>
        parts.map(([selector, words]) => {
          const element = document.querySelector(selector!)!;
          const range = document.createRange();
          range.selectNodeContents(element);
          return (words ? range : element).getBoundingClientRect().toJSON();
        }),
      [
        [".crossing-form strong", "words"],
        [".blank--now i", "words"],
        [".blank--now b", "words"],
        [".blank--now b"],
        [".crossing-slip"],
        [".crossing-arrow .appears"],
        [".crossing-form"],
        [".blank--sign"],
      ],
    )) as [DOMRect, DOMRect, DOMRect, DOMRect, DOMRect, DOMRect, DOMRect, DOMRect];
    const isCovered = (text: DOMRect) =>
      slip.left < text.right - 1 && text.left < slip.right - 1 && slip.top < text.bottom - 1 && text.top < slip.bottom - 1;
    const height = tip.top + tip.height / 2;
    const beside = tip.left - digits.right;
    return [
      height > date.top && height < date.bottom ? "" : `the arrow ends ${Math.round(height - date.bottom)} px below the date`,
      beside >= 0 && beside < 40 ? "" : `the arrow ends ${Math.round(beside)} px beside the date`,
      [title, label, digits].some(isCovered) ? "the slip covers words of the form" : "",
      slip.right > this.page.viewportSize()!.width ? "the slip is cut off" : "",
      signature.bottom > paper.bottom - 10 ? "the paper ends too early" : "",
    ].filter(Boolean);
  }

  private tooWide() {
    return this.page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const found = document.documentElement.scrollWidth > width ? [`the page is ${document.documentElement.scrollWidth} px wide`] : [];
      const tooWide: HTMLElement[] = [];
      for (const element of document.querySelectorAll<HTMLElement>(".app *")) {
        if (!element.offsetParent || element.closest("[aria-hidden=true], .visually-hidden, .paper-frame, svg, details:not([open]) > :not(summary)")) continue;
        const { left, right } = element.getBoundingClientRect();
        const spills = getComputedStyle(element).display !== "inline" && element.scrollWidth > element.clientWidth + 1;
        if (left < -1 || right > width + 1 || spills) tooWide.push(element);
      }
      // Whatever is too wide makes everything around it too wide as well. Only the innermost one is to blame.
      const toBlame = tooWide.filter((element) => !tooWide.some((other) => other !== element && element.contains(other)));
      return [...found, ...toBlame.map((e) => `<${e.tagName.toLowerCase()} class="${e.className}"> "${e.innerText.slice(0, 50)}"`)];
    });
  }

  async chooseLanguage() {
    await this.page.getByRole("button", { name: LANGUAGES[this.language].native, exact: true }).click();
    await this.page.locator(".add").waitFor();
  }

  async upload(...files: (string | { name: string; mimeType: string; buffer: Buffer })[]) {
    const [chooser] = await Promise.all([this.page.waitForEvent("filechooser"), this.button("chooseFile").click()]);
    await chooser.setFiles(files as string[]);
  }

  async openSample(label: Label) {
    await this.page.locator(".samples button", { has: this.page.locator(`img[src*="${label.id}-thumb"]`) }).click();
    await this.page.locator(".drafts li").first().waitFor();
    // The page moves to the new picture. Only a robot is quick enough to press a button and let go beside it.
    await this.page.waitForTimeout(500);
  }

  /** For a file of their own, people have to say that it holds nothing private. */
  async send() {
    const promise = this.page.locator(".promise input");
    this.check(await this.button("readMyForm").isDisabled(), "a file could be sent without the promise");
    await promise.check();
    await this.button("readMyForm").click();
  }

  async read() {
    await this.send();
    await this.page.locator(".review, .reading .error-note").first().waitFor();
    const error = this.page.locator(".reading .error-note");
    if (await error.isVisible()) throw new Error(`Reading failed: ${await error.innerText()}`);
  }

  /** Every clause we know of has to be there with its reason, on the screen or in the list to print. */
  async finePrint(label: Label, list: ".review-list" | ".copy--pink") {
    if (list === ".review-list") await this.page.locator(".review .working").waitFor({ state: "detached" });
    const found = await this.page.locator(`${list} .reason b`).allInnerTexts();
    const wanted = smallPrint[label.id]!.flags.map((f) => this.t(RISK_TITLES[f.kind]));
    if (real) console.log(`  ${this.name}: ${found.length} flags in the fine print, ${wanted.length} labelled`);
    else this.check([...found].sort().join() === [...wanted].sort().join(), `fine print in ${list}: "${found.join(", ")}" instead of "${wanted.join(", ")}"`);
    await this.scamWarning(label);
    if (list === ".review-list") return;
    const { to_bring: bring, deadlines } = smallPrint[label.id]!;
    const [toTick, all] = [await this.page.locator(".reminders--tick li").count(), await this.page.locator(".reminders li").count()];
    if (real) console.log(`  ${this.name}: ${toTick} papers to bring and ${all - toTick} deadlines, ${bring.length} and ${deadlines.length} labelled`);
    else this.check(toTick === bring.length && all - toTick === deadlines.length, `${toTick} papers and ${all - toTick} deadlines instead of ${bring.length} and ${deadlines.length}`);
  }

  /** On every screen of a scam form, and never on an honest one. */
  async scamWarning(label: Label) {
    const warnings = await this.page.locator(".scam-warning", { hasText: this.t("scamTitle") }).count();
    this.check(warnings === (label.kind === "scam" ? 1 : 0), `${warnings} scam warnings on ${label.id}`);
  }

  /** Looks at each open decision and picks the reading that matches the paper, as a person would. */
  async decide(label: Label) {
    const open = this.page.locator(".decision");
    for (let guard = 0; guard < 60 && (await open.count()) > 0; guard++) {
      await (await rightButton(open.first(), label)).click();
      await this.page.waitForTimeout(550); // Right after a decision, no other tap counts.
    }
    this.check((await open.count()) === 0, "decisions left open");
  }

  /** Answers questions until the agent is done, or until `limit`. Returns how many were asked. */
  async answer(label: Label, person: Person | null, limit = 90): Promise<number> {
    const next = answersOf(label, person);
    const page = this.page;
    for (let turn = 0; ; turn++) {
      await page.locator(".interview-talk .working").waitFor({ state: "detached" });
      const error = page.locator(".interview-talk .error-note");
      if (await error.isVisible()) throw new Error(`Interview failed: ${await error.innerText()}`);
      if (await this.button("checkMyAnswers").isVisible()) return turn;
      if (turn >= limit) return turn;

      const { says } = next(await page.locator(".caption b").innerText());
      await page.locator("#answer").fill(says);
      await this.button("send").click();
      // Safari sends the form a moment after the tap. Until then the old question still stands there, and
      // the next answer would be typed into a field that is about to disappear.
      await page.waitForFunction((words) => document.querySelector<HTMLTextAreaElement>("#answer")?.value !== words, says);
    }
  }

  async downloadPdf(name: string): Promise<Uint8Array> {
    const from = Date.now();
    const [download] = await Promise.all([this.page.waitForEvent("download"), this.button("download").click()]);
    const seconds = (Date.now() - from) / 1000;
    const file = path.join(out, `${name}.pdf`);
    await download.saveAs(file);
    const pdf = new Uint8Array(readFileSync(file));
    console.log(`  ${this.name}: PDF in ${seconds.toFixed(1)} s, ${Math.round(pdf.length / 1024)} KB`);
    this.check(seconds < 10, `the PDF took ${seconds.toFixed(0)} s`);
    return pdf;
  }

  close = () => this.page.context().close();
}

/** The text that ended up inside a box on a page of the finished PDF. */
async function textIn(pdf: Uint8Array, pageNumber: number, box: Box): Promise<string> {
  const task = getDocument({ data: pdf.slice(), verbosity: 0 });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(pageNumber);
    const { width, height } = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    return items
      .flatMap((item) => ("str" in item ? [item] : []))
      .filter((item) => {
        const x = item.transform[4] / width;
        const y = 1 - item.transform[5] / height;
        return x >= box.x1 - 0.01 && x <= box.x2 + 0.01 && y >= box.y1 - 0.005 && y <= box.y2 + 0.012;
      })
      .map((item) => item.str)
      .join("")
      .trim();
  } finally {
    await task.destroy();
  }
}

// ---------------------------------------------------------------------------
// What gets tested
// ---------------------------------------------------------------------------

type Run = { name: string; go: (browser: Browser) => Promise<void> };

/** The full journey, with pictures of every screen. */
const fullRun = (person: Person, pictures: string | null, phone = false): Run => ({
  name: `full: ${person.form}, ${person.language}${phone ? ", phone" : ""}`,
  async go(browser) {
    const label = labels.get(person.form)!;
    const visit = await Visit.start(browser, this.name, person.language, { phone });
    const shot = async (name: string, full = false) => pictures && (await visit.shot(`${pictures}-${name}`, full));
    await shot("1-welcome");
    await visit.accessible("welcome");
    await visit.chooseLanguage();
    await shot("2-add");
    await visit.accessible("add");
    await visit.openSample(label);
    await shot("2-add-ready");
    standIn.settings.paceMs = 900; // Long enough to look at the waiting screen.
    await visit.button("readMyForm").click();
    await visit.page.locator(".lane--working").first().waitFor();
    await shot("3-reading");
    await visit.accessible("reading");
    standIn.settings.paceMs = 20;
    await visit.page.locator(".review").waitFor();
    await visit.page.waitForTimeout(real ? 9000 : 600); // Explanations arrive a moment later.
    await visit.finePrint(label, ".review-list");
    await shot("4-review");
    await shot("4-review-long", true);
    await visit.accessible("review");
    await visit.decide(label);
    await visit.button("startQuestions").click();
    await visit.answer(label, person, 2);
    await shot("5-interview");
    if (pictures) keep(`${pictures}-5-interview`, phone ? "4-phone" : "2-interview");
    await visit.accessible("interview");
    const turns = 2 + (await visit.answer(label, person));
    await shot("5-interview-done");
    const last = await visit.page.locator(".question").innerText();
    visit.check(last === visit.t("finishHelp"), `the interview ends with "${last}", and that is not the app's own sentence`);
    await visit.button("checkMyAnswers").click();
    await shot("6-finish");
    if (pictures) keep(`${pictures}-6-finish`, "3-finish");
    await shot("6-finish-long", true);
    await visit.accessible("finish");
    await visit.finePrint(label, ".copy--pink");
    const pdf = await visit.downloadPdf(`${pictures ?? person.form}-filled`);
    await checkPaper(visit, pdf, label, person);
    console.log(`  ${this.name}: ${turns} turns`);
    await visit.close();
  },
});

/** Only letters and digits, because a long answer can be broken into lines anywhere. */
const squash = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Every fact the person gave has to be in its own space on the printed page. Ticks are not text, so they are not checked here. */
async function checkPaper(visit: Visit, pdf: Uint8Array, label: Label, person: Person) {
  const wrong: string[] = [];
  let checked = 0;
  for (const f of label.fields) {
    const fact = person.facts[f.id];
    if (!fact || f.options.length) continue;
    // The script does not know every answer. The real agent has to.
    if (!real && (fact.expect === null || visit.language !== "es" || f.id === "apt")) continue;
    checked++;
    const printed = await textIn(pdf, f.page, f.box!);
    const wanted = (fact.expect ?? [""]).map((e) => (f.type === "date" ? e.replace(/^(\d+)-(\d+)-(\d+)$/, "$2/$3/$1") : e));
    const isRight = fact.expect ? wanted.some((w) => squash(printed).includes(squash(w))) : printed === "";
    if (!isRight) wrong.push(`PDF: "${f.label}" should show "${wanted[0]}", shows "${printed}"`);
  }
  console.log(`  ${visit.name}: ${checked - wrong.length} of ${checked} facts in their place on the PDF`);
  // A real agent may word an answer differently, so a person has to judge these. A script may not.
  for (const problem of wrong) if (real) console.log(`    ${problem}`); else visit.check(false, problem);
  for (const f of label.fields.filter((x) => x.type === "signature" || x.consent)) {
    const printed = label.origin === "made" ? await textIn(pdf, f.page, f.box!) : "";
    visit.check(printed === "", `PDF: "${f.label}" must stay empty, shows "${printed}"`);
  }
}

/** Only for the real AI: a digit that somebody wrote over. Whether the two readers disagree about it is up to them. */
const correctedRun: Run = {
  name: "corrected digits",
  async go(browser) {
    const visit = await Visit.start(browser, this.name, "en");
    await visit.chooseLanguage();
    await visit.upload(path.join(SAMPLES_DIR, "hard/corrected-3.jpg"));
    await visit.page.locator(".drafts li").waitFor();
    await visit.read();
    const decisions = visit.page.locator(".decision");
    console.log(`  ${this.name}: ${await decisions.count()} to decide`);
    if (await decisions.first().isVisible()) {
      await visit.page.waitForTimeout(9000); // Explanations and the fine print arrive a moment later.
      await visit.shot("corrected-review");
      keep("corrected-review", "1-review");
      await visit.accessible("review, corrected digits");
    }
    await visit.close();
  },
};

/** Upload, read, answer a few questions, stop early, download. */
const quickRun = (id: string, language: LanguageCode, extra: (visit: Visit, label: Label) => Promise<void> = async () => {}): Run => ({
  name: `quick: ${id}`,
  async go(browser) {
    const label = labels.get(id)!;
    const visit = await Visit.start(browser, this.name, language);
    await visit.chooseLanguage();
    await visit.upload(path.join(SAMPLES_DIR, "forms", label.file));
    await visit.page.locator(".drafts li").nth(label.page_count - 1).waitFor();
    if (id === "rent-help") {
      await visit.shot(`${id}-add`, true);
      await visit.accessible("add, own file");
    }
    await visit.read();
    await visit.finePrint(label, ".review-list");
    await visit.shot(`${id}-review`, true);
    await extra(visit, label);
    await visit.decide(label);
    await visit.button("startQuestions").click();
    await visit.answer(label, null, label.kind === "scam" ? 90 : 4);
    await visit.scamWarning(label);
    await visit.shot(`${id}-interview`);
    if (label.kind === "scam") {
      const last = await visit.page.locator(".question").innerText();
      visit.check(last === visit.t("finishTitleOpen"), `on a scam form, the interview ends with "${last}"`);
      await visit.button("checkMyAnswers").click();
    } else await visit.button("stopHere").click();
    await visit.shot(`${id}-finish`, true);
    await visit.finePrint(label, ".copy--pink");
    if (label.kind === "scam") {
      const text = await visit.page.locator("main.finish").innerText();
      for (const key of ["finishTitle", "finishHelp", "signHere"] as const) visit.check(!text.includes(visit.t(key)), `the last screen of a scam form says "${visit.t(key)}"`);
      await visit.accessible("finish, scam form");
    }
    const pdf = await visit.downloadPdf(`${id}-filled`);
    visit.check(pdf.length > 10_000, "the PDF is nearly empty");
    await visit.close();
  },
});

/** The same clinic form, the way phones, messengers and other programs save it. All of them have to come out upright, on white. */
async function clinicFiles(): Promise<{ name: string; mimeType: string; buffer: Buffer }[]> {
  const page = readFileSync(path.join(SAMPLES_DIR, "forms/clinic-intake.jpg"));
  const small = await sharp(page).resize({ width: 1200 }).toBuffer();
  const { data, info } = await sharp(page).greyscale().raw().toBuffer({ resolveWithObject: true });
  const ink = Buffer.alloc(data.length * 4); // Black where there is print, nothing at all where there is paper.
  data.forEach((light, i) => (ink[i * 4 + 3] = 255 - light));
  return Promise.all(
    [
      { name: "held-sideways.jpg", mimeType: "image/jpeg", picture: sharp(await sharp(small).rotate(270).toBuffer()).withMetadata({ orientation: 6 }).jpeg() },
      { name: "from-a-website.webp", mimeType: "image/webp", picture: sharp(small).webp() },
      { name: "old-scanner.gif", mimeType: "image/gif", picture: sharp(small).gif() },
      { name: "see-through.png", mimeType: "image/png", picture: sharp(ink, { raw: { width: info.width, height: info.height, channels: 4 } }).png() },
      { name: "12-megapixels.jpg", mimeType: "image/jpeg", picture: sharp(page).resize({ width: 3024 }).jpeg({ quality: 97 }) },
      { name: "over-4-megabytes.png", mimeType: "image/png", picture: sharp(page).sharpen({ sigma: 6, m1: 9, m2: 9 }).removeAlpha().png({ compressionLevel: 0 }) },
    ].map(async ({ picture, ...file }) => ({ ...file, buffer: await picture.toBuffer() })),
  );
}

const filesRun: Run = {
  name: "files: as phones and programs save them",
  async go(browser) {
    const visit = await Visit.start(browser, this.name, "en");
    await visit.chooseLanguage();
    for (const file of await clinicFiles()) {
      await visit.upload(file);
      const drafts = visit.page.locator(".drafts li");
      const note = visit.page.locator(".error-note");
      await drafts.or(note).first().waitFor();
      if (await note.isVisible()) {
        visit.check(false, `${file.name}: ${(await note.innerText()).split("\n")[0]}`);
        continue;
      }
      const seen = await drafts.locator("img").evaluate(async (img: HTMLImageElement) => {
        await img.decode();
        const canvas = Object.assign(document.createElement("canvas"), { width: img.naturalWidth, height: img.naturalHeight });
        const context = canvas.getContext("2d")!;
        context.fillStyle = "black"; // Shows through wherever the page has no paper of its own.
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(img, 0, 0);
        const corner = context.getImageData(20, 20, 1, 1).data;
        return { upright: canvas.height > canvas.width, white: Math.min(corner[0]!, corner[1]!, corner[2]!) > 200 };
      });
      visit.check(seen.upright, `${file.name} is not upright`);
      visit.check(seen.white, `${file.name} has no white paper`);
      await visit.button("remove").click();
      await drafts.first().waitFor({ state: "detached" });
    }
    await visit.close();
  },
};

/** Takes away what browsers learned after spring 2023. Next.js itself goes back that far. */
const FORGET = `(() => {
  if (globalThis.isOld) return;
  globalThis.isOld = true;
  const forget = (from, ...names) => names.forEach((name) => delete from?.[name]);
  forget(Promise, "withResolvers", "try");
  forget(Object, "groupBy");
  forget(Map, "groupBy");
  for (const kind of [Map, WeakMap]) forget(kind.prototype, "getOrInsert", "getOrInsertComputed");
  forget(Set.prototype, "union", "intersection", "difference", "symmetricDifference", "isSubsetOf", "isSupersetOf", "isDisjointFrom");
  forget(Object.getPrototypeOf(Object.getPrototypeOf([].values())), "map", "filter", "take", "drop", "flatMap", "reduce", "toArray", "forEach", "some", "every", "find");
  forget(Array, "fromAsync");
  forget(Math, "sumPrecise", "f16round");
  forget(RegExp, "escape");
  forget(Error, "isError");
  forget(URL, "parse", "canParse");
  forget(AbortSignal, "any");
  forget(Uint8Array, "fromBase64", "fromHex");
  forget(Uint8Array.prototype, "toBase64", "toHex", "setFromBase64", "setFromHex");
  forget(ArrayBuffer.prototype, "transfer", "transferToFixedLength");
  forget(Response.prototype, "bytes");
  forget(Blob.prototype, "bytes");
  forget(ReadableStream.prototype, Symbol.asyncIterator, "values");
  const open = globalThis.createImageBitmap;
  globalThis.createImageBitmap = (...given) =>
    given.at(-1)?.imageOrientation === "from-image" ? Promise.reject(new TypeError("from-image is not a valid value")) : open(...given);
})();`;

/** Background workers do not get what is added to a page, so it goes in front of every script. */
async function goBackToSpring2023(page: Page) {
  await page.addInitScript(FORGET);
  await page.route(/\.m?js(\?|$)/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${FORGET}\n${await response.text()}` });
  });
}

const oldBrowserRun: Run = {
  name: "old: a browser of spring 2023",
  async go(browser) {
    const label = labels.get("food-benefits")!;
    const visit = await Visit.start(browser, this.name, "es", { phone: true, prepare: goBackToSpring2023 });
    const { page } = visit;
    const workers: Promise<boolean>[] = [];
    page.on("worker", (worker) => workers.push(worker.evaluate(() => "isOld" in globalThis).catch(() => true))); // Some are gone quickly.
    await visit.chooseLanguage();

    const [photo] = await clinicFiles();
    await visit.upload(photo!);
    const drafts = page.locator(".drafts li");
    await drafts.or(page.locator(".error-note")).first().waitFor();
    const shape = await drafts.locator("img").evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalHeight / img.naturalWidth));
    visit.check(shape > 1.2, "a photo taken sideways is not turned upright");
    await visit.button("remove").click();

    await visit.upload(path.join(SAMPLES_DIR, "forms", label.file));
    await drafts.nth(label.page_count - 1).waitFor();
    const drawn = await drafts.locator("img").first().evaluate(async (img: HTMLImageElement) => {
      const reader = new FileReader();
      reader.readAsDataURL(await (await fetch(img.src)).blob());
      await new Promise((done) => (reader.onload = done));
      return reader.result as string;
    });
    const [here, original] = await Promise.all(
      [Buffer.from(drawn.split(",")[1]!, "base64"), path.join(SAMPLES_DIR, `forms/${label.id}-page1.png`)].map((picture) =>
        sharp(picture).greyscale().resize(170, 220, { fit: "fill" }).raw().toBuffer(),
      ),
    );
    const most = here!.reduce((max, light, i) => Math.max(max, Math.abs(light - original![i]!)), 0);
    visit.check(most < 60, `parts of the PDF page are missing or different: ${most} of 255`);
    await visit.read();
    await visit.decide(label);
    await visit.button("startQuestions").click();
    await visit.answer(label, null, 3);
    await visit.button("stopHere").click();
    const pdf = await visit.downloadPdf("old-browser-filled");
    visit.check(pdf.length > 10_000, "the PDF is nearly empty");
    visit.check(!(await page.evaluate(() => "groupBy" in Object)), "this browser is not old after all");
    visit.check(workers.length > 0 && (await Promise.all(workers)).every(Boolean), "the background workers are not old");
    await visit.close();
  },
};

/** "Back" on a phone goes one screen back, and no answer gets lost on the way. */
const backRun: Run = {
  name: "back: the button of the phone",
  async go(browser) {
    const label = labels.get("address-change")!;
    const elsewhere = "data:text/html,The%20page%20they%20came%20from";
    const visit = await Visit.start(browser, this.name, "es", { phone: true, prepare: async (page) => void (await page.goto(elsewhere)) });
    const { page } = visit;
    const isAt = async (screen: string, what: string) => {
      await page.waitForTimeout(400);
      visit.check(await page.locator(`main.${screen}`).isVisible(), what);
    };
    const back = async (screen: string) => {
      await page.goBack();
      await page.locator(`main.${screen}`).waitFor();
    };
    const answered = () => page.locator(".progress-text").innerText();
    /** The tab remembers its language. The page then changes to it, and a tap right after that does not count. */
    const isSpanishAgain = async () => {
      await page.locator("html[lang=es]").waitFor({ state: "attached" });
      await page.waitForTimeout(600);
    };

    await visit.chooseLanguage();
    await visit.openSample(label);
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    await page.route("**/api/extract", (route) => held.then(() => route.continue()).catch(() => {}), { times: 1 });
    await visit.button("readMyForm").click();
    await page.locator("main.reading").waitFor();
    await back("add");
    letGo();
    await page.waitForTimeout(1200);
    await isAt("add", "a reading that was called off came back");

    await visit.button("readMyForm").click();
    await page.locator("main.review").waitFor();
    await visit.decide(label);
    await visit.button("startQuestions").click();
    await visit.answer(label, null, 2);
    const before = await answered();
    await back("review");
    await page.goForward();
    await isAt("review", "forward left out the button that prepares the questions");
    await visit.button("startQuestions").click();
    await page.locator(".question").waitFor();
    visit.check((await answered()) === before, `answers got lost: "${before}" became "${await answered()}"`);

    await visit.button("stopHere").click();
    await page.locator("main.finish").waitFor();
    await back("interview");
    await page.locator(".question").waitFor();
    await back("review");
    await back("add");
    await back("welcome");
    await page.goBack();
    visit.check(page.url() === elsewhere, "the app does not let people leave");

    // Loading the page again starts from the beginning, wherever the person was.
    await page.goForward();
    await isSpanishAgain();
    await visit.chooseLanguage();
    await visit.openSample(label);
    await page.reload();
    await page.locator("main.welcome").waitFor();
    await isAt("welcome", "the app does not start again after loading");

    // Many people tap twice. That is still one step back, and never the way out of the app.
    await isSpanishAgain();
    await visit.chooseLanguage();
    await visit.openSample(label);
    await visit.button("readMyForm").click();
    await page.locator("main.review").waitFor();
    await page.waitForTimeout(600);
    /** The page does it by itself. On a busy computer, the second tap of a robot can come much later. */
    const tapTwice = async (pause: number) => {
      const { x, y } = (await visit.button("goBack").boundingBox())!;
      await page.evaluate(
        async ([left, top, ms]) => {
          for (let i = 0; i < 2; i++) {
            document.elementFromPoint(left! + 9, top! + 9)?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
            if (ms) await new Promise((done) => setTimeout(done, ms));
          }
        },
        [x, y, pause],
      );
    };
    await tapTwice(150);
    await isAt("add", "two taps on \"Go back\" went back two steps");
    await page.waitForTimeout(300);
    await tapTwice(0);
    await isAt("welcome", "two quick taps on \"Go back\" led out of the app");

    // "Start over" leaves nothing behind that "back" could bring up again.
    await page.reload();
    await isSpanishAgain();
    await visit.chooseLanguage();
    await visit.openSample(label);
    await visit.button("readMyForm").click();
    await page.locator("main.review").waitFor();
    await page.waitForTimeout(600);
    await visit.button("startOver").click();
    await page.locator("main.welcome").waitFor();
    await page.waitForTimeout(400);
    await page.goBack();
    visit.check(page.url() === elsewhere, "back after starting over does not leave the app");
    await visit.close();
  },
};

/** "April 1988" is saved as far as it was said. On the last screen, the calendar asks for the day. */
const partialDateRun: Run = {
  name: "finish: a date without its day",
  async go(browser) {
    const label = labels.get("clinic-intake")!;
    const visit = await Visit.start(browser, this.name, "es", { phone: true });
    const { page } = visit;
    await page.route("**/api/interview", async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replaceAll('"value":"1988-04-03"', '"value":"1988-04"');
      await route.fulfill({ response, body });
    });
    await visit.chooseLanguage();
    await visit.openSample(label);
    await visit.button("readMyForm").click();
    await page.locator("main.review").waitFor();
    await visit.decide(label);
    await visit.button("startQuestions").click();
    await visit.answer(label, MARIA, 6);
    await visit.button("stopHere").click();

    const born = page.locator(".answers li", { has: page.locator(".answer-label", { hasText: "Date of birth" }) });
    const written = () => born.locator(".answer-value").innerText();
    visit.check((await written()) === "Apr 1988", `a month without a day is shown as "${await written()}"`);
    await born.locator(".link", { hasText: visit.t("change") }).click();
    await born.locator('input[type="date"]').fill("1988-04-03");
    await born.getByRole("button", { name: visit.t("save"), exact: true }).click();
    visit.check((await written()) === "04/03/1988", `the day from the calendar became "${await written()}"`);
    await visit.close();
  },
};

/** The moment this app is made for. Nobody goes past a doubt without noticing, and no decision is final. */
const decisionRun: Run = {
  name: "review: a disagreement, the decision, and the way back",
  async go(browser) {
    const label = labels.get("address-change")!;
    const number = label.fields.find((f) => f.id === "member_no")!.value!.slice(-4);
    for (const phone of [false, true]) {
      const visit = await Visit.start(browser, this.name, "es", { phone });
      const { page } = visit;
      const saysAtTheTop = (key: StringKey) => page.locator(".review-head .lead", { hasText: visit.t(key) }).isVisible();
      const goesOnFrom = (selector: string) => page.evaluate((wanted) => document.activeElement?.matches(wanted) ?? false, selector);
      await visit.chooseLanguage();
      await visit.openSample(label);
      await visit.button("readMyForm").click();
      await page.locator("main.review").waitFor();
      const open = page.locator(".decision");
      const count = await open.count();
      visit.check(await open.filter({ hasText: visit.t("differsValue") }).isVisible(), "the readers agree about the number, so this proves nothing");
      visit.check(await saysAtTheTop("reviewDecide"), "the line at the top does not say that there is something to decide");
      visit.check((await page.locator(".field:has(.decision) .confidence--high").count()) === 0, "a question is called clear while the readers disagree about it");

      // The large button leads to the decision, not past it. There, the writing itself can be seen.
      await page.locator(".next").getByRole("button", { name: `${visit.t("lookAtThese")} (${count})`, exact: true }).click();
      visit.check(await goesOnFrom(".group--look"), "the button does not lead to the decisions");
      visit.check(await open.first().locator(".paper-focus").isVisible(), "the decision does not show the place on the paper");
      const marked = await open.filter({ hasText: visit.t("differsValue") }).locator(".reading-card mark").allInnerTexts();
      visit.check(marked.join() === "8,6", `the readers differ in the last digit, but "${marked.join()}" is marked`);
      // A helper who only speaks English has to understand it too.
      const english = translator("en");
      const forHelpers = await open.filter({ hasText: visit.t("differsValue") }).locator(".in-english").innerText();
      visit.check(forHelpers === `${english("readersDisagree")}. ${english("differsValue")}`, `the decision says in English: "${forHelpers}"`);
      await page.waitForTimeout(800);
      await visit.accessible("review, a disagreement");

      await visit.decide(label);
      const settled = page.locator(".settled", { hasText: number });
      visit.check(await settled.isVisible(), "the screen does not say what the person chose");
      visit.check(await page.locator(".group--decided", { hasText: visit.t("decided") }).isVisible(), "the screen does not say that the person decided");
      visit.check(!(await saysAtTheTop("reviewAllGood")), "the screen says that the readers agree, although a person had to decide");
      await page.waitForFunction(() => document.activeElement?.matches(".group--decided")).catch(() => visit.check(false, "after the decision, the place on the page is lost"));

      await settled.getByRole("button").click();
      visit.check((await open.count()) === 1, "a decision cannot be taken back");
      visit.check(await saysAtTheTop("reviewDecide"), "after taking a decision back, the line at the top is wrong");
      await visit.decide(label);

      // This form asks for two ZIP codes. The part of the form says which one is meant.
      const names = await page.locator(".field-label").allTextContents();
      for (const part of ["Old address", "New address"]) visit.check(names.some((name) => name.startsWith(`${part}: ZIP code`)), `nothing says which ZIP code belongs to "${part}"`);

      // The marks on the paper are smaller than a finger, so a tap beside one counts. A screen reader finds the same questions in the list.
      const paper = page.locator(".paper-page").first();
      const position = await paper.evaluate((sheet) => {
        const [all, line] = [sheet, sheet.querySelector(".paper-marker")!].map((part) => part.getBoundingClientRect()) as [DOMRect, DOMRect];
        return { x: line.left + line.width / 2 - all.left, y: line.bottom + 3 - all.top };
      });
      await paper.click({ position });
      visit.check((await page.locator(".paper-marker").first().getAttribute("class"))!.includes("is-focus"), "a tap right below a line on the paper does not choose its question");
      visit.check((await page.getByRole("button", { name: /^\d+$/ }).count()) === 0, "the marks on the paper are buttons that are only called by a number");
      await visit.button("startQuestions").click();
      await page.locator("main.interview").waitFor();
      await visit.close();
    }
  },
};

/** A swipe by accident must not cost a minute, a promise or a decision. And a helper may want another language. */
const keptRun: Run = {
  name: "back: the same pages are not read twice",
  async go(browser) {
    const label = labels.get("address-change")!;
    const number = label.fields.find((f) => f.id === "member_no")!.value!.slice(-4);
    const visit = await Visit.start(browser, this.name, "es", { phone: true });
    const { page } = visit;
    const asked = { extract: 0, explain: 0, scan: 0 };
    page.on("request", (request) => {
      const what = new URL(request.url()).pathname.replace("/api/", "");
      if (what in asked) asked[what as keyof typeof asked]++;
    });
    const settled = page.locator(".settled", { hasText: number });
    const goBack = async () => {
      await page.goBack();
      await page.locator("main.add").waitFor();
    };
    const lookAgain = async () => {
      await visit.button("readMyForm").click();
      await page.locator("main.review").waitFor();
    };

    await visit.chooseLanguage();
    await visit.upload(path.join(SAMPLES_DIR, "forms", label.file));
    await page.locator(".drafts li").waitFor();
    await visit.read();
    await visit.finePrint(label, ".review-list");
    await visit.decide(label);
    const first = { ...asked };
    await goBack();
    visit.check(!(await page.locator(".promise").isVisible()), "the promise about the same photo is asked for again");
    await lookAgain();
    visit.check(await settled.isVisible(), "the decision got lost");
    visit.check(JSON.stringify(asked) === JSON.stringify(first), `asked the AI again: ${JSON.stringify(asked)} after ${JSON.stringify(first)}`);

    // In another language, only the words around the form are new.
    await goBack();
    await page.goBack();
    await page.locator("main.welcome").waitFor();
    visit.language = "fr";
    await page.waitForTimeout(600); // A tap right after the change of the screen does not count.
    await page.getByRole("button", { name: LANGUAGES.fr.native, exact: true }).click();
    await page.locator("html[lang=fr]").waitFor({ state: "attached" });
    await page.waitForTimeout(600);
    await page.locator(".hero .welcome-go").click();
    await page.locator("main.add").waitFor();
    await lookAgain();
    visit.check(await settled.isVisible(), "the decision got lost with the language");
    await visit.finePrint(label, ".review-list");
    visit.check(asked.extract === first.extract, "the pages were read again for another language");
    visit.check(asked.explain > first.explain && asked.scan > first.scan, "the explanations are still in the first language");

    // A page that was turned is another page.
    await goBack();
    await visit.button("turn").click();
    await page.locator(".promise").waitFor();
    await visit.close();
  },
};

/** The list and the paper belong together, and no decision is made by accident or without its explanation. */
const listRun: Run = {
  name: "review: from the list to the paper, and no tap by accident",
  async go(browser) {
    // Two pages: the last question is far down in the list, and its place far down on the paper.
    for (const phone of [false, true]) {
      const visit = await Visit.start(browser, this.name, "es", { phone });
      const { page } = visit;
      await visit.chooseLanguage();
      await visit.openSample(labels.get("food-benefits")!);
      await visit.button("readMyForm").click();
      await page.locator("main.review").waitFor();
      await page.locator(".review .working").waitFor({ state: "detached" });
      for (const more of await page.locator(".fields-more:not([open]) summary").all()) await more.click();
      const number = page.locator("button.field-number").last();
      await number.scrollIntoViewIfNeeded();
      await page.waitForTimeout(700);
      const before = await number.boundingBox();
      await number.click();
      await page.waitForTimeout(1200);
      const mark = page.locator(".paper-marker.is-focus");
      const isInSight = await mark.evaluate((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      });
      visit.check(isInSight, `${phone ? "phone" : "laptop"}: the number in the list does not lead to its place on the paper`);
      const after = await number.boundingBox();
      if (!phone) visit.check(before!.y === after!.y, "laptop: the list moved, although only the paper should");
      const tone = (part: string) => page.locator(part).last().getAttribute("class");
      visit.check((await tone("button.field-number"))!.includes(/paper-marker--(agree|look|you|other)/.exec((await mark.getAttribute("class"))!)![1]!), "the number in the list has another colour than its mark");
      if (phone) {
        await mark.click();
        await page.waitForTimeout(1200);
        const { y } = (await number.boundingBox())!;
        visit.check(y > 0 && y < 844, "phone: a tap on the paper does not lead back to the list");
      }
      await visit.close();
    }

    // Two forms with a decision each. The explanations arrive late, as they do with a real AI. On a phone, the buttons stand below each other.
    const visit = await Visit.start(browser, this.name, "es", { phone: true });
    const { page } = visit;
    const open = page.locator(".decision");
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    await page.route("**/api/explain", (route) => held.then(() => route.continue()).catch(() => {}));
    await visit.chooseLanguage();
    await visit.upload(...["clinic-intake.jpg", "address-change.jpg"].map((file) => path.join(SAMPLES_DIR, "forms", file)));
    await visit.read();
    await page.locator(".review .working").waitFor({ state: "detached" });
    visit.check((await open.count()) === 2, `${await open.count()} decisions instead of 2`);
    const lookAt = async (part: string) => {
      await page.evaluate((selector) => document.querySelector(selector)!.scrollIntoView({ block: "center" }), part);
      await page.waitForTimeout(700);
    };
    await lookAt(".decision .readings, .decision .row");
    await visit.tapsInTheMoment(".decision button", ".field:has(.decision) .field-help", letGo);
    visit.check((await open.count()) === 2, "a tap in the moment when an explanation arrived made a decision");
    await lookAt(".decision .readings, .decision .row");
    await visit.tapsInTheMoment(".decision button", ".settled", () => open.first().locator(".reading-card button, .row button").first().click());
    visit.check((await open.count()) === 1, `after one decision, ${await open.count()} are open instead of 1`);
    await visit.close();

    // The free requests of the day can run out in between. Then the screen says what is missing.
    const without = await Visit.start(browser, this.name, "es");
    await without.page.route("**/api/explain", (route) => route.fulfill({ contentType: "application/x-ndjson", body: '{"type":"error","code":"daily_limit"}\n' }));
    await without.chooseLanguage();
    await without.openSample(labels.get("address-change")!);
    await without.button("readMyForm").click();
    await without.page.locator("main.review").waitFor();
    const missing = without.page.locator(".field:has(.decision)", { hasText: without.t("noExplanation") });
    await missing.first().waitFor({ timeout: 5000 }).catch(() => without.check(false, "a decision has no explanation, and nothing says so"));
    await without.close();
  },
};

/** An answer only changes when the person changes it, however often they go back and forth. */
const correctionRun: Run = {
  name: "back: no answer changes by itself",
  async go(browser) {
    const label = labels.get("clinic-intake")!;
    const visit = await Visit.start(browser, this.name, "es");
    const { page } = visit;
    const row = (name: string) => page.locator(".answers li", { has: page.locator(".answer-label", { hasText: name }) });
    const valueOf = (name: string) => row(name).locator(".answer-value").innerText();

    await visit.chooseLanguage();
    await visit.openSample(label);
    await visit.button("readMyForm").click();
    await page.locator("main.review").waitFor();
    await visit.decide(label);
    await visit.button("startQuestions").click();
    await visit.answer(label, MARIA, 2);

    // After the review, the conversation starts again. She still has no second name.
    await page.goBack();
    await page.locator("main.review").waitFor();
    await visit.button("startQuestions").click();
    await page.locator(".question").waitFor();
    await visit.button("stopHere").click();
    await page.locator("main.finish").waitFor();
    const initial = await valueOf("Middle initial");
    visit.check(initial === visit.t("doesNotApply"), `what does not apply became "${initial}"`);

    // She corrects her name, goes back to the questions, and does not wait for the AI.
    await row("Last name").locator(".link", { hasText: visit.t("change") }).click();
    await page.locator(".editor input").fill("López Ribera");
    await page.locator(".editor").getByRole("button", { name: visit.t("save"), exact: true }).click();
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    await page.route("**/api/interview", (route) => held.then(() => route.continue()).catch(() => {}), { times: 1 });
    await visit.button("backToQuestions").click();
    await page.locator(".interview-talk .working").waitFor();
    await visit.button("stopHere").click();
    await page.locator("main.finish").waitFor();
    await visit.button("backToQuestions").click();
    await page.locator(".question").waitFor();
    letGo();
    await visit.button("stopHere").click();
    await page.locator("main.finish").waitFor();
    const name = await valueOf("Last name");
    visit.check(name === "López Ribera", `the corrected name became "${name}" again`);
    await visit.close();
  },
};

/** Nobody should have to find their language twice, start over, or tap in vain. */
const returnRun: Run = {
  name: "welcome: another language, a reload, the way back, and a tap before the app is there",
  async go(browser) {
    const visit = await Visit.start(browser, this.name, "fr", { phone: true, locale: "es-MX" });
    const { page } = visit;
    const tile = (code: LanguageCode) => page.getByRole("button", { name: LANGUAGES[code].native, exact: true });
    const isIn = async (code: LanguageCode) => {
      await page.locator(`html[lang=${code}]`).waitFor({ state: "attached" });
      await page.waitForTimeout(600); // A tap right after the change of the language does not count.
    };
    /** The keyboard goes on from here, and it can be seen below the warning, which stays at the top. */
    const goesOnFrom = (selector: string) =>
      page.locator(selector).evaluate((place) => {
        const { top, bottom } = place.getBoundingClientRect();
        return place === document.activeElement && top >= document.querySelector(".banner")!.getBoundingClientRect().bottom - 1 && bottom <= innerHeight;
      });

    // Under "Change language", nothing but the language changes.
    await isIn("es");
    visit.check((await tile("es").getAttribute("aria-current")) === "true", "the language of the page is not marked");
    await tile("fr").click();
    await isIn("fr");
    visit.check(await page.locator("main.welcome").isVisible(), "changing the language leads away from the first screen");
    visit.check(await goesOnFrom("main h1"), "after a change of the language, the page does not go on from its heading");
    visit.check((await page.title()).includes(visit.t("tagline").replace("\n", " ")), "the tab has a title in another language");

    // Phones often load a tab again after the camera.
    await page.reload();
    await isIn("fr");

    // To the samples, and from there back to the languages.
    const toLanguages = async () => {
      await page.waitForTimeout(600); // Right after a new screen, no tap in the header counts.
      await page.getByRole("button", { name: `${visit.t("changeLanguage")}: ${LANGUAGES.fr.native}`, exact: true }).click();
      await page.locator("main.welcome").waitFor();
    };
    await visit.button("orSample").click();
    await page.locator(".samples h2").waitFor();
    visit.check(await goesOnFrom(".samples h2"), "the link to the samples does not lead to them");
    await toLanguages();
    visit.check(await goesOnFrom(".choose"), "the button for the language does not lead to the languages");
    await page.locator(".hero .welcome-go").click();
    await page.locator(".add h1").waitFor();
    visit.check(await goesOnFrom(".add h1"), "a new screen does not begin with its heading");

    // English leads on, because its page has no main button.
    await toLanguages();
    await tile("en").click();
    await page.locator(".add h1", { hasText: translator("en")("addTitle") }).waitFor();
    await visit.close();

    // On a slow line, the languages can be seen before the app can hear a tap.
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    const early = await Visit.start(browser, this.name, "ur", {
      phone: true,
      early: true,
      prepare: async (page) => {
        await page.route("**/_next/static/**/*.js", async (route) => {
          await held;
          await route.continue();
        });
      },
    });
    for (const code of ["ar", "ur"] as const) await early.page.getByRole("button", { name: LANGUAGES[code].native, exact: true }).click();
    const waiting = await early.page.locator('.language[aria-busy="true"]').evaluateAll((all) => all.map((e) => (e as HTMLElement).lang).join());
    early.check(waiting === "ur", `before the app is there, a tap shows nothing or too much: "${waiting}"`);
    letGo();
    await early.page.locator(".add h1", { hasText: early.t("addTitle") }).waitFor();
    await early.close();

    // While the page loads, the page and the app can both hear the same tap. It still leads on by one screen, not by two.
    const twice = await Visit.start(browser, this.name, "fr", { phone: true });
    await twice.page.getByRole("button", { name: LANGUAGES.fr.native, exact: true }).evaluate((button) => {
      (button as HTMLElement).click();
      (button as HTMLElement).click();
    });
    await twice.page.locator(".add h1", { hasText: twice.t("addTitle") }).waitFor();
    await twice.page.goBack();
    await twice.page.waitForTimeout(400);
    twice.check(await twice.page.locator("main.welcome").isVisible(), "one tap on a language has to be taken back twice");
    await twice.close();
  },
};

/** The picture explains the idea without words. So it plays when somebody can see it, and it is never left half empty. */
const pictureRun: Run = {
  name: "welcome: the picture plays when somebody gets there, and is complete without any help",
  async go(browser) {
    const look = (page: Page) =>
      page.locator(".crossing").evaluate((picture) => {
        const parts = [...picture.querySelectorAll(".crossing-slip, .crossing-slip em, .draws, .appears, .writes")];
        return {
          hidden: parts.filter((e) => getComputedStyle(e).visibility === "hidden" || Number(getComputedStyle(e).opacity) < 1).length,
          playing: picture.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
        };
      });
    /** Notes if the picture ever waits, however short that is. */
    const watch = async (page: Page) =>
      void (await page.addInitScript(() =>
        new MutationObserver(() => {
          if (document.querySelector(".crossing--waits")) document.documentElement.dataset.waited = "yes";
        }).observe(document, { attributes: true, childList: true, subtree: true }),
      ));
    const hasWaited = (page: Page) => page.evaluate(() => document.documentElement.dataset.waited === "yes");

    const phone = await Visit.start(browser, this.name, "es", { phone: true, locale: "es-ES" });
    await phone.page.locator("html[lang=es]").waitFor({ state: "attached" });
    await phone.page.locator(".crossing--waits").waitFor({ state: "attached" });
    const before = await look(phone.page);
    phone.check(before.hidden === 5 && before.playing === 0, `below the first screen, the picture does not wait: ${JSON.stringify(before)}`);
    await phone.page.evaluate(() => addEventListener("animationstart", () => (document.documentElement.dataset.plays = "yes")));
    await phone.playPicture();
    phone.check((await phone.page.locator("html").getAttribute("data-plays")) === "yes", "the picture does not play when somebody gets there");
    phone.check((await look(phone.page)).hidden === 0, "after it has played, something is missing in the picture");
    await phone.close();

    // On a laptop, the picture is in sight from the start. The film begins with it.
    const laptop = await Visit.start(browser, this.name, "en", { prepare: watch });
    await laptop.playPicture();
    await laptop.page.waitForTimeout(500);
    laptop.check(!(await hasWaited(laptop.page)), "on a laptop, the picture is interrupted");
    laptop.check((await look(laptop.page)).hidden === 0, "on a laptop, something is missing in the picture");
    const lines = await laptop.page.locator(".not-private summary").evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
    laptop.check(lines === 1, `on a laptop, the sentence about "not private" takes ${lines} lines`);
    await laptop.close();

    for (const [what, prepare] of [
      ["without IntersectionObserver", (page: Page) => page.addInitScript(() => void Reflect.deleteProperty(window, "IntersectionObserver"))],
      ["without motion", (page: Page) => page.emulateMedia({ reducedMotion: "reduce" })],
      ["without JavaScript", (page: Page) => page.route("**/_next/static/**/*.js", (route) => route.abort())],
    ] as const) {
      const visit = await Visit.start(browser, this.name, "en", { phone: true, losesConnection: true, prepare: async (page) => void (await prepare(page)) });
      await visit.page.waitForFunction(() => document.querySelector(".crossing")!.getAnimations({ subtree: true }).every((a) => a.playState === "finished"));
      await visit.page.waitForTimeout(500);
      const { hidden } = await look(visit.page);
      visit.check(hidden === 0, `${what}, ${hidden} parts of the picture are missing`);
      await visit.close();
    }
  },
};

/** Without a mouse: every screen says where you are, and nothing you reach is hidden behind a fixed bar. */
const keyboardRun: Run = {
  name: "keyboard: every screen without a mouse",
  async go(browser) {
    const label = labels.get("clinic-intake")!;
    for (const phone of [false, true]) {
      const visit = await Visit.start(browser, this.name, "en", { phone });
      const { page } = visit;
      const titles = new Set<string>();
      const walk = async (screen: string) => {
        await page.waitForTimeout(150);
        titles.add(await page.title());
        const start = await page.evaluate(() => document.activeElement?.closest("main") !== null);
        visit.check(start || screen === "welcome", `${screen}: the place on the page is lost`);
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press("Tab");
          await page.waitForTimeout(60); // Safari scrolls a moment after it has moved on.
          const at = await page.evaluate(() => {
            const e = document.activeElement as HTMLElement | null;
            if (!e || e === document.body) return null;
            const { left, top, width, height } = e.getBoundingClientRect();
            const [x, y] = [left + width / 2, top + Math.min(height, innerHeight) / 2];
            const front = document.elementFromPoint(x, y);
            const { outlineStyle, outlineWidth } = getComputedStyle(e);
            // The label of the test mode lies on top of everything, and a visitor never sees it.
            const covered = height < innerHeight / 2 && !(front && (e.contains(front) || front.contains(e) || front.className === "test-mode"));
            return { what: `${e.className} "${(e.getAttribute("aria-label") ?? e.innerText).slice(0, 30)}"`, covered, y: Math.round(top), of: innerHeight, ring: outlineStyle !== "none" && parseFloat(outlineWidth) >= 2 };
          });
          if (!at) break;
          visit.check(!at.covered, `${screen}: hidden behind something: ${at.what} at ${at.y} of ${at.of} px`);
          visit.check(at.ring, `${screen}: no mark around ${at.what}`);
        }
      };
      await walk("welcome");
      await visit.chooseLanguage();
      await visit.openSample(label);
      await walk("add");
      await visit.button("readMyForm").click();
      await page.locator("main.review").waitFor();
      await page.locator(".review .working").waitFor({ state: "detached" });
      await walk("review");
      const spot = page.locator("button.field-number").first();
      await spot.press("Enter");
      visit.check((await spot.getAttribute("aria-pressed")) === "true", "a question cannot be shown on the paper by keyboard");
      await visit.button("startQuestions").click();
      await page.locator(".question").waitFor();
      await page.waitForTimeout(500);
      await walk("interview");
      await visit.button("stopHere").click();
      await page.locator("main.finish").waitFor();
      await walk("finish");
      visit.check(titles.size === 5, `the tab does not say which screen this is: ${[...titles].join(", ")}`);
      await visit.close();
    }
  },
};

/** The connection breaks at the three worst moments. It is named, nothing gets lost, and trying again works. */
const offlineRun: Run = {
  name: "offline: the connection breaks",
  async go(browser) {
    const label = labels.get("address-change")!;
    const visit = await Visit.start(browser, this.name, "es", { phone: true, losesConnection: true });
    const { page } = visit;
    const note = page.locator(".error-note", { hasText: errorText("es", "offline").title });
    const answered = () => page.locator(".progress-text").innerText();
    const breakDuring = async (what: () => Promise<void>) => {
      await page.context().setOffline(true);
      await what();
      await note.waitFor();
      await page.context().setOffline(false);
    };

    await visit.chooseLanguage();
    await visit.openSample(label);
    await breakDuring(() => visit.button("readMyForm").click());
    await visit.button("tryAgain").click();
    await page.locator("main.review").waitFor();
    await visit.decide(label);
    await visit.button("startQuestions").click();
    await visit.answer(label, null, 1);

    const before = await answered();
    await breakDuring(async () => {
      await page.locator("#answer").fill("503 555 0199");
      await visit.button("send").click();
    });
    visit.check((await answered()) === before, "earlier answers got lost with the connection");
    await visit.button("tryAgain").click();
    await page.locator(".question").waitFor();
    visit.check((await answered()) !== before, "the answer that was on its way got lost");

    await visit.button("stopHere").click();
    await page.locator("main.finish").waitFor();
    await page.waitForTimeout(1500); // Long enough to fetch what the PDF needs.
    await page.context().setOffline(true);
    const pdf = await visit.downloadPdf("offline-filled");
    visit.check(pdf.length > 10_000, "the PDF is nearly empty");
    await visit.close();
  },
};

/** The first screen changes its language by itself, and a language may not arrive. Nobody should end up on a page they cannot read. */
const welcomeRun: Run = {
  name: "welcome: a tap in the wrong moment, and a language that does not arrive",
  async go(browser) {
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    const running = (page: Page) => page.waitForResponse("**/api/status");
    let isRunning: Promise<unknown> | undefined;

    // The texts in French are held back, as on a slow phone.
    const visit = await Visit.start(browser, this.name, "fr", {
      phone: true,
      locale: "fr-FR",
      early: true,
      prepare: async (page) => {
        let begun = false;
        page.on("request", (request) => void (begun ||= request.url().endsWith("/api/status")));
        await page.route("**/_next/static/**", async (route) => {
          if (begun) await held;
          await route.continue();
        });
        isRunning = running(page);
      },
    });
    const { page } = visit;
    await isRunning;
    await visit.tapsWhile("html[lang=fr]", letGo);
    await page.locator(".hero .welcome-go").click();
    await page.locator(".add h1", { hasText: visit.t("addTitle") }).waitFor();
    await visit.close();

    // A device in English whose owner reads Korean too. Korean moves up, and no finger lands on it by accident.
    let start = () => {};
    const waiting = new Promise<void>((resolve) => (start = resolve));
    const both = await Visit.start(browser, this.name, "en", {
      phone: true,
      early: true,
      prepare: async (page) => {
        await page.addInitScript(() => void Object.defineProperty(navigator, "languages", { value: ["en-US", "ko-KR", "en"] }));
        await page.route("**/_next/static/**/*.js", async (route) => {
          await waiting;
          await route.continue();
        });
      },
    });
    const order = () => both.page.locator(".language").evaluateAll((all) => all.map((e) => (e as HTMLElement).lang).join(" "));
    const fromServer = await order();
    both.check(fromServer === inOrder("en", []).join(" "), `before the app is there, the list is ${fromServer}`);
    await both.tapsWhile(".language:nth-of-type(2)[lang=ko]", start);
    const now = await order();
    both.check(now === inOrder("en", ["ko"]).join(" "), `with a browser in English and Korean, the list is ${now}`);
    both.language = "ko";
    await loadLanguage("ko");
    await both.chooseLanguage();
    await both.page.locator(".add h1", { hasText: both.t("addTitle") }).waitFor();
    await both.close();

    const other = await Visit.start(browser, this.name, "vi", { phone: true, losesConnection: true, prepare: async (page) => void (isRunning = running(page)) });
    await isRunning;
    const tapped = other.page.getByRole("button", { name: LANGUAGES.vi.native, exact: true });
    await other.page.route("**/_next/static/**", (route) => route.abort());
    await tapped.click();
    // In the language that was tapped, although its texts did not arrive.
    await other.page.locator(".error-note[lang=vi]", { hasText: errorText("vi", "offline").title }).waitFor();
    other.check(await other.page.locator("main.welcome").isVisible(), "went on without the texts");
    other.check(await tapped.evaluate((button) => button === document.activeElement), "the place on the page is lost");
    await other.accessible("welcome, a language did not arrive");
    await other.fits("1-welcome-no-language");
    await other.shot("welcome-no-language");
    await other.page.unroute("**/_next/static/**");
    await tapped.click();
    await other.page.locator(".add h1", { hasText: other.t("addTitle") }).waitFor();
    await other.close();
  },
};

/** Browsers name these two differently. */
const LOCALES: Partial<Record<LanguageCode, string>> = { tl: "fil-PH", zh: "zh-CN" };

/** The whole way on a phone that is set to this language. */
const languageRun = (code: LanguageCode): Run => ({
  name: `language: ${code}`,
  async go(browser) {
    const visit = await Visit.start(browser, this.name, code, { phone: true, locale: LOCALES[code] ?? code, scale: withPictures ? 2 : 1 });
    const [firstLine] = visit.t("tagline").split("\n");
    await visit.page.locator("h1", { hasText: firstLine }).waitFor(); // Without choosing anything.
    const says = visit.page.locator(`html[lang="${code}"]`); // For screen readers.
    await says.waitFor({ state: "attached", timeout: 3000 }).catch(() => visit.check(false, "the page does not say which language it is in"));
    await visit.fits("1-welcome");
    await visit.firstScreen();
    await visit.explainsNotPrivate();
    await visit.page.waitForTimeout(500); // A tap right after the change of the language does not count.
    await visit.chooseLanguage();
    await visit.fits("2-add");
    await visit.headerIsFree("2-add");
    await visit.saysItBeforeThePhoto();
    await visit.openSample(labels.get("address-change")!);
    await visit.fits("3-ready");
    await visit.button("readMyForm").click();
    await visit.page.locator(".review").waitFor();
    await visit.finePrint(labels.get("address-change")!, ".review-list");
    for (const more of await visit.page.locator(".fields-more:not([open]) summary").all()) await more.click();
    await visit.fits("4-review");
    await visit.headerIsFree("4-review");
    await visit.decide(labels.get("address-change")!);
    await visit.button("startQuestions").click();
    await visit.page.locator(".question").waitFor();
    await visit.button("dontKnow").click();
    await visit.page.locator(".slip").waitFor();
    await visit.button("skipThis").click();
    await visit.page.locator(".slip q", { hasText: visit.t("skipThis") }).waitFor();
    await visit.page.locator(".question").waitFor();
    visit.check((await visit.page.locator(".slip-line").count()) > 0, "the skipped question was not marked");
    await visit.page.locator(".meaning summary").click();
    await visit.fits("5-interview");
    await visit.button("stopHere").click();
    await visit.page.locator(".answer-line .link", { hasText: visit.t("change") }).first().click();
    await visit.page.locator(".costs summary").click();
    await visit.fits("6-finish");
    await visit.accessible("every language, finish");
    const pdf = await visit.downloadPdf(`language-${code}`);
    visit.check(pdf.length > 10_000, "the PDF is nearly empty");
    await visit.close();
  },
});

/** Gives the browser voices of our choice. They write down what they should say, so that a test can read it. */
const withVoices = (...voices: { lang: string; name: string; localService: boolean }[]) => async (page: Page) =>
  void (await page.addInitScript(`(() => {
    const list = ${JSON.stringify(voices.map((v) => ({ ...v, voiceURI: v.name })))};
    let current = null;
    window.spoken = [];
    window.bringVoice = (voice) => { list.push({ ...voice, voiceURI: voice.name }); speechSynthesis.dispatchEvent(new Event("voiceschanged")); };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(window, "speechSynthesis", { value: Object.assign(new EventTarget(), {
      getVoices: () => [...list],
      speak(words) { current = words; window.spoken.push(words.voice.name + ": " + words.text); },
      cancel() { const last = current; current = null; last?.onerror?.(); },
      isSpeaking: () => current !== null,
    }) });
  })();`));

const speechRun: Run = {
  name: "speech: reads aloud, only with voices on the device",
  async go(browser) {
    const label = labels.get("clinic-intake")!;
    const online = { lang: "es-MX", name: "Dalia Online", localService: false };
    const near = { lang: "es_US", name: "Paulina", localService: true };
    const english = { lang: "en-US", name: "Samantha", localService: true };
    // A voice can arrive late, and its button moves the list of languages.
    const late = await Visit.start(browser, this.name, "es", { phone: true, locale: "es-ES", prepare: withVoices(english) });
    await late.page.locator("html[lang=es] .hero .welcome-go").waitFor();
    await late.page.waitForTimeout(600);
    late.check((await late.page.locator(".hero .listen").count()) === 0, "offers to read Spanish with an English voice");
    await late.tapsWhile(".hero .listen", () => late.page.evaluate((voice) => (window as unknown as { bringVoice: (v: typeof voice) => void }).bringVoice(voice), near));
    await late.close();

    for (const [voices, reader] of [
      [[online, near, english], "Paulina"],
      [[online, english], null],
    ] as const) {
      const visit = await Visit.start(browser, this.name, "es", { phone: true, prepare: withVoices(...voices) });
      const { page } = visit;
      const has = `with ${voices.map((v) => v.name).join(", ")}`;
      const spoken = () => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken);
      const isSpeaking = () => page.evaluate(() => (speechSynthesis as unknown as { isSpeaking: () => boolean }).isSpeaking());
      await visit.chooseLanguage();
      await visit.openSample(label);
      await visit.button("readMyForm").click();
      await page.locator(".review").waitFor();
      await visit.finePrint(label, ".review-list");

      const reason = page.locator(".review-list .reason").first();
      visit.check((await reason.locator(".listen").count()) === (reader ? 1 : 0), `${has}: wrong number of buttons beside a reason`);
      if (reader) {
        await reason.locator(".listen").click();
        const words = (await reason.innerText()).split("\n").map((line) => line.trim()).filter(Boolean).join(". ");
        visit.check((await spoken()).at(-1) === `${reader}: ${words}`, `${has}: said "${(await spoken()).at(-1)}"`);
        await reason.getByRole("button", { name: visit.t("stopListening") }).click();
        visit.check(!(await isSpeaking()), `${has}: did not stop`);
        await reason.getByRole("button", { name: visit.t("listen") }).waitFor();
        // What there is to decide can be heard as well, and the line that says so at the top.
        await page.locator(".field:has(.decision) .field-help").first().waitFor();
        await page.waitForTimeout(600); // Right after an explanation has arrived, a tap beside it does not count.
        for (const [place, wanted] of [
          [".review-head .lead", visit.t("reviewDecide")],
          [".decision", visit.t("onlySecond")],
        ] as const) {
          await page.locator(place).first().locator(".listen").click();
          visit.check((await spoken()).at(-1) === `${reader}: ${wanted}`, `${has}: at ${place} it said "${(await spoken()).at(-1)}"`);
        }
        await visit.shot("speech-review");
        await visit.accessible("review, with voices");
      }

      await visit.decide(label);
      await visit.button("startQuestions").click();
      await page.locator(".question").waitFor();
      const ask = page.locator(".interview-talk .listen--label");
      visit.check((await ask.count()) === (reader ? 1 : 0), `${has}: wrong number of buttons at the question`);
      if (reader) {
        const question = await page.locator(".question").innerText();
        await ask.click();
        visit.check((await spoken()).at(-1) === `${reader}: ${question}`, `${has}: said "${(await spoken()).at(-1)}"`);
        await visit.shot("speech-interview");
        await visit.accessible("interview, with voices");
        await visit.answer(label, MARIA, 1);
        visit.check(!(await isSpeaking()), `${has}: went on reading a question that is gone`);
      }
      await visit.close();
    }

    // The most important words of all.
    const scam = await Visit.start(browser, this.name, "es", { phone: true, prepare: withVoices(near) });
    await scam.chooseLanguage();
    await scam.openSample(labels.get("prize-scam")!);
    await scam.button("readMyForm").click();
    await scam.page.locator(".scam-warning .listen").click();
    const heard = await scam.page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.at(-1));
    scam.check(heard === `${near.name}: ${scam.t("scamTitle")}. ${scam.t("scamText")}`, `the warning is read aloud as "${heard}"`);
    await scam.accessible("review, scam form with voices");
    await scam.close();
  },
};

/** Silence would look like "nothing to worry about". So a scan that failed is named everywhere, until it works. */
const scanFailsRun: Run = {
  name: "scan: fails, says so, and can be tried again",
  async go(browser) {
    const label = labels.get("clinic-intake")!;
    const visit = await Visit.start(browser, this.name, "es");
    const { page } = visit;
    const warning = page.locator(".scan-failed", { hasText: visit.t("finePrintFailed") });
    for (let i = 0; i < 2; i++) standIn.force("scan", nonsense);
    await visit.chooseLanguage();
    await visit.openSample(label);
    await visit.button("readMyForm").click();
    await page.locator(".review").waitFor();
    await warning.waitFor();
    visit.check((await warning.boundingBox())!.y < 900, "nothing on the first screen says that the small print could not be checked");
    visit.check((await page.locator(".reason").count()) === 0, "reasons without a scan");
    await visit.shot("scan-failed", true);
    await visit.accessible("review, scan failed");
    await visit.decide(label);
    await visit.button("startQuestions").click();
    await visit.answer(label, MARIA, 1);
    await visit.button("stopHere").click();
    await warning.waitFor();
    await visit.accessible("finish, scan failed");
    await warning.locator("button").click();
    await warning.waitFor({ state: "detached" });
    await page.locator(".copy--pink .reason").first().waitFor();
    await visit.finePrint(label, ".copy--pink");
    await visit.close();

    // What this form asks for is enough for the red warning, and its office is the last one to ask.
    const scam = await Visit.start(browser, this.name, "en");
    for (let i = 0; i < 2; i++) standIn.force("scan", nonsense);
    await scam.chooseLanguage();
    await scam.openSample(labels.get("prize-scam")!);
    await scam.button("readMyForm").click();
    const note = scam.page.locator(".scan-failed");
    await note.waitFor();
    scam.check(await scam.page.locator(".scam-warning").isVisible(), "no warning, because the small print of a scam form could not be read");
    scam.check(!(await note.innerText()).includes(scam.t("readItYourself")), "the note sends people to the office of a scammer");
    await scam.close();
  },
};

/** Each failure has to show its own sentence, and leave a way forward. */
const failRun = (code: ErrorCode, prepare: (visit: Visit) => Promise<void>, country?: string): Run => ({
  name: `error: ${code}`,
  async go(browser) {
    const visit = await Visit.start(browser, this.name, "es", { country });
    await visit.chooseLanguage();
    await prepare(visit);
    const note = visit.page.locator(".error-note");
    await note.waitFor();
    const { title } = errorText("es", code);
    visit.check((await note.innerText()).includes(title), `expected "${title}", got "${(await note.innerText()).slice(0, 120)}"`);
    if (code === "unreadable") await visit.shot("error-unreadable");
    await visit.close();
  },
});
/** A minute of reading and a few of the scarce free requests: what is done need not be done again. */
const halfReadRun: Run = {
  name: "error: one page of two, and only that one is read again",
  async go(browser) {
    // The first reading of page 2 fails. In the page itself, because Safari does not let a test look into an upload.
    const prepare = async (page: Page) =>
      void (await page.addInitScript(`(() => {
        const send = window.fetch;
        window.asked = [];
        window.fetch = (address, how) => {
          if (address !== "/api/extract") return send(address, how);
          window.asked.push(how.body.get("page"));
          const fails = window.asked.filter((n) => n === "2").length === 1 && how.body.get("page") === "2";
          return fails ? Promise.resolve(new Response('{"type":"error","code":"busy"}\\n')) : send(address, how);
        };
      })();`));
    const visit = await Visit.start(browser, this.name, "es", { prepare });
    const { page } = visit;
    await visit.chooseLanguage();
    await visit.upload(...["clinic-intake.jpg", "address-change.jpg"].map((file) => path.join(SAMPLES_DIR, "forms", file)));
    await visit.send();
    await page.locator(".error-note", { hasText: errorText("es", "busy").title }).waitFor();
    await visit.button("tryAgain").click();
    await page.locator("main.review").waitFor();
    const asked = (await page.evaluate("window.asked.join()")) as string;
    visit.check(asked === "1,2,2", `the pages that were read: ${asked}`);
    for (const number of [1, 2]) {
      const marks = await page.locator(".paper-page").nth(number - 1).locator(".paper-marker").count();
      visit.check(marks > 5, `page ${number} has only ${marks} questions`);
    }
    await visit.close();
  },
};
const uploadAndRead = (file: string) => async (visit: Visit) => {
  await visit.upload(path.join(SAMPLES_DIR, file));
  await visit.send();
};
const forced = (component: string, ...replies: FakeReply[]) => async (visit: Visit) => {
  for (const reply of replies) standIn.force(component, reply);
  await uploadAndRead("forms/clinic-intake.jpg")(visit);
};
const nonsense = saying('{"page_kind": "form", "fields": [');
/** Every model has to fail, or a stand-by saves the day. The hint lets them recover before the next run. */
const allFail = (status: number, code: string) => {
  const reply: FakeReply = { error: { status, code, message: "Please retry in 0.1s." } };
  return forced("extract", ...MODELS.first_reader.map(() => reply));
};

const inParallel: Run[] = [
  ...LANGUAGE_CODES.filter((code) => code !== "en").map(languageRun),
  quickRun("food-benefits", "en"),
  quickRun("school-bus", "en", async (visit) => {
    const { width, height } = (await visit.page.locator(".paper-page").boundingBox())!;
    visit.check(height > width, "the sideways page was not turned");
  }),
  quickRun("rent-help", "es"),
  quickRun("medicare-l564-spanish", "es"),
  quickRun("school-arabic", "ar"),
  quickRun("tax-w4", "en"),
  quickRun("prize-scam", "en", async (visit) => {
    const text = await visit.page.locator(".review-list").innerText();
    visit.check(text.includes(visit.t("aiTextFound")), "the text aimed at AI was not reported");
    // "The office" is where the scam comes from.
    for (const key of ["askWhyItIsThere", "onlyYouIntro"] as const) visit.check(!text.includes(visit.t(key)), `a scam form sends people to the office: "${visit.t(key)}"`);
    visit.check(!text.includes(visit.t("signHere")), "a scam form is to be signed");
    // A password is nothing that "only you can do". It has a warning of its own.
    const heading = visit.page.getByRole("heading", { name: visit.t("secretHere") });
    const secrets = await visit.page.locator("section", { has: heading }).locator(".field").count();
    visit.check(secrets === 4, `4 fields ask for secrets, ${secrets} were marked`);
    const large = await visit.page.locator(".next button").innerText();
    visit.check(large === visit.t("startOver"), `on a scam form, the large button says "${large}"`);
  }),
  filesRun,
  speechRun,
  backRun,
  keptRun,
  correctionRun,
  partialDateRun,
  listRun,
  halfReadRun,
  keyboardRun,
  welcomeRun,
  returnRun,
  pictureRun,
  decisionRun,
  offlineRun,
  ...(engine === "firefox" ? [] : [oldBrowserRun]), // Firefox itself crashes when these functions are taken away.
  failRun("not_a_form", uploadAndRead("not-forms/receipt.jpg")),
  failRun("unreadable", uploadAndRead("not-forms/too-blurred.jpg")),
  failRun("unsupported_file", (visit) => visit.upload({ name: "notes.txt", mimeType: "image/png", buffer: Buffer.from("just text") })),
  failRun("heic_photo", (visit) =>
    visit.upload({ name: "IMG_1.HEIC", mimeType: "image/heic", buffer: Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic") }),
  ),
  failRun("broken_file", (visit) =>
    visit.upload({ name: "half.jpg", mimeType: "image/jpeg", buffer: readFileSync(path.join(SAMPLES_DIR, "forms/clinic-intake.jpg")).subarray(0, 400) }),
  ),
  failRun(
    "region",
    async (visit) => {
      const film = visit.page.locator(".error-note a");
      visit.check((await film.getAttribute("href")) === "https://youtu.be/GG5Z8AYDZyY", "the notice does not lead to the film");
      await visit.shot("error-region");
      await visit.accessible("add, in a country without the free AI");
    },
    "DE",
  ),
  failRun("too_many_pages", async (visit) => {
    const page = path.join(SAMPLES_DIR, "forms/clinic-intake.jpg");
    await visit.upload(page, page, page, page);
  }),
];
const oneByOne: Run[] = [
  scanFailsRun,
  failRun("model_timeout", allFail(504, "deadline_exceeded")),
  failRun("malformed_output", forced("extract", nonsense, nonsense)),
  failRun("declined", allFail(400, "safety")),
  failRun("busy", allFail(503, "service_unavailable")),
  failRun("daily_limit", allFail(429, "quota_exceeded")),
];
/** Three complete runs, one after the other. This is the bar for adding anything new. */
const threeInARow: Run[] = [
  fullRun(MARIA, "clinic"),
  fullRun(YOUSSEF, "medicare"),
  fullRun(ROSA, "credit-union"),
];

// ---------------------------------------------------------------------------

/** Leaves two processors free, so the computer stays usable. */
const AT_ONCE = Math.max(2, Math.min(6, availableParallelism() - 2));
const started = Date.now();
const browser = await (engine === "webkit" ? webkit.launch() : engine === "firefox" ? firefox.launch() : chromium.launch({ channel: "chrome" }));
const results: { name: string; ok: boolean; seconds: number }[] = [];
/** What the browser was waiting for stands below the first line. A timeout alone explains nothing. */
const reasonOf = (error: unknown): string =>
  error instanceof Error
    ? error.message
        .replace(/\u001b\[\d+m/g, "")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line && line !== "Call log:")
        .slice(0, 14)
        .join(" | ")
        .slice(0, 1500)
    : String(error);

async function attempt(run: Run) {
  if (only.length && !only.some((word) => run.name.includes(word))) return;
  const from = Date.now();
  const before = failures.length;
  try {
    await run.go(browser);
  } catch (error) {
    failures.push({ run: run.name, what: reasonOf(error) });
  }
  const ok = !failures.slice(before).some((f) => f.run === run.name);
  if (!ok) {
    const file = `failed-${run.name.replace(/\W+/g, "-")}.png`;
    await open.get(run.name)?.screenshot({ path: path.join(out, file) }).catch(() => {});
  }
  results.push({ name: run.name, ok, seconds: (Date.now() - from) / 1000 });
}

try {
  await siteIsUp();
  if (real) for (const run of [...threeInARow, fullRun(MARIA, "phone", true), correctedRun]) await attempt(run);
  else {
    // A script gives the same answers every time, so the order proves nothing and runs can overlap.
    const waiting = [...threeInARow, fullRun(MARIA, "phone", true), ...inParallel];
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        while (waiting.length) await attempt(waiting.shift()!);
      }),
    );
    for (const run of oneByOne) await attempt(run);
  }
} finally {
  await browser.close();
  server.kill();
  await ai?.close();
}

for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.seconds.toFixed(1).padStart(5)} s  ${r.name}`);
for (const f of failures) console.log(`  ✗ ${f.run}: ${f.what}`);
const problems = [...accessibility].flatMap(([screen, found]) => [...found].map((f) => `${screen}: ${f}`));
// Only people who are signed in may read the log on GitHub. These notes stand beside the commit, for everybody.
if (process.env.GITHUB_ACTIONS)
  for (const what of [...failures.map((f) => `${f.run}: ${f.what}`), ...problems]) console.log(`::error::${what.replaceAll("%", "%25")}`);
console.log(problems.length ? `Accessibility problems:\n  ${problems.join("\n  ")}` : "Accessibility: no WCAG A or AA problems found by axe");
console.log(`${results.filter((r) => r.ok).length} of ${results.length} runs passed in ${((Date.now() - started) / 1000).toFixed(0)} s, ${real ? "with the real models" : "with a script playing the AI"}${engine === "chrome" ? "" : `, in ${engine}`}`);
writeFileSync(path.join(out, "server.log"), serverLog.join(""));
if (failures.length || problems.length) process.exitCode = 1;
