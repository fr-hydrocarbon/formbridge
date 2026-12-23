/** Which model does what, and what it would cost. Kept in one place so the README and the code agree. */

export type Role = "first_reader" | "second_reader" | "interviewer" | "explainer";

/**
 * Each job has a first choice and stand-bys. Google counts free requests for each model
 * separately, so when one is busy or used up for the day, the next one takes over.
 *
 * The two readers never share a model. A reader that checks its own work also shares its
 * own blind spots.
 *
 * The second reader is a small model on purpose. Asked to read for itself, it catches planted
 * mistakes as well as we could wish (see docs/eval.md), and it answers when the larger free
 * models turn everybody away.
 */
export const MODELS: Readonly<Record<Role, readonly string[]>> = {
  first_reader: ["gemini-helium", "gemini-4-hydrogen", "gemini-3.1-flash-lite"],
  second_reader: ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash"],
  interviewer: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  explainer: ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"],
};

type Price = { input: number; cached: number; output: number };

/**
 * US dollars per million tokens on Google's paid plan. The app runs on the free plan, where
 * all of these cost nothing. The prices only show what a form would cost somebody who runs
 * FormBridge for real. 3.8 and 3.6 Flash double in price on 1 January 2027, so the higher
 * price is used here. https://ai.google.dev/gemini-api/docs/pricing, read 23 December 2026.
 */
export const PAID_PRICES: Readonly<Record<string, Price>> = {
  "gemini-helium": { input: 1.5, cached: 0.075, output: 7.5 },
  "gemini-4-hydrogen": { input: 1.5, cached: 0.075, output: 7.5 },
  "gemini-3.8-flash": { input: 1.5, cached: 0.15, output: 7.5 },
  "gemini-3.6-flash": { input: 1.5, cached: 0.15, output: 7.5 },
  "gemini-3.5-flash-lite": { input: 0.3, cached: 0.03, output: 2.5 },
  "gemini-3.1-flash-lite": { input: 0.25, cached: 0.025, output: 1.5 },
};

export type Component = "extract" | "verify" | "interview" | "explain";

export type UsageRecord = {
  component: Component;
  /** The model that really answered, which can be the stand-by. */
  model: string;
  inputTokens: number;
  /** The part of the input that Google already had at hand. */
  cachedTokens: number;
  /** Includes what the model used for thinking. */
  outputTokens: number;
  /** What the paid plan would charge. null for a model without a listed price. Never guessed. */
  paidPriceUsd: number | null;
  /** From asking to the complete answer, with every wait for a busy model. */
  milliseconds: number;
  fromCache: boolean;
};

export function paidPriceOf(
  model: string,
  tokens: Pick<UsageRecord, "inputTokens" | "cachedTokens" | "outputTokens">,
): number | null {
  const price = PAID_PRICES[model];
  if (!price) return null;
  const fresh = Math.max(0, tokens.inputTokens - tokens.cachedTokens);
  return (fresh * price.input + tokens.cachedTokens * price.cached + tokens.outputTokens * price.output) / 1_000_000;
}

export function totalPaidPrice(records: readonly UsageRecord[]): number | null {
  let sum = 0;
  for (const record of records) {
    if (record.paidPriceUsd === null) return null;
    sum += record.paidPriceUsd;
  }
  return sum;
}
