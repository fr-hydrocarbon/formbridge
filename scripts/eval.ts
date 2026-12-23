/**
 * Measures the real models against samples/labels.json: npm run eval
 *
 * THIS COSTS MONEY. It needs a key in .env.local and asks for --yes before it spends
 * anything. Answers are kept in .cache, so a second run is free unless a prompt changed.
 *
 *   npm run eval                     Says what would run and what it might cost. Spends nothing.
 *   npm run eval -- --yes            Runs everything and writes docs/eval.json and docs/eval.md.
 *   npm run eval -- --yes rent-help  Only the forms whose name contains one of these words.
 *   npm run eval -- --yes --fresh    Ignores stored answers and pays for new ones.
 *   npm run eval -- --yes --ship     Also stores the answers in data/cache for the live demo.
 *   npm run eval -- --rehearse       Uses the script that plays Claude. Tests this file only.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { AppError } from "@/lib/errors";
import { assembleForm, type PageCheck, type PageRead } from "@/lib/form/merge";
import type { Explanation, FormDoc, FormField } from "@/lib/form/schema";
import { probeImage } from "@/lib/image/probe";
import type { UsageRecord } from "@/lib/claude/models";
import { averageGrade, readingGrade } from "@/lib/text/readability";
import { loadLabels, pagesOf, SAMPLES_DIR, turnFields, turnPicture, type Label } from "./lib/labels";
import { fileToPages, type NodePage } from "./lib/node-pages";
import { PEOPLE, sayingFor, type Person } from "./lib/people";
import { writeReport, type EvalResult, type FormResult, type InterviewResult } from "./lib/report";
import { pairFields, scoreForm, scoreInterview } from "./lib/scoring";
import { startFakeClaude } from "../tests/helpers/fake-claude";
import { createStandIn } from "./lib/stand-in";

const root = path.resolve(import.meta.dirname, "..");
const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith("--")));
const words = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const rehearse = flags.has("--rehearse");
/** A rough guess from token counts, only for the question "is this worth running?". */
const DOLLARS_PER_PAGE = 0.3;
const DOLLARS_PER_INTERVIEW = 0.3;

const labels = loadLabels().filter((l) => words.length === 0 || words.some((w) => l.id.includes(w)));
const people = PEOPLE.filter((p) => labels.some((l) => l.id === p.form));
const pageCount = labels.reduce((n, l) => n + l.page_count, 0) + 2;
const guess = pageCount * DOLLARS_PER_PAGE + people.length * DOLLARS_PER_INTERVIEW;

console.log(`${labels.length} forms, ${pageCount} pages, ${people.length} interviews.`);
if (!rehearse && !flags.has("--yes")) {
  console.log(`This would call Claude and cost roughly US$ ${Math.floor(guess)} to ${Math.ceil(guess * 1.6)}, a guess from token counts. Nothing was sent.`);
  console.log("Run it with: npm run eval -- --yes");
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Settings have to be in place before the Claude code is loaded.
// ---------------------------------------------------------------------------

const fake = rehearse ? await startFakeClaude((await createStandIn()).respond) : null;
if (fake) {
  process.env.ANTHROPIC_BASE_URL = fake.url;
  process.env.ANTHROPIC_API_KEY = "test-key-not-real";
} else {
  const env = path.join(root, ".env.local");
  if (existsSync(env)) process.loadEnvFile(env);
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("Put ANTHROPIC_API_KEY in .env.local first. See .env.example.");
  delete process.env.ANTHROPIC_BASE_URL; // Never measure the stand-in by accident.
  process.env.FORMBRIDGE_DEV_CACHE = "1";
  if (flags.has("--ship")) process.env.FORMBRIDGE_SHIP_CACHE = "1";
  if (flags.has("--fresh")) rmSync(path.join(root, ".cache", "answers"), { recursive: true, force: true });
}
process.env.MAX_MODEL_CALLS_PER_DAY = "2000";
Object.assign(process.env, { NODE_ENV: "test" }); // No log line for every call.

const { extractPage } = await import("@/lib/claude/extract");
const { verifyPage } = await import("@/lib/claude/verify");
const { explainFields } = await import("@/lib/claude/explain");
const { startSession, interviewTurn } = await import("@/lib/claude/interview");

const FIVE_MINUTES = 300_000;
const signal = () => AbortSignal.timeout(FIVE_MINUTES);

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
const cost = (usage: readonly UsageRecord[]) => usage.reduce((sum, u) => sum + (u.costUsd ?? Number.NaN), 0);

type Reading = { form: FormDoc; missed: FormField[]; decoys: { planted: number; caught: number }; label: Label; result: FormResult };

/** The same steps as lib/client/reader.ts, with the clock running. */
async function readForm(label: Label): Promise<Reading> {
  const pages = await pagesOf(label);
  const usage: UsageRecord[] = [];
  const checks = new Map<number, PageCheck>();
  let truth = label.fields;
  let turned = false;
  let retries = 0;
  const waits: number[] = [];

  const reads = await Promise.all(
    pages.map(async (original, i): Promise<PageRead> => {
      const number = i + 1;
      const mine: UsageRecord[] = [];
      let page = original;
      let answer = await extractPage(asImage(page, number, pages.length), signal());
      mine.push(...answer.usage);
      if (answer.kind === "turn") {
        page = await turnPicture(page, answer.degrees);
        const { degrees } = answer;
        truth = truth.map((f) => (f.page === number ? turnFields([f], degrees)[0]! : f));
        turned = true;
        answer = await extractPage(asImage(page, number, pages.length), signal());
        mine.push(...answer.usage);
      }
      if (answer.kind === "turn") throw new AppError("sideways");
      if (answer.retriedBecause) retries++;
      if (answer.read.fields.length) {
        const second = await verifyPage(asImage(page, number, pages.length), answer.read.fields, answer.read.language, signal());
        mine.push(...second.usage);
        if (second.retriedBecause) retries++;
        checks.set(number, second.check);
      }
      usage.push(...mine);
      waits.push(time(mine)); // Pages run side by side, so a person waits for the slowest.
      return answer.read;
    }),
  );

  const form = assembleForm(reads, checks);
  const all = [...checks.values()];
  const missed = all.flatMap((c) => c.missed);
  const decoys = { planted: all.reduce((n, c) => n + c.decoys.planted, 0), caught: all.reduce((n, c) => n + c.decoys.caught, 0) };

  const explained: Record<string, Explanation> = {};
  const explaining: UsageRecord[] = [];
  const { failed } = await explainFields([...form.fields, ...missed], "es", signal(), (batch, used) => {
    Object.assign(explained, batch);
    explaining.push(...used);
  });
  usage.push(...explaining);

  const english = Object.values(explained).map((e) => e.english);
  return {
    form,
    missed,
    decoys,
    label,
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
      explanations: {
        count: english.length,
        failed: failed.length,
        grade: english.length ? averageGrade(english) : null,
        aboveGrade8: english.filter((text) => readingGrade(text) > 8).length,
      },
      secondsToRead: Math.max(...waits),
      secondsToExplain: explaining.length ? Math.max(...explaining.map((u) => u.milliseconds)) / 1000 : 0,
      costUsd: cost(usage),
      models: [...new Set(usage.map((u) => u.model))].sort(),
      calls: usage.length,
      fromCache: usage.some((u) => u.fromCache),
    },
  };
}

// ---------------------------------------------------------------------------
// Interviews
// ---------------------------------------------------------------------------

const MAX_TURNS = 60;
const DONT_KNOW: Partial<Record<Person["language"], string>> & { en: string } = { en: "I don't know", es: "no lo sÃ©", ar: "Ù„Ø§ Ø£Ø¹Ø±Ù" };

/** A made-up person answers the real agent. They only ever say what is in their list of facts. */
async function interviewPerson(person: Person, reading: Reading): Promise<InterviewResult> {
  const { form, label } = reading;
  const factFor = new Map([...pairFields(label.fields, form.fields)].map(([truthId, field]) => [field.id, truthId]));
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
  return {
    form: person.form,
    about: person.about,
    language: person.language,
    turns,
    finished,
    rejected,
    ...scoreInterview(person, label.fields, form, session.answers),
    secondsPerTurn: time(usage) / turns,
    costUsd: cost(usage),
    fromCache: false,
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
    return { file, wanted, got: error instanceof AppError ? error.code : "error" };
  }
}

// ---------------------------------------------------------------------------

const started = Date.now();
const forms: FormResult[] = [];
const interviews: InterviewResult[] = [];
const failures: EvalResult["failures"] = [];
const queue = [...labels];

/** A new account may only speed up gradually. Answers so far are stored, so nothing is paid for twice. */
async function patiently<T>(name: string, task: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "busy" || attempt === 4) throw error;
      console.log(`${name}: the service is busy, waiting a minute`);
      await new Promise((r) => setTimeout(r, 60_000));
    }
  }
}

/** Two forms at a time. A form that fails is reported as a failure, not left out. */
await Promise.all(
  Array.from({ length: 2 }, async () => {
    for (let label = queue.shift(); label; label = queue.shift()) {
      try {
        const reading = await patiently(label.id, () => readForm(label));
        forms.push(reading.result);
        const { score } = reading.result;
        console.log(`${label.id}: found ${score.found}/${score.fields}, ${reading.result.secondsToRead.toFixed(0)} s, US$ ${reading.result.costUsd.toFixed(3)}`);
        for (const person of people.filter((p) => p.form === label.id)) {
          const interview = await patiently(`${label.id} interview`, () => interviewPerson(person, reading));
          interviews.push(interview);
          console.log(`  interview: ${interview.right}/${interview.facts} facts right in ${interview.turns} turns`);
        }
      } catch (error) {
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
const result: EvalResult = {
  date: new Date().toISOString().slice(0, 10),
  rehearsal: rehearse,
  complete: words.length === 0,
  forms: forms.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)),
  interviews,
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
