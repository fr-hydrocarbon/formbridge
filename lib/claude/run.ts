import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { AppError } from "@/lib/errors";
import { countModelCall } from "@/lib/server/limits";
import { getClient, toAppError } from "./client";
import { costOf, type Component, type UsageRecord } from "./models";

type Messages = Anthropic.Beta.Messages.BetaMessageParam[];
type Content = Anthropic.Beta.Messages.BetaContentBlockParam[];
type Effort = "low" | "medium" | "high";

/**
 * If a safety classifier declines a request by mistake (a medical form can look alarming),
 * the API retries it on another Claude model inside the same call. Usage records name the
 * model that really answered.
 */
export const FALLBACK = {
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
} satisfies Pick<Anthropic.Beta.Messages.MessageCreateParamsNonStreaming, "betas" | "fallbacks">;

/** The JSON schema only. Parsing is done here so a failure can be explained to the model. */
export function schemaFormat(schema: z.ZodType): Anthropic.Beta.Messages.BetaJSONOutputFormat {
  const format = betaZodOutputFormat(schema);
  return { type: "json_schema", schema: format.schema };
}

export function usageFrom(
  component: Component,
  message: Anthropic.Beta.Messages.BetaMessage,
  milliseconds: number,
): UsageRecord[] {
  const usage = message.usage;
  const steps = (usage.iterations ?? []).filter((i) => i.type === "message" || i.type === "fallback_message");
  const entries = steps.length ? steps : [{ ...usage, model: message.model }];
  return entries.map((entry, i) => {
    const model = "model" in entry && entry.model ? entry.model : message.model;
    const tokens = {
      inputTokens: entry.input_tokens,
      cacheWriteTokens: entry.cache_creation_input_tokens ?? 0,
      cacheReadTokens: entry.cache_read_input_tokens ?? 0,
      outputTokens: entry.output_tokens,
    };
    return {
      component,
      model,
      ...tokens,
      costUsd: costOf(model, tokens),
      milliseconds: i === 0 ? milliseconds : 0,
      fromCache: false,
    };
  });
}

/** One line per call: sizes, time and cost. Never any text from the form or the person. */
export function logUsage(records: readonly UsageRecord[]): void {
  if (process.env.NODE_ENV === "test") return;
  for (const r of records) {
    console.info(
      JSON.stringify({
        call: r.component,
        model: r.model,
        ms: r.milliseconds,
        in: r.inputTokens,
        cache_write: r.cacheWriteTokens,
        cache_read: r.cacheReadTokens,
        out: r.outputTokens,
        usd: r.costUsd === null ? null : Number(r.costUsd.toFixed(5)),
      }),
    );
  }
}

export type StructuredResult<T> = {
  value: T;
  usage: UsageRecord[];
  /** What was wrong with the first answer, if it needed the retry. */
  retriedBecause: string | null;
  /** Problems that survived the retry. The caller has to degrade safely, not ignore them. */
  unresolved: string[];
};

/**
 * One model call that must return JSON of a given shape.
 *
 * The answer is checked twice: against the schema, and against rules the schema cannot
 * express (`check`). If either fails, the model gets one more try with the exact problems.
 */
export async function runStructured<S extends z.ZodType>(options: {
  component: Component;
  model: string;
  system: string;
  content: Content;
  schema: S;
  check?: (value: z.infer<S>) => string[];
  effort: Effort;
  maxTokens: number;
  signal: AbortSignal;
  onText?: (textSoFar: string) => void;
}): Promise<StructuredResult<z.infer<S>>> {
  const { component, model, schema, signal } = options;
  const usage: UsageRecord[] = [];
  const format = schemaFormat(schema);
  let messages: Messages = [{ role: "user", content: options.content }];
  let maxTokens = options.maxTokens;
  let retriedBecause: string | null = null;

  for (let attempt = 1; ; attempt++) {
    const lastTry = attempt === 2;
    countModelCall();

    const started = Date.now();
    let message: Anthropic.Beta.Messages.BetaMessage;
    try {
      const stream = getClient().beta.messages.stream(
        {
          ...FALLBACK,
          model,
          max_tokens: maxTokens,
          system: options.system,
          messages,
          output_config: { effort: options.effort, format },
        },
        { signal },
      );
      if (options.onText) stream.on("text", (_delta, soFar) => options.onText!(soFar));
      message = await stream.finalMessage();
    } catch (error) {
      throw toAppError(error);
    }
    const records = usageFrom(component, message, Date.now() - started);
    logUsage(records);
    usage.push(...records);

    if (message.stop_reason === "refusal") throw new AppError("declined");

    // Anything but a normal finish can hold half an answer, so it is thrown away unread.
    if (message.stop_reason !== "end_turn") {
      const problem =
        message.stop_reason === "max_tokens"
          ? "The previous answer was cut off because it was too long."
          : `The previous answer did not match the required JSON shape (${message.stop_reason}).`;
      if (lastTry) throw new AppError("malformed_output", problem);
      retriedBecause = problem;
      maxTokens *= 2;
      messages = [
        { role: "user", content: [...options.content, { type: "text", text: `${problem} Please answer again.` }] },
      ];
      continue;
    }

    const parsed = parseAnswer(message, schema);
    const problems = parsed.ok ? (options.check?.(parsed.value) ?? []) : parsed.problems;
    if (parsed.ok && (problems.length === 0 || lastTry)) {
      return { value: parsed.value, usage, retriedBecause, unresolved: problems };
    }
    if (lastTry) throw new AppError("malformed_output", problems.slice(0, 3).join("; "));

    retriedBecause = problems.slice(0, 20).join("\n");
    messages = [
      ...messages,
      { role: "assistant", content: message.content },
      {
        role: "user",
        content: `A validator rejected that answer:\n${retriedBecause}\n\nLook at the page again and return the complete, corrected JSON.`,
      },
    ];
  }
}

type Parsed<T> = { ok: true; value: T } | { ok: false; problems: string[] };

export function parseAnswer<S extends z.ZodType>(
  message: Anthropic.Beta.Messages.BetaMessage,
  schema: S,
): Parsed<z.infer<S>> {
  // With a fallback, an unfinished answer can come first. The last text block is the real one.
  const text = message.content.filter((b) => b.type === "text").at(-1)?.text;
  if (!text) return { ok: false, problems: ["The answer was empty."] };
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
