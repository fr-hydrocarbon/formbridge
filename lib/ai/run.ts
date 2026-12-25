import "server-only";
import type { Interactions } from "@google/genai";
import { z } from "zod";
import { AppError, type ErrorCode } from "@/lib/errors";
import { countModelCall, recovered, rest, restingFor } from "@/lib/server/limits";
import { isPaidPlan } from "@/lib/server/terms";
import { getClient, ModelFailure, retryHint, toAppError } from "./client";
import { MODELS, paidPriceOf, type Component, type Role, type UsageRecord } from "./models";

/** One step of a conversation: something said, a tool call, a tool result, or a thought. */
export type Step = Interactions.Step;
type Content = Interactions.Content;

export const says = (...content: (Content | string)[]): Step => ({
  type: "user_input",
  content: content.map((part) => (typeof part === "string" ? { type: "text", text: part } : part)),
});

export type Question = {
  role: Role;
  component: Component;
  system: string;
  input: Step[];
  /** The shape the answer has to have. */
  schema: z.ZodType;
  tools?: Interactions.Tool[];
  /** "none": reply now. "any": one of these tools has to be called. "validated": a call or a reply. */
  toolChoice?: "none" | { allowed_tools: { mode: "any" | "validated"; tools: string[] } };
  thinking: "low" | "medium" | "high";
  maxTokens: number;
  signal: AbortSignal;
  /** The steps of the answer have to go back word for word in the next turn of a conversation. */
  keepSteps?: boolean;
  onText?: (textSoFar: string) => void;
  /** Every model for this job is busy, so the question has to wait for a free place. */
  onBusy?: () => void;
};

export type ModelAnswer = {
  /** With keepSteps: everything the model returned, untouched. Otherwise empty. */
  steps: Step[];
  text: string;
  /** The answer ran out of room, so the end of it is missing. */
  cutOff: boolean;
  usage: UsageRecord;
};

const MINUTE = 60_000;
/**
 * How long a model is left alone after a failure that has nothing to do with the question.
 * A busy model often has a free place again within seconds, so those pauses start short and
 * double. The random part keeps several waiting calls from coming back at the same moment.
 */
const REST: Partial<Record<ErrorCode, (failures: number) => number>> = {
  daily_limit: () => 60 * MINUTE,
  busy: (failures) => Math.min(MINUTE / 2, 1_500 * 2 ** (failures - 1)) * (0.8 + Math.random() * 0.4),
  model_timeout: () => MINUTE / 2,
};
/** A filter can be wrong about a harmless form. The other model gets a try before we give up. */
const WORTH_A_SECOND_TRY = new Set<ErrorCode>(["declined", "malformed_output"]);
/**
 * How long to wait for a free place before saying that the service is busy. A little more than a
 * minute, because the usual limit is one of requests per minute. The eval waits longer.
 */
const patience = () => Number(process.env.FORMBRIDGE_PATIENCE_MS) || 70_000;

/**
 * On the free plan a question can sit in a queue for more than a minute, while the same question
 * asked again goes straight through. After this long without a sign of life, the next in line is
 * asked as well. Pages wait longest, because the best readers have few free requests a day.
 */
const HEAD_START: Record<Role, number> = { first_reader: 20_000, second_reader: 20_000, explainer: 8_000, interviewer: 5_000, risk_scanner: 12_000 };
const headStart = (role: Role) => Number(process.env.FORMBRIDGE_HEAD_START_MS) || HEAD_START[role];
/**
 * The longest silence before a call is given up, both before its first word and in the middle.
 * A healthy answer never pauses for a second. But one call once sat in Google's queue for 14
 * minutes with nobody left to step in, and the same question asked again would have gone through.
 */
const longestSilence = () => Number(process.env.FORMBRIDGE_SILENCE_MS) || 45_000;
/** The interview keeps a person waiting, and its questions are small, so it goes round twice. */
const lineFor = (role: Role): string[] => (role === "interviewer" ? [...MODELS[role], ...MODELS[role]] : [...MODELS[role]]);

/** Asks one question. When the first choice is busy, stuck, used up or refuses, a stand-by takes over. */
export async function ask(question: Question): Promise<ModelAnswer> {
  const models = MODELS[question.role];
  const asked = Date.now();
  const giveUpAt = asked + patience();
  for (;;) {
    const { answer, failure } = await race(question);
    if (answer) {
      answer.usage.milliseconds = Date.now() - asked;
      return answer;
    }
    if (failure && (question.signal.aborted || !REST[failure.code])) throw failure;

    const wait = Math.max(0, Math.min(...models.map(restingFor)));
    if (Date.now() + wait > giveUpAt) throw failure ?? new AppError(wait > MINUTE ? "daily_limit" : "busy");
    question.onBusy?.();
    // A timer can go off a millisecond early. Then everybody would still be resting, and it would start all over.
    await sleep(wait + 5, question.signal);
  }
}

type Outcome = { answer?: ModelAnswer; failure?: AppError };
type Run = { hasBegun: boolean; outcome: Promise<Outcome> };

/**
 * The models start one after the other: the next one joins when one fails, or when nobody has
 * begun to answer in time. The first complete answer counts and the others are called off.
 */
async function race(question: Question): Promise<Outcome> {
  const calledOff = new AbortController();
  const signal = AbortSignal.any([question.signal, calledOff.signal]);
  const running = new Set<Run>();
  let line = lineFor(question.role);
  let last: Outcome = {};

  const start = (model: string) => {
    countModelCall();
    const run: Run = {
      hasBegun: false,
      outcome: attempt(model, { ...question, signal }, () => (run.hasBegun = true)).then((outcome) => {
        running.delete(run);
        // This model has read the question and will not answer it, so asking it again is no use.
        if (outcome.failure && !REST[outcome.failure.code]) line = line.filter((m) => m !== model);
        return outcome;
      }),
    };
    running.add(run);
  };

  /** Asking a second model at the same time costs nothing on the free plan. On the paid plan it would. */
  const silence = () =>
    new Promise<null>((resolve) => {
      if (isPaidPlan()) return;
      const timer = setTimeout(() => ![...running].some((r) => r.hasBegun) && resolve(null), headStart(question.role));
      signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    });

  try {
    for (;;) {
      // Whoever is taking a break keeps their place in the line.
      const next = line.findIndex((model) => restingFor(model) === 0);
      if (next >= 0) start(line.splice(next, 1)[0]!);
      if (running.size === 0) return last;

      const outcomes = [...running].map((run) => run.outcome);
      const outcome = await Promise.race(line.length ? [...outcomes, silence()] : outcomes);
      if (outcome?.answer) return outcome;
      if (!outcome?.failure) continue;
      last = outcome;
      const { code } = outcome.failure;
      // If the question itself or the key is wrong, asking somebody else does not help.
      if (question.signal.aborted || (!REST[code] && !WORTH_A_SECOND_TRY.has(code))) line = [];
    }
  } finally {
    calledOff.abort();
  }
}

/** One call to one model. A failure is an outcome too, so this never throws. */
async function attempt(model: string, question: Question, onBegin: () => void): Promise<Outcome> {
  const givenUp = new AbortController();
  const startWatch = () => setTimeout(() => givenUp.abort(), longestSilence());
  let watch = startWatch();
  const onSign = () => {
    clearTimeout(watch);
    watch = startWatch();
    onBegin();
  };
  try {
    const signal = AbortSignal.any([question.signal, givenUp.signal]);
    const answer = await askModel(model, { ...question, signal }, onSign);
    recovered(model);
    return { answer };
  } catch (error) {
    const failure = toAppError(error);
    const pause = REST[failure.code];
    if (pause && !question.signal.aborted) rest(model, (failures) => retryHint(error) ?? pause(failures));
    return { failure };
  } finally {
    clearTimeout(watch);
  }
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new AppError("model_timeout"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });

/** `onSign` is called with every piece of the answer. */
async function askModel(model: string, question: Question, onSign: () => void): Promise<ModelAnswer> {
  const { signal } = question;
  const started = Date.now();
  const request = {
    model,
    // By default Google would keep the conversation for later turns. It travels with each request instead.
    store: false,
    automatic_continuation: false,
    system_instruction: question.system,
    input: question.input,
    ...(question.tools ? { tools: question.tools } : {}),
    // The API refuses a forced tool call together with a shape for the answer.
    ...(typeof question.toolChoice === "object" && question.toolChoice.allowed_tools.mode === "any"
      ? {}
      : { response_format: { type: "text", mime_type: "application/json", schema: toModelSchema(question.schema) } }),
    generation_config: {
      thinking_level: question.thinking,
      max_output_tokens: question.maxTokens,
      ...(question.toolChoice ? { tool_choice: question.toolChoice } : {}),
    },
  };
  // Trying again is decided in ask(), where another model can step in.
  const options = { signal, maxRetries: 0 };

  if (question.keepSteps) {
    const answer = await getClient().interactions.create({ ...request, stream: false }, options);
    return finish(model, question.component, started, answer, answer.steps ?? [], textIn(answer.steps ?? []));
  }

  const stream = await getClient().interactions.create({ ...request, stream: true }, options);
  let text = "";
  for await (const event of stream) {
    if (event.event_type === "error") throw new ModelFailure(event.error?.code ?? "api_error");
    if (event.event_type.startsWith("step.")) onSign();
    if (event.event_type === "step.delta" && event.delta.type === "text") {
      text += event.delta.text;
      question.onText?.(text);
    }
    if (event.event_type === "interaction.completed") {
      return finish(model, question.component, started, event.interaction, [], text);
    }
  }
  throw new ModelFailure("api_error"); // The stream ended without an ending.
}

const textIn = (steps: readonly Step[]): string =>
  steps
    .flatMap((step) => (step.type === "model_output" ? (step.content ?? []) : []))
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("");

type Finished = { status: string; usage?: Interactions.Usage; errors?: { code?: string }[] };

function finish(
  model: string,
  component: Component,
  started: number,
  answer: Finished,
  steps: Step[],
  text: string,
): ModelAnswer {
  if (!["completed", "requires_action", "incomplete"].includes(answer.status)) {
    throw new ModelFailure(answer.errors?.[0]?.code ?? "api_error");
  }
  const tokens = {
    inputTokens: answer.usage?.total_input_tokens ?? 0,
    cachedTokens: answer.usage?.total_cached_tokens ?? 0,
    outputTokens: (answer.usage?.total_output_tokens ?? 0) + (answer.usage?.total_thought_tokens ?? 0),
  };
  const usage: UsageRecord = {
    component,
    model,
    ...tokens,
    paidPriceUsd: paidPriceOf(model, tokens),
    milliseconds: Date.now() - started,
    fromCache: false,
  };
  logUsage(usage);
  return { steps, text, cutOff: answer.status === "incomplete", usage };
}

/** One line per call: sizes and time. Never any text from the form or the person. */
function logUsage(used: UsageRecord): void {
  if (process.env.NODE_ENV === "test") return;
  const { component, model, milliseconds, inputTokens, cachedTokens, outputTokens } = used;
  console.info(JSON.stringify({ call: component, model, ms: milliseconds, in: inputTokens, cached: cachedTokens, out: outputTokens }));
}

/**
 * The JSON schema that goes to the API. Limits such as maxLength make its grammar larger and
 * can get a request rejected, so they are left out here and checked by Zod afterwards.
 */
export function toModelSchema(schema: z.ZodType): object {
  return simplify(z.toJSONSchema(schema) as JsonSchema);
}

type JsonSchema = { [key: string]: unknown };
const KEPT = ["title", "description", "type", "enum", "required"];

function simplify(node: JsonSchema): JsonSchema {
  const branches = node.anyOf as JsonSchema[] | undefined;
  const real = branches?.filter((b) => b.type !== "null");
  if (branches && real?.length === 1 && branches.length === 2) {
    // "A string or nothing" is one type list instead of a choice between two schemas.
    const inner = simplify(real[0]!);
    return { ...inner, ...pick(node), type: [inner.type, "null"] };
  }
  const kept = pick(node);
  if (node.properties) {
    kept.properties = Object.fromEntries(
      Object.entries(node.properties as Record<string, JsonSchema>).map(([name, child]) => [name, simplify(child)]),
    );
  }
  if (node.items) kept.items = simplify(node.items as JsonSchema);
  return kept;
}
const pick = (node: JsonSchema): JsonSchema =>
  Object.fromEntries(KEPT.filter((key) => node[key] !== undefined).map((key) => [key, node[key]]));

/** Everything about a question except the form itself. A stored answer is only good for exactly the same question. */
export const setupOf = (system: string, schema: z.ZodType, thinking: Question["thinking"]): string =>
  JSON.stringify([system, toModelSchema(schema), thinking]);

export type StructuredResult<T> = {
  value: T;
  usage: UsageRecord[];
  /** What was wrong with the first answer, if it needed the retry. */
  retriedBecause: string | null;
  /** Problems that survived the retry. The caller has to degrade safely, not ignore them. */
  unresolved: string[];
};

const LONGEST_REJECTED = 60_000;
/** The most the Flash models can write in one answer. */
const MOST_TOKENS = 65_536;

/**
 * One question that must be answered with JSON of a given shape.
 *
 * The answer is checked twice: against the schema, and against rules the schema cannot
 * express (`check`). If either fails, the model gets one more try with the exact problems.
 */
export async function runStructured<S extends z.ZodType>(
  options: Omit<Question, "input" | "schema" | "tools"> & {
    content: Content[];
    schema: S;
    check?: (value: z.infer<S>) => string[];
  },
): Promise<StructuredResult<z.infer<S>>> {
  const { content, check, ...question } = options;
  const usage: UsageRecord[] = [];
  let input = [says(...content)];
  let maxTokens = question.maxTokens;
  let retriedBecause: string | null = null;

  for (let attempt = 1; ; attempt++) {
    const lastTry = attempt === 2;
    const answer = await ask({ ...question, input, maxTokens });
    usage.push(answer.usage);

    // Half an answer is thrown away unread. Everything else has to pass both checks.
    const parsed: Parsed<z.infer<S>> = answer.cutOff
      ? { ok: false, problems: ["The answer was cut off because it was too long."] }
      : parseAnswer(answer.text, options.schema);
    const problems = parsed.ok ? (check?.(parsed.value) ?? []) : parsed.problems;
    if (parsed.ok && (problems.length === 0 || lastTry)) {
      return { value: parsed.value, usage, retriedBecause, unresolved: problems };
    }
    if (lastTry) throw new AppError("malformed_output", null, { cause: new Error(problems.slice(0, 3).join("; ")) });

    retriedBecause = problems.slice(0, 20).join("\n");
    if (answer.cutOff) maxTokens = Math.min(maxTokens * 2, MOST_TOKENS);
    // A fresh question, so that the stand-by can take it over too.
    const rejected = answer.cutOff ? "" : `\nThe rejected answer, as a JSON string: ${JSON.stringify(answer.text.slice(0, LONGEST_REJECTED))}\n`;
    input = [
      says(
        ...content,
        `An earlier answer to this was rejected by a validator:\n${retriedBecause}\n${rejected}\nLook again and return the complete, corrected JSON.`,
      ),
    ];
  }
}

type Parsed<T> = { ok: true; value: T } | { ok: false; problems: string[] };

export function parseAnswer<S extends z.ZodType>(text: string, schema: S): Parsed<z.infer<S>> {
  if (!text.trim()) return { ok: false, problems: ["The answer was empty."] };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { ok: false, problems: [`The answer is not valid JSON: ${(error as Error).message}`] };
  }
  const result = schema.safeParse(json);
  if (result.success) return { ok: true, value: result.data };
  return {
    ok: false,
    problems: result.error.issues.map((issue) => `${issue.path.join(".") || "(top level)"}: ${issue.message}`),
  };
}
