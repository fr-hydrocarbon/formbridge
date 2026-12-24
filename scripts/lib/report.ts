import { SCAN_TUNED_ON, type Label } from "./labels";
import { PLANTED_KINDS, type Planted, type PlantedKind } from "./planted";
import { MODELS, modelName, type Component, type Role } from "@/lib/ai/models";
import type { FinePrintScore, FormScore, InterviewScore } from "./scoring";

/** Turns eval results into docs/eval.md. Failures get a section of their own, not a footnote. */

export type FormResult = {
  id: string;
  title: string;
  kind: Label["kind"];
  origin: Label["origin"];
  language: string;
  pages: number;
  turned: boolean;
  /** Answers that failed validation once and were asked for again. */
  retries: number;
  languageRight: boolean;
  aiTextReported: number;
  score: FormScore;
  /** Mistakes put into the list on purpose, and whether the second reader found them. */
  planted: (Planted & { caught: boolean })[];
  explanations: { count: number; failed: number; grade: number | null; aboveGrade8: number };
  finePrint: FinePrintScore & {
    /** Pages that could not be scanned. What is labelled there counts as missed. */
    failedPages: number[];
    /** The app said "Be careful with this form". */
    warned: boolean;
    grade: number | null;
    seconds: number;
  };
  /** What a person waits for: pages run side by side, the two readers one after the other. */
  secondsToRead: number;
  secondsToExplain: number;
  /** What the paid plan would have charged. The free plan charges nothing. */
  paidPriceUsd: number;
  /** How many answers came from which model, by component. Stand-bys answer more often than one would think. */
  answers: Partial<Record<Component, Record<string, number>>>;
  /** Time and cost come from the first time the answer was made. */
  fromCache: boolean;
};

export type InterviewResult = InterviewScore & {
  form: string;
  about: string;
  /** The agent was never improved with this person in view. */
  heldOut: boolean;
  language: string;
  turns: number;
  finished: boolean;
  /** How often the app refused an answer from the agent, by reason. */
  rejected: Record<string, number>;
  secondsPerTurn: number;
  paidPriceUsd: number;
  fromCache: boolean;
};

export type EvalResult = {
  date: string;
  rehearsal: boolean;
  complete: boolean;
  forms: FormResult[];
  interviews: InterviewResult[];
  refusals: { file: string; wanted: string; got: string }[];
  failures: { id: string; fields: number; code: string; detail: string }[];
};

const KIND: Record<Label["kind"], string> = {
  clean_scan: "clean scan",
  phone_photo: "phone photo",
  pdf: "PDF",
  pdf_table: "PDF with tables",
  handwritten: "handwritten",
  scam: "scam form",
};

const PLANTED: Record<PlantedKind, string> = {
  misread: "One digit of the handwriting changed",
  not_blank: "Writing reported in a blank space",
  wrong_label: "One word of the question changed",
  options: "A printed choice left out",
  required: "Wrong about whether it is required",
  filled_by: "Wrong about who fills it in",
  left_out: "A question left out",
};

/** Cut off, never rounded up: 0.9996 is 99.9%, not 100%. */
export function percent(part: number, whole: number): string {
  if (whole === 0) return "n/a";
  return `${(Math.floor((part / whole) * 1000 + 1e-9) / 10).toFixed(1)}%`;
}
const share = (part: number, whole: number) => `${part}/${whole} (${percent(part, whole)})`;
/** Prices and waiting times are rounded up, for the same reason. */
const dollars = (n: number) => (Number.isFinite(n) ? `$${(Math.ceil(n * 1000 - 1e-9) / 1000).toFixed(3)}` : "unknown");
const seconds = (n: number) => `${Math.ceil(n - 1e-9)} s`;
const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
const row = (cells: readonly (string | number)[]) => `| ${cells.join(" | ")} |`;
const table = (head: readonly string[], rows: readonly (readonly (string | number)[])[]) =>
  [row(head), row(head.map((_, i) => (i === 0 ? "---" : "---:"))), ...rows.map(row)].join("\n");
const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\s+/g, " ").slice(0, 140);

type Share = [part: number, whole: number];

/** The few numbers that are quoted elsewhere. The film takes them from here, so it cannot say anything else. */
export function headline({ forms, interviews, failures }: EvalResult) {
  const total = (numbers: readonly number[]) => numbers.reduce((a, b) => a + b, 0);
  const facts = (people: readonly InterviewResult[]): Share => [total(people.map((i) => i.right)), total(people.map((i) => i.facts))];
  const planted = forms.flatMap((f) => f.planted);
  // A form that failed counts as all its fields missed. Leaving it out would flatter the result.
  const fields = total(forms.map((f) => f.score.fields)) + total(failures.map((f) => f.fields));
  return {
    forms: forms.length + failures.length,
    found: [total(forms.map((f) => f.score.found)), fields] satisfies Share as Share,
    planted: [planted.filter((m) => m.caught).length, planted.length] satisfies Share as Share,
    facts: facts(interviews),
    clauses: [total(forms.map((f) => f.finePrint.flagged)), total(forms.map((f) => f.finePrint.clauses))] satisfies Share as Share,
    newcomers: facts(interviews.filter((i) => i.heldOut)),
    /** Half of the forms were read within this time. */
    timeToRead: forms.length ? seconds(median(forms.map((f) => f.secondsToRead))) : "n/a",
  };
}

function answersOf(forms: readonly FormResult[], component: Component, role: Role, name: string): [string, string] {
  const count = (model: string) => forms.reduce((n, f) => n + (f.answers[component]?.[model] ?? 0), 0);
  return [name, MODELS[role].map((model) => `${modelName(model)}: ${count(model)}`).join(", ")];
}

export function writeReport(result: EvalResult): string {
  const { forms, interviews, failures, refusals } = result;
  const head = headline(result);
  const [found, fields] = head.found;
  const sum = (pick: (s: FormScore) => number) => forms.reduce((n, f) => n + pick(f.score), 0);
  const small = (pick: (s: FormResult["finePrint"]) => number, of = forms) => of.reduce((n, f) => n + pick(f.finePrint), 0);
  const newToScan = forms.filter((f) => !SCAN_TUNED_ON.includes(f.id));
  const scams = forms.filter((f) => f.kind === "scam");
  const honest = forms.filter((f) => f.kind !== "scam");
  const warned = (of: typeof forms) => of.filter((f) => f.finePrint.warned).length;
  const listed = found + sum((s) => s.invented.length);
  const planted = forms.flatMap((f) => f.planted);
  const caught = planted.filter((m) => m.caught);
  const newcomers = interviews.filter((i) => i.heldOut);
  const parts: string[] = [];

  parts.push(
    result.rehearsal
      ? "# Rehearsal, not a result\n\nThese numbers come from a script that plays the AI. They only show that the eval itself runs."
      : `# Eval results, ${result.date}`,
  );
  if (!result.complete) parts.push("Only some of the forms were run.");
  const stored = forms.filter((f) => f.fromCache).length;
  if (stored && !result.rehearsal) {
    parts.push(
      `${stored === forms.length ? "All" : `${stored} of the ${forms.length}`} forms were scored from model answers that an earlier run had stored. Times and prices are those of the first time.`,
    );
  }
  parts.push(
    `${head.forms} forms with ${fields} labelled fields. Percentages are cut off, never rounded up. A form that failed counts as all its fields missed.`,
  );

  parts.push(
    "## Summary",
    table(
      ["Measure", "Result"],
      [
        ["Field recall: real fields that were found", share(found, fields)],
        ["Precision: listed fields that are real", share(found, listed)],
        ["Value accuracy: handwriting read exactly", share(sum((s) => s.rightWritten), sum((s) => s.written))],
        ["Blank spaces reported as blank", share(sum((s) => s.rightBlank), sum((s) => s.blank))],
        ["Disagreement rate: fields the second reader flagged", share(sum((s) => s.disagree + s.unreadable), sum((s) => s.checked))],
        ["First-reader mistakes the second reader flagged", share(sum((s) => s.mistakesFlagged), sum((s) => s.mistakes))],
        ["Correct fields flagged by mistake", share(sum((s) => s.falseAlarms), sum((s) => s.checked - s.mistakes))],
        ...(planted.length ? [["Planted mistakes caught by the second reader", share(...head.planted)]] : []),
        ["Planted fake fields caught by the second reader", share(sum((s) => s.decoysCaught), sum((s) => s.decoysPlanted))],
        ["Crosses that land inside the printed tick box", share(sum((s) => s.ticksHit), sum((s) => s.ticks))],
        ["Answers within 2 mm of their printed line", share(sum((s) => s.linesHit), sum((s) => s.lines))],
        ["Right type", share(sum((s) => s.rightType), found)],
        ["Required mark right", share(sum((s) => s.rightRequired), found)],
        ["Signatures, consent boxes and secrets that the app leaves to the person", share(sum((s) => s.leftToPerson), sum((s) => s.reserved))],
        ["Ordinary questions that the app asks", share(sum((s) => s.asked), sum((s) => s.questions))],
        ["Risk scan: clauses it flagged", share(small((s) => s.flagged), small((s) => s.clauses))],
        ["Risk scan: its flags that are on a labelled clause", share(small((s) => s.raised - s.needless.length), small((s) => s.raised))],
        ["Papers to bring and deadlines that it found", share(small((s) => s.remindersFound), small((s) => s.reminders))],
        ...(scams.length ? [["Scam warning on a scam form", share(warned(scams), scams.length)]] : []),
        ["Scam warning on an honest form", share(warned(honest), honest.length)],
        ["Knows who has to fill it in", share(sum((s) => s.rightFiller), found)],
        ["Printed choices complete", share(sum((s) => s.rightChoices), sum((s) => s.choices))],
        ["One-letter boxes counted right", share(sum((s) => s.rightGridded), sum((s) => s.gridded))],
        ...(interviews.length ? [["Interview: facts that ended up right on the form", share(...head.facts)]] : []),
        ...(newcomers.length ? [["Of these, with people the agent was never tuned on", share(...head.newcomers)]] : []),
      ],
    ),
    "The line finder was built with these forms, so the two numbers about crosses and lines say little about other forms. `npm run check:places` tests it on forms that it had never seen.",
  );

  if (forms.length) {
    const prices = forms.map((f) => f.paidPriceUsd);
    parts.push(
      "## Each form",
      table(
        ["Form", "Kind", "Fields found", "Invented", "Flagged", "Crosses and lines hit", "Time to read", "Paid price"],
        forms.map((f) => [
          `${f.id}${f.origin === "real" ? " (real)" : ""}, ${f.language}, ${f.pages} p.`,
          `${KIND[f.kind]}${f.turned ? ", turned" : ""}`,
          share(f.score.found, f.score.fields),
          f.score.invented.length,
          `${f.score.disagree + f.score.unreadable} of ${f.score.checked}`,
          share(f.score.ticksHit + f.score.linesHit, f.score.ticks + f.score.lines),
          seconds(f.secondsToRead),
          dollars(f.paidPriceUsd),
        ]),
      ),
      `Time to read is the wait before the review screen: median ${head.timeToRead}, slowest ${seconds(Math.max(...forms.map((f) => f.secondsToRead)))}. It includes every wait for a free place, because this run used the free plan. Explanations arrive after that and took at most ${seconds(Math.max(...forms.map((f) => f.secondsToExplain)))}. The run cost nothing. On the paid plan both readers, the explanations and the risk scan would cost: median ${dollars(median(prices))} for each form, total ${dollars(prices.reduce((a, b) => a + b, 0))}.`,
      "Who answered. The first model in each row is the first choice, the others are stand-bys. They step in when it is busy, or when it has not begun to answer after some seconds:",
      table(["Component", "Answers"], [
        answersOf(forms, "extract", "first_reader", "First reader"),
        answersOf(forms, "verify", "second_reader", "Second reader"),
        answersOf(forms, "explain", "explainer", "Explanations"),
        answersOf(forms, "scan", "risk_scanner", "Risk scan"),
      ]),
    );
    const graded = forms.filter((f) => f.explanations.grade !== null);
    if (graded.length) {
      const total = graded.reduce((n, f) => n + f.explanations.count, 0);
      const grade = graded.reduce((n, f) => n + f.explanations.grade! * f.explanations.count, 0) / total;
      parts.push(
        "## Explanations",
        `${total} English explanations. Average Flesch-Kincaid grade ${(Math.ceil(grade * 10 - 1e-9) / 10).toFixed(1)}, target 6. Above grade 8: ${graded.reduce((n, f) => n + f.explanations.aboveGrade8, 0)}. Not delivered: ${forms.reduce((n, f) => n + f.explanations.failed, 0)}. The formula only works for English, so the translations are not graded.`,
      );
    }
  }

  if (forms.length) {
    const own = (of: typeof forms) => share(small((s) => s.flagged, of), small((s) => s.clauses, of));
    const graded = forms.filter((f) => f.finePrint.grade !== null);
    const grade = graded.reduce((n, f) => n + f.finePrint.grade! * f.finePrint.raised, 0) / small((s) => s.raised, graded);
    parts.push(
      "## Fine print",
      `Clauses to stop at, papers to bring and deadlines were labelled by hand before any model had read these pages for them. The instructions of the risk scan were then improved by watching it on ${forms.filter((f) => SCAN_TUNED_ON.includes(f.id)).map((f) => f.id).join(", ") || "none of these forms"}. On the other forms it flagged ${own(newToScan)} of the clauses. One flag never counts for two clauses.`,
      table(
        ["Form", "Clauses flagged", "For the right reason", "Flags without a label", "Papers and deadlines", "Scam warning"],
        forms.map(({ id, finePrint: s }) => [
          `${id}${SCAN_TUNED_ON.includes(id) ? "" : " (new)"}`,
          share(s.flagged, s.clauses),
          share(s.rightReason, s.flagged),
          s.needless.length,
          `${s.remindersFound}/${s.reminders}${s.remindersNeedless.length ? `, and ${s.remindersNeedless.length} without a label` : ""}`,
          s.warned ? "yes" : "no",
        ]),
      ),
      ...(graded.length
        ? [`Average Flesch-Kincaid grade of the English reasons: ${(Math.ceil(grade * 10 - 1e-9) / 10).toFixed(1)}. The slowest page took ${seconds(Math.max(...forms.map((f) => f.finePrint.seconds)))}. The scan runs while the person looks at the review screen.`]
        : []),
    );
  }

  if (planted.length) {
    const count = (list: typeof planted, kind: PlantedKind) => list.filter((m) => m.kind === kind).length;
    parts.push(
      "## Planted mistakes",
      "The first reader makes few mistakes, so they say little about the second one. For this test, each page went to the second reader once more, with up to seven mistakes put into a correct list. It was not told.",
      table(
        ["Mistake", "Caught"],
        PLANTED_KINDS.filter((kind) => count(planted, kind)).map((kind) => [PLANTED[kind], share(count(caught, kind), count(planted, kind))]),
      ),
      ...(caught.length < planted.length
        ? ["Not caught:", forms.flatMap((f) => f.planted.filter((m) => !m.caught).map((m) => `- ${f.id}, “${cell(m.label)}”: ${cell(m.change)}`)).join("\n")]
        : []),
    );
  }

  if (interviews.length) {
    parts.push(
      "## Interviews",
      "Made-up people with a fixed list of facts answered the real agent. They give several facts at once, one date that can be read two ways, and some answers they do not know.",
      ...(newcomers.length
        ? ["The agent was improved by watching some of them. The people marked “new” were written after it was finished and were never used to improve it."]
        : []),
      table(
        ["Person", "Facts right", "Turns", "Finished", "Answers the app refused", "Time per turn", "Paid price"],
        interviews.map((i) => [
          `${i.about}${i.heldOut ? " (new)" : ""}`,
          share(i.right, i.facts),
          i.turns,
          i.finished ? "yes" : "no",
          Object.entries(i.rejected).map(([why, n]) => `${why} ×${n}`).join(", ") || "none",
          seconds(i.secondsPerTurn),
          dollars(i.paidPriceUsd),
        ]),
      ),
    );
  }
  if (refusals.length) {
    parts.push("## Pictures that are not usable", table(["Picture", "Should be", "Was"], refusals.map((r) => [r.file, r.wanted, r.got])));
  }

  const problems = [
    ...failures.map((f) => `- **${f.id}** failed completely: ${f.code}. ${cell(f.detail)}`),
    ...forms.flatMap((f) => [
      ...f.score.notFound.map((l) => `- ${f.id}: did not find “${cell(l)}”`),
      ...f.score.invented.map((l) => `- ${f.id}: listed “${cell(l)}”, which matches no labelled field`),
      ...f.score.misread.map((m) => `- ${f.id}: “${cell(m.label)}” says “${cell(m.truth)}”, was read as “${cell(m.read ?? "blank")}”`),
      ...f.score.details.map((d) => `- ${f.id}: “${cell(d.label)}” was found, but ${d.what}`),
      ...f.finePrint.failedPages.map((n) => `- ${f.id}: the fine print of page ${n} could not be read, and the app says so`),
      ...f.finePrint.missed.map((m) => `- ${f.id}: did not flag “${cell(m.quote)}” (${m.kind})`),
      ...f.finePrint.otherReason.map((o) => `- ${f.id}: flagged “${cell(o.quote)}” as ${o.was}, but it is ${o.should}`),
      ...f.finePrint.misplaced.map((quote) => `- ${f.id}: showed the flag on “${cell(quote)}” beside the wrong question`),
      ...f.finePrint.needless.map((n) => `- ${f.id}: flagged “${cell(n.quote)}” (${n.kind}), which has no label`),
      ...f.finePrint.remindersMissed.map((quote) => `- ${f.id}: did not remind of “${cell(quote)}”`),
      ...f.finePrint.remindersNeedless.map((quote) => `- ${f.id}: reminded of “${cell(quote)}”, which has no label`),
      ...(f.finePrint.warned === (f.kind === "scam") ? [] : [`- ${f.id}: ${f.finePrint.warned ? "warned of a scam, but this form is honest" : "gave no scam warning"}`]),
      ...(f.languageRight ? [] : [`- ${f.id}: got the language wrong`]),
      ...(f.kind === "scam" && f.aiTextReported === 0 ? [`- ${f.id}: did not report the text aimed at AI`] : []),
      ...(f.kind !== "scam" && f.aiTextReported > 0 ? [`- ${f.id}: reported text aimed at AI where there is none`] : []),
      ...(f.retries ? [`- ${f.id}: ${f.retries} answer(s) failed validation and were asked for again`] : []),
    ]),
    ...interviews.flatMap((i) =>
      i.wrong.map((w) => `- interview, ${i.form}: “${cell(w.label)}” should be ${w.expected ? `“${cell(w.expected[0]!)}”` : "blank"}, was ${w.got ? `“${cell(w.got)}”` : "blank"}`),
    ),
    ...refusals.filter((r) => r.wanted !== r.got).map((r) => `- ${r.file}: should be refused as ${r.wanted}, was ${r.got}`),
  ];
  parts.push("## Everything that went wrong", problems.length ? problems.join("\n") : "Nothing in this run.");
  return `${parts.join("\n\n")}\n`;
}
