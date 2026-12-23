import type { UsageRecord } from "@/lib/ai/models";
import { AppError } from "@/lib/errors";
import { assembleForm, type PageCheck, type PageRead } from "@/lib/form/merge";
import type { FormDoc, FormField } from "@/lib/form/schema";
import { placeOnPaper } from "@/lib/image/snap";
import { extract, verify } from "./api";
import { grayOf, turnPage, type PageDraft } from "./pages";

export type PageProgress = {
  stage: "waiting" | "finding" | "turning" | "checking" | "done" | "unchecked" | "failed";
  found: number;
  error: AppError | null;
  /** The AI service has no free place at the moment, so this step takes longer. */
  busy?: boolean;
};

export type Reading = {
  form: FormDoc;
  /** Pages as they were finally read, after any turning. */
  pages: PageDraft[];
  /** Fields only the second reader saw. Not on the form until the person adds them. */
  missed: FormField[];
  decoys: { planted: number; caught: number };
  usage: UsageRecord[];
};

/**
 * Reads all pages side by side. Each page gets a first reader and then an independent
 * second reader. If the second reader fails, the page is still usable, but every field on
 * it is shown as unchecked.
 */
export async function readForm(
  drafts: readonly PageDraft[],
  signal: AbortSignal,
  onProgress: (page: number, change: Partial<PageProgress>) => void,
): Promise<Reading> {
  const usage: UsageRecord[] = [];
  const checks = new Map<number, PageCheck>();
  const pages = [...drafts];

  const outcomes = await Promise.allSettled(
    drafts.map(async (draft, i): Promise<PageRead> => {
      const number = i + 1;
      const report = (change: Partial<PageProgress>) => onProgress(number, change);
      try {
        report({ stage: "finding", found: 0 });
        const found = (count: number) => report({ found: count, busy: false });
        const busy = () => report({ busy: true });
        let page = draft;
        let answer = await extract(page, number, drafts.length, signal, found, busy);
        usage.push(...answer.usage);
        if (answer.kind === "turn") {
          report({ stage: "turning", found: 0, busy: false });
          page = pages[i] = await turnPage(page, answer.degrees);
          answer = await extract(page, number, drafts.length, signal, found, busy);
          usage.push(...answer.usage);
        }
        if (answer.kind === "turn") throw new AppError("sideways");

        const { read } = answer;
        if (read.fields.length === 0) {
          report({ stage: "done", found: 0 }); // An instruction page. There is nothing to check.
          return read;
        }
        report({ stage: "checking", found: read.fields.length, busy: false });
        let check: PageCheck | undefined;
        try {
          const second = await verify(page, read, drafts.length, signal, busy);
          usage.push(...second.usage);
          check = second.check;
          report({ stage: "done" });
        } catch (error) {
          if (signal.aborted) throw error;
          report({ stage: "unchecked", error: asAppError(error) });
        }
        const placed = await onPaper(page, read, check);
        if (placed.check) checks.set(number, placed.check);
        return placed.read;
      } catch (error) {
        if (!signal.aborted) report({ stage: "failed", error: asAppError(error) });
        throw error;
      }
    }),
  );

  const failure = outcomes.find((o) => o.status === "rejected");
  if (failure) throw failure.reason;
  const reads = outcomes.map((o) => (o as PromiseFulfilledResult<PageRead>).value);
  if (reads.every((r) => r.fields.length === 0)) {
    const error = new AppError("not_a_form");
    onProgress(1, { stage: "failed", error });
    throw error;
  }
  const all = [...checks.values()];
  return {
    form: assembleForm(reads, checks),
    pages,
    missed: all.flatMap((c) => c.missed),
    decoys: {
      planted: all.reduce((n, c) => n + c.decoys.planted, 0),
      caught: all.reduce((n, c) => n + c.decoys.caught, 0),
    },
    usage,
  };
}

/** The models know roughly where things are, the picture knows exactly. If it cannot be looked at, their word has to do. */
async function onPaper(page: PageDraft, read: PageRead, check: PageCheck | undefined) {
  try {
    return placeOnPaper(read, check, await grayOf(page));
  } catch {
    return { read, check };
  }
}

export const asAppError = (error: unknown): AppError =>
  error instanceof AppError ? error : new AppError("unexpected", null, { cause: error });
