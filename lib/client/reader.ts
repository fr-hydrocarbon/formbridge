import type { UsageRecord } from "@/lib/ai/models";
import { AppError } from "@/lib/errors";
import { assembleForm, type PageCheck, type PageRead } from "@/lib/form/merge";
import type { FormDoc, FormField } from "@/lib/form/schema";
import { readUpright } from "@/lib/image/upright";
import { extract, verify } from "./api";
import { turnPage, type PageDraft } from "./pages";
import { openPaper } from "./paper";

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

/** One page that both readers have finished. */
type Finished = { place: string; page: PageDraft; read: PageRead; check: PageCheck; usage: UsageRecord[] };
/** Trying again only costs the pages that failed. This forgets a page as soon as the app does. */
const finished = new WeakMap<PageDraft, Finished>();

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
      const place = `${number} of ${drafts.length}`; // The readers were told, and every id begins with it.
      const known = finished.get(draft);
      if (known?.place === place) {
        pages[i] = known.page;
        checks.set(number, known.check);
        usage.push(...known.usage);
        report({ stage: "done", found: known.read.fields.length });
        return known.read;
      }
      const own: UsageRecord[] = [];
      try {
        report({ stage: "finding", found: 0 });
        const found = (count: number) => report({ found: count, busy: false });
        const busy = () => report({ busy: true });
        const { page, answer } = await readUpright(
          draft,
          async (one) => {
            const answer = await extract(one, number, drafts.length, signal, found, busy);
            own.push(...answer.usage);
            return answer;
          },
          async (original, clockwise) => {
            report({ stage: "turning", found: 0, busy: false });
            return (pages[i] = await turnPage(original, clockwise));
          },
        );
        const { read } = answer;
        if (read.fields.length === 0) {
          report({ stage: "done", found: 0 }); // An instruction page. There is nothing to check.
          return read;
        }
        report({ stage: "checking", found: read.fields.length, busy: false });
        const paper = openPaper(page);
        try {
          let check: PageCheck | undefined;
          let end: Partial<PageProgress> = { stage: "done" };
          try {
            const second = await verify(page, read, drafts.length, signal, busy);
            own.push(...second.usage);
            check = second.check;
          } catch (error) {
            if (signal.aborted) throw error;
            end = { stage: "unchecked", error: asAppError(error) };
          }
          const placed = await paper.place({ read, check });
          report(end);
          if (placed.check) {
            checks.set(number, placed.check);
            finished.set(draft, { place, page, read: placed.read, check: placed.check, usage: own });
          }
          return placed.read;
        } finally {
          paper.close();
        }
      } catch (error) {
        if (!signal.aborted) report({ stage: "failed", error: asAppError(error) });
        throw error;
      } finally {
        usage.push(...own);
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

export function asAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  console.error(error); // This is a bug of ours. The person only reads that something went wrong.
  return new AppError("unexpected", null, { cause: error });
}
