/** Which model does what, and what it costs. Kept in one place so the README and the code agree. */

/** Reads the page, and separately checks the reading. */
export const READER_MODEL = "claude-opus-5-6";
/** Interviews, explains, and looks for risks. */
export const HELPER_MODEL = "claude-sonnet-5-6";

/** Bump when a prompt or schema changes, so old cached answers are not reused. */
export const PROMPT_VERSION = "2026-12-23.2";

type Price = { input: number; output: number; cacheWrite: number; cacheRead: number };

/** US dollars per million tokens, from the Claude pricing page, December 2026. */
export const PRICES: Record<string, Price> = {
  "claude-opus-5-6": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  // Only billed if a safety classifier declines a request and the API falls back.
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
};

export type Component = "extract" | "verify" | "interview" | "explain" | "risk";

export type UsageRecord = {
  component: Component;
  model: string;
  inputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  /** null when a model without a listed price answered. Never guessed. */
  costUsd: number | null;
  milliseconds: number;
  fromCache: boolean;
};

export function costOf(
  model: string,
  tokens: Pick<UsageRecord, "inputTokens" | "cacheWriteTokens" | "cacheReadTokens" | "outputTokens">,
): number | null {
  const price = PRICES[model];
  if (!price) return null;
  return (
    (tokens.inputTokens * price.input +
      tokens.cacheWriteTokens * price.cacheWrite +
      tokens.cacheReadTokens * price.cacheRead +
      tokens.outputTokens * price.output) /
    1_000_000
  );
}

export function totalCost(records: readonly UsageRecord[]): number | null {
  let sum = 0;
  for (const record of records) {
    if (record.costUsd === null) return null;
    sum += record.costUsd;
  }
  return sum;
}
