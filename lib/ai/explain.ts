import "server-only";
import { ExplanationBatchSchema, type Explanation, type ExplanationBatch, type FormDoc, type FormField } from "@/lib/form/schema";
import { LANGUAGES, type LanguageCode } from "@/lib/i18n/languages";
import { cacheKey, readCache, writeCache } from "@/lib/server/cache";
import { inLanguageOrEnglish, languageProblems } from "@/lib/text/language";
import { averageGrade } from "@/lib/text/readability";
import type { UsageRecord } from "./models";
import { EXPLAIN_SYSTEM } from "./prompts";
import { runStructured, setupOf } from "./run";

const THINKING = "low";
const SETUP = setupOf(EXPLAIN_SYSTEM, ExplanationBatchSchema, THINKING);

/** Google counts requests, not words, so the groups are not too small. */
const FIELDS_PER_CALL = 12;
const CALLS_AT_ONCE = 3;
/** The target is grade 6. Above this average the model is asked once to simplify. */
const GRADE_LIMIT = 8;

type Stored = { value: ExplanationBatch; usage: UsageRecord[] };
/** What the paper says about itself. Without it, nobody can tell which member number is meant. */
export type AboutForm = Pick<FormDoc, "title" | "issuer">;

/**
 * Component D. Fields are split into small groups that run side by side, and each group is
 * handed over as soon as it is ready. One failed group does not lose the others.
 */
export async function explainFields(
  about: AboutForm,
  fields: readonly FormField[],
  language: LanguageCode,
  signal: AbortSignal,
  onBatch: (explanations: Record<string, Explanation>, usage: UsageRecord[]) => void,
): Promise<{ failed: string[]; firstError: unknown }> {
  const groups: FormField[][] = [];
  for (let i = 0; i < fields.length; i += FIELDS_PER_CALL) groups.push(fields.slice(i, i + FIELDS_PER_CALL));

  const failed: string[] = [];
  let firstError: unknown = null;
  let next = 0;
  const worker = async () => {
    while (next < groups.length) {
      const group = groups[next++]!;
      try {
        const { value, usage } = await explainGroup(about, group, language, signal);
        const byId: Record<string, Explanation> = {};
        for (const e of value.explanations) byId[e.id] = { english: e.english.trim(), translated: e.translated.trim() };
        onBatch(byId, usage);
      } catch (error) {
        firstError ??= error;
        failed.push(...group.map((f) => f.id));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CALLS_AT_ONCE, groups.length) }, worker));
  return { failed, firstError };
}

async function explainGroup(about: AboutForm, group: readonly FormField[], language: LanguageCode, signal: AbortSignal): Promise<Stored> {
  const request = JSON.stringify({
    form: about.title,
    issued_by: about.issuer,
    language: LANGUAGES[language].prompt,
    fields: group.map((f) => ({
      id: f.id,
      section: f.section,
      label: f.label,
      type: f.type,
      options: f.options.map((o) => o.label),
      printed_help: f.helpText,
      filled_by: f.filledBy,
      agrees_to_something: f.consent,
    })),
  });
  const key = cacheKey("explain", [SETUP, request]);
  const cached = await readCache<Stored>(key);
  if (cached) return { ...cached, usage: cached.usage.map((u) => ({ ...u, fromCache: true })) };

  const ids = group.map((f) => f.id);
  const answer = await runStructured({
    role: "explainer",
    component: "explain",
    system: EXPLAIN_SYSTEM,
    content: [{ type: "text", text: request }],
    schema: ExplanationBatchSchema,
    check: (batch) => explanationProblems(batch, ids, language),
    thinking: THINKING,
    maxTokens: 16_000,
    signal,
  });
  const { explanations } = answer.value;
  const stored: Stored = { value: { explanations: explanations.map(inLanguageOrEnglish(language, explanations)) }, usage: answer.usage };
  await writeCache(key, stored);
  return stored;
}

export function explanationProblems(batch: ExplanationBatch, ids: readonly string[], language: LanguageCode): string[] {
  const got = new Set(batch.explanations.map((e) => e.id));
  const problems: string[] = [];
  const missing = ids.filter((id) => !got.has(id));
  if (missing.length) problems.push(`explanations is missing these ids: ${missing.join(", ")}`);
  const unknown = [...got].filter((id) => !ids.includes(id));
  if (unknown.length) problems.push(`explanations has ids that were not asked for: ${unknown.join(", ")}`);
  const empty = batch.explanations.filter((e) => !e.english.trim() || !e.translated.trim()).map((e) => e.id);
  if (empty.length) problems.push(`these explanations are empty: ${empty.join(", ")}`);
  problems.push(...languageProblems(language, batch.explanations));
  const grade = averageGrade(batch.explanations.map((e) => e.english));
  if (grade > GRADE_LIMIT) {
    problems.push(
      `The English reads at about grade ${grade.toFixed(1)}. The target is grade 6. Use shorter sentences and shorter words.`,
    );
  }
  return problems;
}
