import "server-only";
import { createHash } from "node:crypto";
import { mixIn, pickDecoys } from "@/lib/form/decoys";
import { toPageCheck, verificationProblems, type PageCheck } from "@/lib/form/merge";
import { PageVerificationSchema, type FormField, type PageVerification } from "@/lib/form/schema";
import { cacheKey, readCache, writeCache } from "@/lib/server/cache";
import { imageBlock, imageNote, type PageImage } from "./extract";
import { READER_MODEL, type UsageRecord } from "./models";
import { VERIFY_SYSTEM } from "./prompts";
import { runStructured } from "./run";

type Listed = {
  id: string;
  section: string | null;
  label: string;
  type: string;
  required: boolean;
  filled_by: FormField["filledBy"];
  options: string[];
  existing_value: string | null;
};

type Stored = { value: PageVerification; usage: UsageRecord[]; retriedBecause: string | null; unresolved: string[] };

export type VerifyResult = { check: PageCheck; usage: UsageRecord[]; retriedBecause: string | null };

/**
 * Component B. A separate call that has not seen how the first reader worked. It gets the
 * page and the list, without boxes or confidence, because those would hint at the answers.
 */
export async function verifyPage(
  image: PageImage,
  fields: readonly FormField[],
  language: string,
  signal: AbortSignal,
): Promise<VerifyResult> {
  // Same page, same decoys, in the same places. That keeps the check repeatable.
  const seed = createHash("sha256").update(image.bytes).digest("hex");
  const decoys = pickDecoys(seed, language, fields, `p${image.page}_`);
  const list = buildList(seed, fields, decoys);

  const key = cacheKey("verify", READER_MODEL, [image.bytes, JSON.stringify(list)]);
  const cached = await readCache<Stored>(key);
  const result: Stored = cached
    ? { ...cached, usage: cached.usage.map((u) => ({ ...u, fromCache: true })) }
    : await runStructured({
        component: "verify",
        model: READER_MODEL,
        system: VERIFY_SYSTEM,
        content: [
          imageBlock(image),
          { type: "text", text: `${imageNote(image)} Check this list against it:\n${JSON.stringify({ fields: list })}` },
        ],
        schema: PageVerificationSchema,
        check: (value) => verificationProblems(value, list.map((f) => f.id)),
        effort: "medium",
        maxTokens: 24_000,
        signal,
      });
  if (!cached) await writeCache(key, result);

  return {
    check: toPageCheck(result.value, fields, decoys, image.page, image.probe),
    usage: result.usage,
    retriedBecause: result.retriedBecause,
  };
}

function buildList(seed: string, fields: readonly FormField[], decoys: ReturnType<typeof pickDecoys>): Listed[] {
  const real: Listed[] = fields.map((f) => ({
    id: f.id,
    section: f.section,
    label: f.label,
    type: f.type,
    required: f.required,
    filled_by: f.filledBy,
    options: f.options.map((o) => o.label),
    existing_value: f.existingValue,
  }));
  const planted = decoys.map((d): Listed => ({
    id: d.id,
    section: null,
    label: d.label,
    type: d.type,
    required: false,
    filled_by: "person",
    options: [],
    existing_value: null,
  }));
  const mixed = mixIn(seed, real, planted);
  // A decoy borrows the section of its neighbour, so a missing section does not mark it.
  return mixed.map((item, i) =>
    planted.includes(item) ? { ...item, section: mixed[i - 1]?.section ?? mixed[i + 1]?.section ?? null } : item,
  );
}
