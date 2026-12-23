import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { AppError } from "@/lib/errors";
import { extractionProblems, toFormFields, type PageRead } from "@/lib/form/merge";
import { PageExtractionSchema, type PageExtraction } from "@/lib/form/schema";
import type { Probe } from "@/lib/image/probe";
import { cacheKey, readCache, writeCache } from "@/lib/server/cache";
import { READER_MODEL, type UsageRecord } from "./models";
import { EXTRACT_SYSTEM } from "./prompts";
import { runStructured } from "./run";

export type PageImage = { bytes: Uint8Array; probe: Probe; page: number; pageCount: number };

export function imageBlock(image: PageImage): Anthropic.Beta.Messages.BetaImageBlockParam {
  return {
    type: "image",
    source: {
      type: "base64",
      media_type: image.probe.type,
      data: Buffer.from(image.bytes).toString("base64"),
    },
    // If a page is ever too big, fail loudly. A silent resize would shift every box.
    transformations: { oversized_image: "error" },
  };
}

export const imageNote = ({ probe, page, pageCount }: PageImage) =>
  `This is page ${page} of ${pageCount}. The image is ${probe.width} x ${probe.height} pixels.`;

/** Degrees to turn the image clockwise so that the page stands upright. */
const TURN = { upright: 0, turned_left: 90, upside_down: 180, turned_right: 270 } as const;

export type ExtractResult =
  | { kind: "read"; read: PageRead; usage: UsageRecord[]; retriedBecause: string | null; unresolved: string[] }
  | { kind: "turn"; degrees: 90 | 180 | 270; usage: UsageRecord[] };

type Stored = { value: PageExtraction; usage: UsageRecord[]; retriedBecause: string | null; unresolved: string[] };

/** Component A. One page image in, a list of fields out. */
export async function extractPage(
  image: PageImage,
  signal: AbortSignal,
  onFieldCount?: (found: number) => void,
): Promise<ExtractResult> {
  const key = cacheKey("extract", READER_MODEL, [image.bytes, `${image.page}/${image.pageCount}`]);
  const cached = await readCache<Stored>(key);

  let result: Stored;
  if (cached) {
    result = { ...cached, usage: cached.usage.map((u) => ({ ...u, fromCache: true })) };
  } else {
    let lastCount = 0;
    result = await runStructured({
      component: "extract",
      model: READER_MODEL,
      system: EXTRACT_SYSTEM,
      content: [imageBlock(image), { type: "text", text: `${imageNote(image)} List its fields.` }],
      schema: PageExtractionSchema,
      check: (page) => extractionProblems(page, image.probe),
      effort: "medium",
      maxTokens: 32_000,
      signal,
      onText: (soFar) => {
        // Every field starts with its id, so counting ids shows progress before the JSON is complete.
        const found = soFar.match(/"id"\s*:/g)?.length ?? 0;
        if (found > lastCount) onFieldCount?.((lastCount = found));
      },
    });
    await writeCache(key, result);
  }

  const page = result.value;
  // An instruction page is part of the form. It just has nothing to fill in.
  if (page.page_kind === "not_a_form" || page.page_kind === "unreadable") {
    throw new AppError(page.page_kind, page.problem);
  }
  const degrees = TURN[page.rotation];
  if (degrees !== 0) return { kind: "turn", degrees, usage: result.usage };

  return {
    kind: "read",
    usage: result.usage,
    retriedBecause: result.retriedBecause,
    unresolved: result.unresolved,
    read: {
      page: image.page,
      title: page.title?.trim().slice(0, 600) || null,
      issuer: page.issuer?.trim().slice(0, 600) || null,
      language: page.language.trim().slice(0, 40) || "en",
      textAimedAtAi: page.text_aimed_at_ai.map((t) => t.slice(0, 2000)).slice(0, 20),
      fields: toFormFields(page, image.page, image.probe),
    },
  };
}
