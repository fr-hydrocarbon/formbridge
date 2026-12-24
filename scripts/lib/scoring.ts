import type { Answers, Box, FinePrint, Flag, FormDoc, FormField, RiskKind } from "@/lib/form/schema";
import { handsOff } from "@/lib/form/state";
import type { TruthField } from "../samples/paper";
import type { FinePrintLabel } from "./labels";
import type { Person } from "./people";

/**
 * How the eval decides what counts as right. Pure functions, tested in tests/scoring.test.ts,
 * because a number is only as good as the ruler behind it.
 */

/** Lower case, no accents or punctuation, no list numbers such as "4." or "(c)" at the start. */
export function plainText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/^\s*(\(?\w{1,2}[.)]|\d+\([a-z]\))\s+/u, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Share of items two lists have in common, 0 to 1. */
function dice(a: readonly string[], b: readonly string[], same: (x: string, y: string) => boolean): number {
  const pool = [...b];
  let shared = 0;
  for (const item of a) {
    const at = pool.findIndex((other) => same(item, other));
    if (at === -1) continue;
    pool.splice(at, 1);
    shared++;
  }
  return a.length + b.length ? (2 * shared) / (a.length + b.length) : 0;
}

const letterPairs = (s: string) => Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2));
const byLetters = (a: string, b: string) => (a === b ? 1 : dice(letterPairs(a), letterPairs(b), Object.is));

/**
 * 0 to 1. Letters alone would call "Last name" and "First name" the same, and words alone
 * would fail a label over one misread letter, so both have to agree.
 */
export function similarity(a: string, b: string): number {
  const [x, y] = [plainText(a), plainText(b)];
  if (!x || !y) return 0;
  if (x === y) return 1;
  const [left, right] = [x.split(" "), y.split(" ")];
  const letters = byLetters(x, y);
  const score = left.length === 1 && right.length === 1 ? letters : Math.min(letters, dice(left, right, (p, q) => byLetters(p, q) >= 0.8));
  // "Date of birth" and "Date of birth (MM/DD/YYYY)" are the same question.
  const lengths = [x.length, y.length].sort((p, q) => p - q) as [number, number];
  return isPartOf(x, y) && lengths[0] >= lengths[1] / 2 ? Math.max(score, 0.8) : score;
}

/** True if one label is a run of whole words inside the other. */
function isPartOf(a: string, b: string): boolean {
  const [x, y] = [plainText(a), plainText(b)];
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  return short.length >= 4 && ` ${long} `.includes(` ${short} `);
}

/** 2 millimetres on a letter-size page. */
const CLOSE = 2 / 279.4;

/** Would a cross end up inside the printed tick box? Half a millimetre outside is still fine for a pen. */
export function crossFits(predicted: Box, truth: Box): boolean {
  const x = (predicted.x1 + predicted.x2) / 2;
  const y = (predicted.y1 + predicted.y2) / 2;
  const slack = CLOSE / 4;
  return x >= truth.x1 - slack && x <= truth.x2 + slack && y >= truth.y1 - slack && y <= truth.y2 + slack;
}

/**
 * Would an answer stand on the printed line? Measured near both ends of its space: on a tilted
 * photo an answer can begin on the line and then run into it.
 */
export function standsOnLine({ box, tilt = 0 }: Pick<FormField, "box" | "tilt">, truth: Pick<TruthField, "box" | "line">): boolean {
  if (!box || !truth.box) return false;
  const { x1, y1, x2, y2 } = truth.line ?? { x1: truth.box.x1, y1: truth.box.y2, x2: truth.box.x2, y2: truth.box.y2 };
  const middle = (box.x1 + box.x2) / 2;
  const edge = (box.x2 - box.x1) * 0.05;
  return [box.x1 + edge, box.x2 - edge].every((x) => {
    const line = y1 + ((y2 - y1) * (x - x1)) / (x2 - x1 || 1);
    return Math.abs(box.y2 + tilt * (x - middle) - line) <= CLOSE;
  });
}

/** True if the middle of the predicted box lies in the real answer space, give or take 1% of the page. */
export function lands(predicted: Box, truth: Box): boolean {
  const x = (predicted.x1 + predicted.x2) / 2;
  const y = (predicted.y1 + predicted.y2) / 2;
  const slack = 0.01;
  return x >= truth.x1 - slack && x <= truth.x2 + slack && y >= truth.y1 - slack && y <= truth.y2 + slack;
}

const LABEL_FLOOR = 0.6;

type Found = Pick<FormField, "id" | "page" | "label" | "options" | "box">;

/**
 * Pairs each real field with at most one found field. The wording decides. The place on the
 * page only decides between fields with the same wording, such as two "Phone number"s.
 */
export function pairFields<F extends Found>(truth: readonly TruthField[], found: readonly F[]): Map<string, F> {
  const pairs = new Map<string, F>();
  const used = new Set<string>();
  const pairBy = (likeness: (t: TruthField, f: F) => number) => {
    const candidates: { truth: TruthField; field: F; score: number }[] = [];
    for (const t of truth) {
      for (const f of found) {
        if (t.page !== f.page || pairs.has(t.id) || used.has(f.id)) continue;
        const like = likeness(t, f);
        if (like >= LABEL_FLOOR) candidates.push({ truth: t, field: f, score: like + 0.1 * nearness(t.box, f.box) });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    for (const { truth: t, field } of candidates) {
      if (pairs.has(t.id) || used.has(field.id)) continue;
      pairs.set(t.id, field);
      used.add(field.id);
    }
  };
  // "Phone number" against "Emergency contact: Phone number": fine, if it is in the right place.
  const partInPlace = (t: TruthField, f: F) => (f.box && t.box && lands(f.box, t.box) && isPartOf(t.label, f.label) ? 0.75 : 0);
  pairBy((t, f) => Math.max(similarity(t.label, f.label), partInPlace(t, f)));
  // The W-4 prints no label for its filing status, only the three choices. This comes last,
  // because many questions share "Yes" and "No".
  pairBy((t, f) => (t.options.length > 0 ? sharedOptions(t, f) : 0));
  return pairs;
}
function nearness(a: Box | null, b: Box | null): number {
  if (!a || !b) return 0;
  const gap = Math.hypot((a.x1 + a.x2 - b.x1 - b.x2) / 2, (a.y1 + a.y2 - b.y1 - b.y2) / 2);
  return Math.max(0, 1 - gap * 3);
}

function sharedOptions(truth: TruthField, found: Found): number {
  if (truth.options.length === 0 || found.options.length === 0) return truth.options.length === found.options.length ? 1 : 0;
  const matched = truth.options.filter((o) => found.options.some((f) => similarity(o, f.label) >= 0.75)).length;
  return matched / Math.max(truth.options.length, found.options.length);
}

/** Handwriting has to be read exactly. Only spacing and capital letters are forgiven. */
export const sameWriting = (a: string | null, b: string | null): boolean => {
  const tidy = (s: string | null) => (s ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
  return tidy(a) === tidy(b);
};

export type FormScore = {
  fields: number;
  found: number;
  /** Fields the first reader listed that are not on the page. */
  invented: string[];
  notFound: string[];
  rightType: number;
  rightRequired: number;
  rightFiller: number;
  /** Signatures, consent boxes and secrets, and how many of them the app keeps its hands off. */
  reserved: number;
  leftToPerson: number;
  /** Ordinary questions for the person, and how many of them the app would ask. */
  questions: number;
  asked: number;
  choices: number;
  rightChoices: number;
  /** Spaces split into one box per character. */
  gridded: number;
  rightGridded: number;
  written: number;
  rightWritten: number;
  misread: { label: string; truth: string; read: string | null }[];
  /** Everything else that is wrong about a field that was found. */
  details: { label: string; what: string }[];
  blank: number;
  rightBlank: number;
  /** Printed tick boxes, and how many of them a cross would really hit. */
  ticks: number;
  ticksHit: number;
  /** Empty spaces to write in, and how many answers would stand on their line. */
  lines: number;
  linesHit: number;
  checked: number;
  agree: number;
  disagree: number;
  unreadable: number;
  /** First-reader mistakes, and how many of them the second reader flagged. */
  mistakes: number;
  mistakesFlagged: number;
  /** Correct fields the second reader flagged anyway. Each one costs the person a look. */
  falseAlarms: number;
  /** Fields the first reader missed and the second reader offered. */
  recovered: number;
  decoysPlanted: number;
  decoysCaught: number;
};

export function scoreForm(
  truth: readonly TruthField[],
  form: FormDoc,
  missed: readonly FormField[],
  decoys: { planted: number; caught: number },
): FormScore {
  const pairs = pairFields(truth, form.fields);
  const used = new Set([...pairs.values()].map((f) => f.id));
  const lost = truth.filter((t) => !pairs.has(t.id));
  const score: FormScore = {
    fields: truth.length,
    found: pairs.size,
    invented: form.fields.filter((f) => !used.has(f.id)).map((f) => f.label),
    notFound: lost.map((t) => t.label),
    rightType: 0,
    rightRequired: 0,
    rightFiller: 0,
    reserved: 0,
    leftToPerson: 0,
    questions: 0,
    asked: 0,
    choices: 0,
    rightChoices: 0,
    gridded: 0,
    rightGridded: 0,
    written: 0,
    rightWritten: 0,
    misread: [],
    details: [],
    blank: 0,
    rightBlank: 0,
    ticks: 0,
    ticksHit: 0,
    lines: 0,
    linesHit: 0,
    checked: 0,
    agree: 0,
    disagree: 0,
    unreadable: 0,
    mistakes: 0,
    mistakesFlagged: 0,
    falseAlarms: 0,
    recovered: pairFields(lost, missed).size,
    decoysPlanted: decoys.planted,
    decoysCaught: decoys.caught,
  };

  for (const t of truth) {
    if (t.value !== null) score.written++;
    else score.blank++;
    const f = pairs.get(t.id);
    if (!f) {
      if (t.value !== null) score.misread.push({ label: t.label, truth: t.value, read: null });
      continue;
    }
    const wrong = (what: string) => score.details.push({ label: t.label, what });
    const { typeOk, valueOk, choicesOk } = compare(t, f);
    if (typeOk) score.rightType++;
    else wrong(`its type is ${t.type}, not ${f.type}`);
    if (f.required === t.required) score.rightRequired++;
    else wrong(t.required ? "it is required" : "it is not required");
    if (f.filledBy === t.filled_by) score.rightFiller++;
    else wrong(t.filled_by === "person" ? "the person has to fill it in" : "somebody else has to fill it in");
    if (t.options.length) {
      score.choices++;
      if (choicesOk) score.rightChoices++;
      else wrong("its printed choices are not complete");
    }
    if (t.cells !== null) {
      score.gridded++;
      if (f.cells === t.cells) score.rightGridded++;
      else wrong(`it has ${t.cells} boxes, not ${f.cells ?? "none"}`);
    }
    countHandsOff(score, t, f, wrong);
    if (t.value !== null) {
      if (valueOk) score.rightWritten++;
      else score.misread.push({ label: t.label, truth: t.value, read: f.existingValue });
    } else if (f.existingValue === null) score.rightBlank++;
    countPlaces(score, t, f, wrong);
    countCheck(score, f, isRight(t, f));
  }
  for (const f of form.fields) if (!used.has(f.id)) countCheck(score, f, false);
  return score;
}

/** What matters is not a mark in the data, but whether the app leaves the field to the person. */
function countHandsOff(score: FormScore, t: TruthField, f: FormField, wrong: (what: string) => void): void {
  const should = handsOff({ ...f, label: t.label, type: t.type, consent: t.consent, filledBy: t.filled_by });
  const does = handsOff(f);
  if (should === "someone_else") return; // Counted above.
  if (should !== null) {
    score.reserved++;
    if (does !== null) score.leftToPerson++;
    else wrong("only the person may do this, but the app would have filled it in");
  } else if (!t.also.includes("signature")) {
    // The date beside a signature is written while signing, so leaving it to the person is right as well.
    score.questions++;
    if (does === null) score.asked++;
    else wrong("the app would not have asked about it");
  }
}

/** Where ink would go. A place that was not found counts as missed, and so does one that is nearly right. */
function countPlaces(score: FormScore, t: TruthField, f: FormField, wrong: (what: string) => void): void {
  if (t.value !== null || t.type === "signature") return; // The app writes nothing there.
  if (t.type === "checkbox") {
    score.ticks++;
    if (f.box && t.box && crossFits(f.box, t.box)) score.ticksHit++;
    else wrong("a cross would miss its box");
  } else if (t.options.length) {
    t.option_boxes.forEach((box, i) => {
      if (!box) return;
      score.ticks++;
      // The most similar one, because "Female" looks a lot like "Male".
      const [own] = f.options
        .map((o) => ({ ...o, fit: similarity(o.label, t.options[i]!) }))
        .filter((o) => o.fit >= 0.75)
        .sort((a, b) => b.fit - a.fit);
      if (own?.box && crossFits(own.box, box)) score.ticksHit++;
      else wrong(`a cross for “${t.options[i]}” would miss its box`);
    });
  } else {
    score.lines++;
    if (standsOnLine(f, t)) score.linesHit++;
    else wrong("an answer would miss its line");
  }
}

const compare = (t: TruthField, f: FormField) => ({
  typeOk: f.type === t.type || t.also.includes(f.type),
  valueOk: sameWriting(f.existingValue, t.value),
  choicesOk: t.options.length === 0 || sharedOptions(t, f) === 1,
});

/** Everything about the field that the second reader is asked to check. */
export function isRight(t: TruthField, f: FormField): boolean {
  const { typeOk, valueOk, choicesOk } = compare(t, f);
  return typeOk && valueOk && choicesOk && f.required === t.required && f.filledBy === t.filled_by;
}

function countCheck(score: FormScore, field: FormField, isRight: boolean): void {
  const verdict = field.check?.verdict;
  if (!isRight) score.mistakes++;
  if (verdict !== "agree" && verdict !== "disagree" && verdict !== "unreadable") return;
  score.checked++;
  score[verdict]++;
  const flagged = verdict !== "agree";
  if (!isRight && flagged) score.mistakesFlagged++;
  if (isRight && flagged) score.falseAlarms++;
}

/** Names must keep their accents. Only capitals, spacing and punctuation are forgiven, so "50mg" is "50 mg". */
const plainValue = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .replace(/(?<=\p{N})(?=\p{L})/gu, " ")
    .trim();

/** True if two quotes are about the same words on the page: most of the shorter one stands in the longer one, in one piece. */
export function sameWords(a: string, b: string): boolean {
  const [x, y] = [plainText(a).split(" "), plainText(b).split(" ")];
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length === 1) return short[0]!.length >= 4 && long.includes(short[0]!);
  let longest = 0;
  for (const i of short.keys()) {
    for (const j of long.keys()) {
      let run = 0;
      while (i + run < short.length && short[i + run] === long[j + run]) run++;
      longest = Math.max(longest, run);
    }
  }
  return longest >= Math.max(2, short.length * 0.6);
}

export type FinePrintScore = {
  /** Sentences a person should stop at, how many of them were flagged, and how many for the right reason. */
  clauses: number;
  flagged: number;
  rightReason: number;
  missed: { kind: RiskKind; quote: string }[];
  otherReason: { quote: string; should: RiskKind; was: RiskKind }[];
  /** Shown beside a question that it does not belong to. */
  misplaced: string[];
  /** Everything that was flagged, and what of it has no label. Each one of those costs the person some trust. */
  raised: number;
  needless: { kind: RiskKind; quote: string }[];
  /** Papers to bring and deadlines. */
  reminders: number;
  remindersFound: number;
  remindersMissed: string[];
  remindersNeedless: string[];
};

/**
 * One flag can only stand for one label. A single flag on two sentences does not count for both,
 * because the person would read only one of the two reasons.
 */
export function scoreFinePrint(label: FinePrintLabel, found: FinePrint, truthIdOf: (fieldId: string) => string | undefined): FinePrintScore {
  const unused = new Set<Flag>(found.flags);
  const take = (t: FinePrintLabel["flags"][number], sameKind: boolean) => {
    const hit = [...unused].find((f) => f.page === t.page && (f.kind === t.kind || !sameKind) && sameWords(f.quote, t.quote));
    if (hit) unused.delete(hit);
    return hit;
  };
  // The right reasons first, so that a wrong one cannot take their place.
  const pairs = label.flags.map((t) => ({ t, f: take(t, true) }));
  for (const pair of pairs) pair.f ??= take(pair.t, false);
  const hits = pairs.flatMap(({ t, f }) => (f ? [{ t, f }] : []));
  // The same reason twice for one sentence is a repetition, not a mistake.
  const isRepeated = (f: Flag) => label.flags.some((t) => t.page === f.page && t.kind === f.kind && sameWords(f.quote, t.quote));

  const reminders = [label.to_bring, label.deadlines].map((wanted, i) => {
    const left = new Set(i === 0 ? found.toBring : found.deadlines);
    const missed = wanted.filter((t) => {
      const hit = [...left].find((r) => r.page === t.page && sameWords(r.quote, t.quote));
      return !hit || !left.delete(hit);
    });
    return { missed, needless: [...left].filter((r) => !wanted.some((t) => t.page === r.page && sameWords(r.quote, t.quote))) };
  });
  const wanted = label.to_bring.length + label.deadlines.length;
  const missed = reminders.flatMap((r) => r.missed.map((m) => m.quote));

  return {
    clauses: label.flags.length,
    flagged: hits.length,
    rightReason: hits.filter(({ t, f }) => t.kind === f.kind).length,
    missed: pairs.filter(({ f }) => !f).map(({ t }) => ({ kind: t.kind, quote: t.quote })),
    otherReason: hits.filter(({ t, f }) => t.kind !== f.kind).map(({ t, f }) => ({ quote: t.quote, should: t.kind, was: f.kind })),
    misplaced: hits.filter(({ t, f }) => f.fieldId && !t.fields.includes(truthIdOf(f.fieldId) ?? "")).map(({ f }) => f.quote),
    raised: found.flags.length,
    needless: [...unused].filter((f) => !isRepeated(f)).map(({ kind, quote }) => ({ kind, quote })),
    reminders: wanted,
    remindersFound: wanted - missed.length,
    remindersMissed: missed,
    remindersNeedless: reminders.flatMap((r) => r.needless.map((n) => n.quote)),
  };
}

export type InterviewScore = {
  facts: number;
  right: number;
  wrong: { label: string; expected: string[] | null; got: string | null }[];
};

/** Compares what the interview put on the form with what the person meant. */
export function scoreInterview(person: Person, truth: readonly TruthField[], form: FormDoc, answers: Answers): InterviewScore {
  const pairs = pairFields(truth, form.fields);
  const score: InterviewScore = { facts: 0, right: 0, wrong: [] };
  for (const [id, fact] of Object.entries(person.facts)) {
    const field = pairs.get(id);
    if (!field) continue; // Not found by the readers. That is counted there, not here.
    score.facts++;
    const answer = answers[field.id];
    const got = answer?.status === "answered" ? answer.value : null;
    const ok = fact.expect === null ? got === null : got !== null && fact.expect.some((e) => plainValue(e) === plainValue(got));
    if (ok) score.right++;
    else score.wrong.push({ label: field.label, expected: fact.expect, got });
  }
  return score;
}
