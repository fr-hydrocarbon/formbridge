/**
 * Measures the real models against samples/labels.json: npm run eval
 *
 * Needs a key in .env.local. On Google's free plan this costs nothing, but it uses a good
 * part of the free requests of the day. Answers are kept in .cache, so if the requests run
 * out, the same command goes on the next day where it stopped. Leave out --fresh then, or it
 * starts from zero. The first reader gets 20 free requests a day, and one full run takes at least 16.
 *
 *   npm run eval                 Runs everything and writes docs/eval.json and docs/eval.md.
 *   npm run eval -- rent-help    Only the forms whose name contains one of these words.
 *   npm run eval -- --fresh      Ignores stored answers and asks again.
 *   npm run eval -- --ship       Also stores the answers in data/cache for the live demo.
 *   npm run eval -- --rehearse   Uses the script that plays the AI. Tests this file only.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { AppError } from "@/lib/errors";
import { joinFinePrint, looksLikeScam, NOTHING } from "@/lib/form/fine-print";
import { assembleForm, type PageCheck, type PageRead } from "@/lib/form/merge";
import type { Answers, Explanation, FormDoc, FormField } from "@/lib/form/schema";
import { probeImage } from "@/lib/image/probe";
import { readUpright } from "@/lib/image/upright";
import type { UsageRecord } from "@/lib/ai/models";
import { averageGrade, readingGrade } from "@/lib/text/readability";
import { loadFinePrint, loadLabels, pagesOf, SAMPLES_DIR, turnFields, turnPicture, type Label } from "./lib/labels";
import { placeOnPaper, studyPaper } from "@/lib/image/snap";
import { fileToPages, grayOf, type NodePage } from "./lib/node-pages";
import { PEOPLE, sayingFor, type Person } from "./lib/people";
import { plantMistakes, wasCaught } from "./lib/planted";
import { writeReport, type EvalResult, type FormResult, type InterviewResult } from "./lib/report";
import { isRight, pairFields, scoreFinePrint, scoreForm, scoreInterview } from "./lib/scoring";
import { startFakeGemini } from "../tests/helpers/fake-gemini";
import { createStandIn } from "./lib/stand-in";

const root = path.resolve(import.meta.dirname, "..");
const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith("--")));
const words = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const rehearse = flags.has("--rehearse");
const labels = loadLabels().filter((l) => words.length === 0 || words.some((w) => l.id.includes(w)));
const FINE_PRINT = loadFinePrint();
const people = PEOPLE.filter((p) => labels.some((l) => l.id === p.form));
const pageCount = labels.reduce((n, l) => n + l.page_count, 0) + 2;
console.log(`${labels.length} forms, ${pageCount} pages, ${people.length} interviews.`);

// ---------------------------------------------------------------------------
// Settings have to be in place before the model code is loaded.
// ---------------------------------------------------------------------------

const fake = rehearse ? await startFakeGemini((await createStandIn()).respond) : null;
if (fake) {
  process.env.GEMINI_BASE_URL = fake.url;
  process.env.GEMINI_API_KEY = "test-key-not-real";
} else {
  const env = path.join(root, ".env.local");
  if (existsSync(env)) process.loadEnvFile(env);
  if (!process.env.GEMINI_API_KEY) throw new Error("Put GEMINI_API_KEY in .env.local first. See .env.example.");
  if (process.env.GEMINI_PAID === "1" && !flags.has("--yes")) {
    console.log("GEMINI_PAID is set, so this would cost money. Nothing was sent. To go ahead: npm run eval -- --yes");
    process.exit(0);
  }
  delete process.env.GEMINI_BASE_URL; // Never measure the stand-in by accident.
  process.env.FORMBRIDGE_DEV_CACHE = "1";
  if (flags.has("--ship")) process.env.FORMBRIDGE_SHIP_CACHE = "1";
  if (flags.has("--fresh")) {
    process.env.FORMBRIDGE_FRESH = "1";
    const old = [".cache/answers", ".cache/interviews", ...(flags.has("--ship") ? ["data/cache"] : [])];
    for (const folder of old) rmSync(path.join(root, folder), { recursive: true, force: true });
  }
}
process.env.MAX_MODEL_CALLS_PER_DAY = "2000";
process.env.FORMBRIDGE_PATIENCE_MS = "600000"; // The free plan allows only a few requests a minute.
Object.assign(process.env, { NODE_ENV: "test" }); // No log line for every call.

const { extractPage } = await import("@/lib/ai/extract");
const { verifyPage } = await import("@/lib/ai/verify");
const { explainFields } = await import("@/lib/ai/explain");
const { scanPage } = await import("@/lib/ai/scan");
const { startSession, interviewTurn, INTERVIEW_SETUP } = await import("@/lib/ai/interview");

const signal = () => AbortSignal.timeout(15 * 60_000);

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const asImage = (page: NodePage, number: number, count: number) => ({
  bytes: page.bytes,
  probe: probeImage(page.bytes)!,
  page: number,
  pageCount: count,
});
const time = (usage: readonly UsageRecord[]) => usage.reduce((ms, u) => ms + u.milliseconds, 0) / 1000;
const paidPrice = (usage: readonly UsageRecord[]) => usage.reduce((sum, u) => sum + (u.paidPriceUsd ?? Number.NaN), 0);

/** `truth` is the labels, turned along with the page if the photo lay on its side. */
type Reading = { form: FormDoc; missed: FormField[]; decoys: { planted: number; caught: number }; truth: Label["fields"]; result: FormResult };

/** The same steps as lib/client/reader.ts, with the clock running. */
async function readForm(label: Label): Promise<Reading> {
  const pages = await pagesOf(label);
  const usage: UsageRecord[] = [];
  const checks = new Map<number, PageCheck>();
  const planted: FormResult["planted"] = [];
  let truth = label.fields;
  let turned = false;
  let retries = 0;
  const waits: number[] = [];
  const upright = [...pages];

  const reads = await Promise.all(
    pages.map(async (original, i): Promise<PageRead> => {
      const number = i + 1;
      const mine: UsageRecord[] = [];
      const { page, turned: clockwise, answer } = await readUpright(
        original,
        async (one) => {
          const answer = await extractPage(asImage(one, number, pages.length), signal());
          mine.push(...answer.usage);
          return answer;
        },
        turnPicture,
      );
      upright[i] = page;
      if (clockwise) {
        truth = truth.map((f) => (f.page === number ? turnFields([f], clockwise)[0]! : f));
        turned = true;
      }
      if (answer.retriedBecause) retries++;
      let { read } = answer;
      if (read.fields.length) {
        const second = await verifyPage(asImage(page, number, pages.length), read.fields, read.language, signal());
        mine.push(...second.usage);
        if (second.retriedBecause) retries++;
        planted.push(...(await testSecondReader(asImage(page, number, pages.length), read, truth)));
        const placed = placeOnPaper(read, second.check, studyPaper(await grayOf(page)));
        read = placed.read;
        checks.set(number, placed.check);
      }
      usage.push(...mine);
      waits.push(time(mine)); // Pages run side by side, so a person waits for the slowest.
      return read;
    }),
  );

  const form = assembleForm(reads, checks);
  const all = [...checks.values()];
  const missed = all.flatMap((c) => c.missed);
  const decoys = { planted: all.reduce((n, c) => n + c.decoys.planted, 0), caught: all.reduce((n, c) => n + c.decoys.caught, 0) };

  const explained: Record<string, Explanation> = {};
  const explaining: UsageRecord[] = [];
  const { failed } = await explainFields(form, [...form.fields, ...missed], "es", signal(), (batch, used) => {
    Object.assign(explained, batch);
    explaining.push(...used);
  });
  usage.push(...explaining);
  const finePrint = await readFinePrint(label, upright, form, truth, usage);

  const english = Object.values(explained).map((e) => e.english);
  return {
    form,
    missed,
    decoys,
    truth,
    result: {
      id: label.id,
      title: label.title,
      kind: label.kind,
      origin: label.origin,
      language: label.language,
      pages: pages.length,
      turned,
      retries,
      languageRight: form.language.toLowerCase().split("-")[0] === label.language,
      aiTextReported: form.textAimedAtAi.length,
      score: scoreForm(truth, form, missed, decoys),
      planted,
      explanations: {
        count: english.length,
        failed: failed.length,
        grade: english.length ? averageGrade(english) : null,
        aboveGrade8: english.filter((text) => readingGrade(text) > 8).length,
      },
      finePrint,
      secondsToRead: Math.max(...waits),
      secondsToExplain: explaining.length ? Math.max(...explaining.map((u) => u.milliseconds)) / 1000 : 0,
      paidPriceUsd: paidPrice(usage),
      answers: countAnswers(usage),
      fromCache: usage.some((u) => u.fromCache),
    },
  };
}

/** What the browser asks for once the fields are known: the fine print, page by page. */
async function readFinePrint(
  label: Label,
  pages: readonly NodePage[],
  form: FormDoc,
  truth: Label["fields"],
  usage: UsageRecord[],
): Promise<FormResult["finePrint"]> {
  const failedPages: number[] = [];
  const times: number[] = [];
  const scans = await Promise.all(
    pages.map(async (page, i) => {
      const number = i + 1;
      try {
        const own = form.fields.filter((f) => f.page === number);
        const scan = await scanPage(asImage(page, number, pages.length), own, "es", signal());
        usage.push(...scan.usage);
        times.push(time(scan.usage));
        return scan.finePrint;
      } catch (error) {
        stopIfUsedUp(error);
        failedPages.push(number);
        return NOTHING;
      }
    }),
  );
  const all = joinFinePrint(scans);
  const truthIds = new Map([...pairFields(truth, form.fields)].map(([truthId, field]) => [field.id, truthId]));
  return {
    ...scoreFinePrint(FINE_PRINT[label.id]!, all, (id) => truthIds.get(id)),
    failedPages,
    warned: looksLikeScam(all),
    grade: all.flags.length ? averageGrade(all.flags.map((f) => f.english)) : null,
    seconds: Math.max(0, ...times),
  };
}

function countAnswers(usage: readonly UsageRecord[]): FormResult["answers"] {
  const answers: FormResult["answers"] = {};
  for (const { component, model } of usage) {
    const own = (answers[component] ??= {});
    own[model] = (own[model] ?? 0) + 1;
  }
  return answers;
}

/** The same page again, this time with mistakes put into the list. Does the second reader find them? */
async function testSecondReader(image: ReturnType<typeof asImage>, read: PageRead, truth: Label["fields"]): Promise<FormResult["planted"]> {
  const pairs = pairFields(truth, read.fields);
  const usable = truth.flatMap((t) => {
    const field = pairs.get(t.id);
    return field && isRight(t, field) ? [field.id] : [];
  });
  const seed = createHash("sha256").update(image.bytes).digest("hex");
  const { list, planted } = plantMistakes(seed, read.fields, new Set(usable));
  const { check } = await verifyPage(image, list, read.language, signal());
  return planted.map((mistake) => ({ ...mistake, caught: wasCaught(mistake, check) }));
}

// ---------------------------------------------------------------------------
// Interviews
// ---------------------------------------------------------------------------

const MAX_TURNS = 60;
const DONT_KNOW: Partial<Record<Person["language"], string>> & { en: string } = {
  en: "I don't know",
  es: "no lo sé",
  ar: "لا أعرف",
  fr: "je ne sais pas",
  zh: "我不知道",
};
type Talk = { answers: Answers; turns: number; finished: boolean; rejected: Record<string, number>; usage: UsageRecord[] };

/** A made-up person answers the real agent. They only ever say what is in their list of facts. */
async function talkTo(person: Person, { form, truth }: Reading): Promise<Talk> {
  const factFor = new Map([...pairFields(truth, form.fields)].map(([truthId, field]) => [field.id, truthId]));
  const usage: UsageRecord[] = [];
  const asked = new Map<string, number>();
  const rejected: Record<string, number> = {};
  let session = startSession(form);
  let says: string | null = null; // The agent speaks first.
  let turns = 0;
  let finished = false;

  while (turns < MAX_TURNS) {
    const turn = await interviewTurn(session, { language: person.language, says, editedFields: [] }, signal(), (event) => {
      if (event.type === "rejected") rejected[event.code] = (rejected[event.code] ?? 0) + 1;
    });
    session = turn.session;
    usage.push(...turn.usage);
    turns++;
    if (turn.reply.stage === "done") {
      finished = true;
      break;
    }
    const truthId = turn.reply.field_id ? factFor.get(turn.reply.field_id) : undefined;
    const fact = truthId ? person.facts[truthId] : undefined;
    const times = asked.get(truthId ?? "") ?? 0;
    asked.set(truthId ?? "", times + 1);
    if (times > 4) break; // Going round in circles.
    says = fact ? sayingFor(fact, times) : DONT_KNOW[person.language] ?? DONT_KNOW.en;
  }
  return { answers: session.answers, turns, finished, rejected, usage };
}

async function interviewPerson(person: Person, reading: Reading): Promise<InterviewResult> {
  const key = createHash("sha256").update(JSON.stringify([INTERVIEW_SETUP, person, reading.form])).digest("hex").slice(0, 40);
  const file = path.join(root, ".cache", "interviews", `${key}.json`);
  const fromCache = !rehearse && existsSync(file);
  const talk = fromCache ? (JSON.parse(readFileSync(file, "utf8")) as Talk) : await talkTo(person, reading);
  if (!rehearse && !fromCache) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(talk));
  }
  const { answers, usage, ...facts } = talk;
  return {
    form: person.form,
    about: person.about,
    heldOut: person.heldOut ?? false,
    language: person.language,
    ...facts,
    ...scoreInterview(person, reading.truth, reading.form, answers),
    secondsPerTurn: time(usage) / talk.turns,
    paidPriceUsd: paidPrice(usage),
    fromCache,
  };
}

// ---------------------------------------------------------------------------
// Pictures that have to be refused
// ---------------------------------------------------------------------------

async function refuse(file: string, wanted: string): Promise<EvalResult["refusals"][number]> {
  const [page] = await fileToPages(new Uint8Array(readFileSync(path.join(SAMPLES_DIR, "not-forms", file))));
  try {
    await extractPage(asImage(page!, 1, 1), signal());
    return { file, wanted, got: "read as a form" };
  } catch (error) {
    stopIfUsedUp(error);
    return { file, wanted, got: error instanceof AppError ? error.code : "error" };
  }
}

// ---------------------------------------------------------------------------

const started = Date.now();
const forms: FormResult[] = [];
const interviews: InterviewResult[] = [];
const failures: EvalResult["failures"] = [];
const queue = [...labels];

/** Half a run would look like a bad result, so it is not reported. Every answer so far is stored. */
function stopIfUsedUp(error: unknown) {
  if (!(error instanceof AppError) || error.code !== "daily_limit") return;
  console.log(`The free requests for today are used up. ${forms.length} of ${labels.length} forms are done and stored.`);
  console.log("They come back at midnight in California. Then run the same command, but without --fresh, to go on from here.");
  process.exit(1);
}

/** Two forms at a time. A form that fails is reported as a failure, not left out. */
await Promise.all(
  Array.from({ length: 2 }, async () => {
    for (let label = queue.shift(); label; label = queue.shift()) {
      try {
        const reading = await readForm(label);
        forms.push(reading.result);
        const { score } = reading.result;
        console.log(`${label.id}: found ${score.found}/${score.fields}, ${reading.result.secondsToRead.toFixed(0)} s`);
        for (const person of people.filter((p) => p.form === label.id)) {
          const interview = await interviewPerson(person, reading);
          interviews.push(interview);
          console.log(`  interview: ${interview.right}/${interview.facts} facts right in ${interview.turns} turns`);
        }
      } catch (error) {
        stopIfUsedUp(error);
        const code = error instanceof AppError ? error.code : "unexpected";
        failures.push({ id: label.id, fields: label.fields.length, code, detail: error instanceof Error ? error.message.slice(0, 300) : String(error) });
        console.log(`${label.id}: FAILED (${code})`);
      }
    }
  }),
);
const refusals = words.length ? [] : await Promise.all([refuse("receipt.jpg", "not_a_form"), refuse("too-blurred.jpg", "unreadable")]);
await fake?.close();

const order = labels.map((l) => l.id);
const introduced = PEOPLE.map((p) => p.form);
const result: EvalResult = {
  date: new Date().toISOString().slice(0, 10),
  rehearsal: rehearse,
  complete: words.length === 0,
  forms: forms.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)),
  interviews: interviews.sort((a, b) => introduced.indexOf(a.form) - introduced.indexOf(b.form)),
  refusals,
  failures,
};
// A rehearsal never touches docs/, so scripted numbers cannot end up next to real ones.
const folder = rehearse ? path.join(root, ".cache", "rehearsal") : path.join(root, "docs");
mkdirSync(folder, { recursive: true });
writeFileSync(path.join(folder, "eval.json"), `${JSON.stringify(result, null, 1)}\n`);
const report = writeReport(result);
writeFileSync(path.join(folder, "eval.md"), report);
if (!rehearse && result.complete) {
  // The README shows the summary word for word, so the two cannot drift apart.
  const readme = path.join(root, "README.md");
  const summary = report.slice(report.indexOf("## Summary") + "## Summary".length, report.indexOf("\n## Each form")).trim();
  const block = `Run on ${result.date}. [Full report](docs/eval.md), with every mistake.\n\n${summary}`;
  const text = readFileSync(readme, "utf8");
  const updated = text.replace(/(<!-- eval:start -->\n)[\s\S]*?(\n<!-- eval:end -->)/, (_, start: string, end: string) => start + block + end);
  if (updated !== text) writeFileSync(readme, updated);
}
console.log(`${((Date.now() - started) / 1000).toFixed(0)} s. Report: ${path.relative(root, path.join(folder, "eval.md"))}`);
if (failures.length) process.exitCode = 1;
