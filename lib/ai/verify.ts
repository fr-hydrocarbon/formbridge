import "server-only";
import { createHash } from "node:crypto";
import { mixIn, pickDecoys } from "@/lib/form/decoys";
import { toPageCheck, verificationProblems, type PageCheck } from "@/lib/form/merge";
import { PageVerificationSchema, type FormField, type PageVerification } from "@/lib/form/schema";
import { cacheKey, readCache, writeCache } from "@/lib/server/cache";
import { imageNote, imagePart, type PageImage } from "./extract";
import type { UsageRecord } from "./models";
import { VERIFY_SYSTEM } from "./prompts";
import { runStructured, setupOf } from "./run";

const THINKING = "low";
const SETUP = setupOf(VERIFY_SYSTEM, PageVerificationSchema, THINKING);

/** Which question to look at, and nothing about what the first reader saw there. */
type Listed = Pick<FormField, "id" | "section" | "label"> & { type: string };

type Stored = { value: PageVerification; usage: UsageRecord[]; retriedBecause: string | null; unresolved: string[] };

export type VerifyResult = { check: PageCheck; usage: UsageRecord[]; retriedBecause: string | null };

/**
 * Component B. A blind second reading by a different model. It gets the page and the list of
 * questions, and reports what it sees there. It is not told what the first reader saw, how
 * sure it was or where the boxes are. The app compares the two readings itself.
 */
export async function verifyPage(
  image: PageImage,
  fields: readonly FormField[],
  language: string,
  signal: AbortSignal,
  onBusy?: () => void,
): Promise<VerifyResult> {
  // Same page, same decoys, in the same places. That keeps the check repeatable.
  const seed = createHash("sha256").update(image.bytes).digest("hex");
  const decoys = pickDecoys(seed, language, fields, `p${image.page}_`);
  const list = buildList(seed, fields, decoys);

  const key = cacheKey("verify", [SETUP, image.bytes, JSON.stringify(list)]);
  const cached = await readCache<Stored>(key);
  const result: Stored = cached
    ? { ...cached, usage: cached.usage.map((u) => ({ ...u, fromCache: true })) }
    : await runStructured({
        role: "second_reader",
        component: "verify",
        system: VERIFY_SYSTEM,
        content: [
          imagePart(image),
          { type: "text", text: `${imageNote(image)} Check this list against it:\n${JSON.stringify({ fields: list })}` },
        ],
        schema: PageVerificationSchema,
        check: (value) => verificationProblems(value, list),
        thinking: THINKING,
        maxTokens: 32_000,
        signal,
        onBusy,
      });
  if (!cached) await writeCache(key, result);

  return {
    check: toPageCheck(result.value, fields, decoys, image.page),
    usage: result.usage,
    retriedBecause: result.retriedBecause,
  };
}

function buildList(seed: string, fields: readonly FormField[], decoys: ReturnType<typeof pickDecoys>): Listed[] {
  // "Date" under a signature is of type signature too, because it is written by hand when signing.
  const real = fields.map(({ id, section, label, type }): Listed => ({ id, section, label, type: type === "signature" ? "signature_or_its_date" : type }));
  const planted = decoys.map(({ id, label, type }): Listed => ({ id, section: null, label, type }));
  const mixed = mixIn(seed, real, planted);
  // A decoy borrows the section of its neighbour, so a missing section does not mark it.
  return mixed.map((item, i) =>
    planted.includes(item) ? { ...item, section: mixed[i - 1]?.section ?? mixed[i + 1]?.section ?? null } : item,
  );
}
