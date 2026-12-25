import "server-only";
import { toFinePrint } from "@/lib/form/fine-print";
import { PageScanSchema, type FinePrint, type FormField, type PageScan } from "@/lib/form/schema";
import { LANGUAGES, type LanguageCode } from "@/lib/i18n/languages";
import { cacheKey, readCache, writeCache } from "@/lib/server/cache";
import { inLanguageOrEnglish, languageProblems } from "@/lib/text/language";
import { averageGrade } from "@/lib/text/readability";
import { imageNote, imagePart, type PageImage } from "./extract";
import type { UsageRecord } from "./models";
import { SCAN_SYSTEM } from "./prompts";
import { runStructured, setupOf } from "./run";

const THINKING = "low";
const SETUP = setupOf(SCAN_SYSTEM, PageScanSchema, THINKING);
/** The same limit as for the explanations. */
const GRADE_LIMIT = 8;

type Stored = { value: PageScan; usage: UsageRecord[]; retriedBecause: string | null; unresolved: string[] };

/**
 * Component E. Reads what stands between the questions: what the person agrees to, what they
 * are told to bring, and until when. It gets the picture, because the first reader only lists
 * places to write.
 */
export async function scanPage(
  image: PageImage,
  fields: readonly FormField[],
  language: LanguageCode,
  signal: AbortSignal,
  onBusy?: () => void,
): Promise<{ finePrint: FinePrint; usage: UsageRecord[] }> {
  const request = JSON.stringify({
    language: LANGUAGES[language].prompt,
    fields: fields.map((f) => ({ id: f.id, section: f.section, label: f.label, type: f.type, filled_by: f.filledBy })),
  });
  const key = cacheKey("scan", [SETUP, image.bytes, request]);
  const cached = await readCache<Stored>(key);
  const result: Stored = cached
    ? { ...cached, usage: cached.usage.map((u) => ({ ...u, fromCache: true })) }
    : await runStructured({
        role: "risk_scanner",
        component: "scan",
        system: SCAN_SYSTEM,
        content: [imagePart(image), { type: "text", text: `${imageNote(image)} Read its fine print.\n${request}` }],
        schema: PageScanSchema,
        check: (scan) => scanProblems(scan, fields.map((f) => f.id), language),
        thinking: THINKING,
        maxTokens: 16_000,
        signal,
        onBusy,
      });
  if (!cached) {
    const { flags, to_bring, deadlines } = result.value;
    const told = inLanguageOrEnglish(language, [...flags, ...to_bring, ...deadlines]);
    result.value = { ...result.value, flags: flags.map((f) => ({ ...f, ...told(f) })), to_bring: to_bring.map(told), deadlines: deadlines.map(told) };
    await writeCache(key, result);
  }
  return { finePrint: toFinePrint(result.value, fields, image.page), usage: result.usage };
}

/** Rules the JSON schema cannot express. They are sent back to the model once. */
export function scanProblems(scan: PageScan, ids: readonly string[], language: LanguageCode): string[] {
  const problems: string[] = [];
  const unknown = scan.flags.flatMap((f) => (f.field_id && !ids.includes(f.field_id) ? [f.field_id] : []));
  if (unknown.length) problems.push(`flags has field ids that are not in the list: ${unknown.join(", ")}. Use null if the words belong to no field.`);
  const all = [...scan.flags, ...scan.to_bring, ...scan.deadlines];
  const empty = all.filter((e) => !e.quote.trim() || !e.english.trim() || !e.translated.trim()).length;
  if (empty) problems.push(`${empty} entries have an empty quote, english or translated text.`);
  problems.push(...languageProblems(language, all));
  const grade = scan.flags.length ? averageGrade(scan.flags.map((f) => f.english)) : 0;
  if (grade > GRADE_LIMIT) problems.push(`The English reads at about grade ${grade.toFixed(1)}. The target is grade 6. Use shorter sentences and shorter words.`);
  return problems;
}