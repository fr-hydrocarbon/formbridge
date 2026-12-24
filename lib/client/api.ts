import type { InterviewEvent } from "@/lib/ai/interview";
import type { UsageRecord } from "@/lib/ai/models";
import { AppError, ERROR_CODES, type ErrorCode } from "@/lib/errors";
import type { PageCheck, PageRead } from "@/lib/form/merge";
import type { Answers, Explanation, FinePrint, FormDoc, FormField, InterviewReply } from "@/lib/form/schema";
import type { LanguageCode } from "@/lib/i18n/languages";
import type { PageDraft } from "./pages";

/** Talks to this app's own server. The AI service is never called from the browser. */

type Line = { type: string; [key: string]: unknown };

async function streamLines(
  url: string,
  body: FormData | object,
  signal: AbortSignal,
  onLine: (line: Line) => void,
): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    signal,
    ...(body instanceof FormData
      ? { body }
      : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
  }).catch((error: unknown) => {
    if (signal.aborted) throw error;
    throw new AppError("offline", null, { cause: error });
  });

  if (!response.ok || !response.body) {
    const failure = (await response.json().catch(() => null)) as { code?: string; detail?: string } | null;
    throw toError(failure?.code, failure?.detail, response.status);
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  let finished = false;
  const handle = (text: string) => {
    if (!text.trim()) return;
    const line = JSON.parse(text) as Line;
    if (line.type === "error") throw toError(line.code as string, line.detail as string | null);
    if (line.type === "result") finished = true;
    if (line.type !== "ping") onLine(line);
  };
  for (;;) {
    const { done, value } = await reader.read().catch((error: unknown) => {
      if (signal.aborted) throw error;
      throw new AppError("offline", null, { cause: error });
    });
    if (done) break;
    const lines = (rest + value).split("\n");
    rest = lines.pop() ?? "";
    lines.forEach(handle);
  }
  handle(rest);
  if (!finished) throw new AppError("offline"); // The connection closed in the middle.
}

function toError(code: string | undefined, detail: string | null | undefined, status?: number): AppError {
  if (code && (ERROR_CODES as readonly string[]).includes(code)) return new AppError(code as ErrorCode, detail ?? null);
  if (status === 413) return new AppError("file_too_big");
  if (status === 504) return new AppError("model_timeout");
  return new AppError("unexpected");
}

function pageData(page: PageDraft, number: number, pageCount: number): FormData {
  const data = new FormData();
  data.set("image", new Blob([page.bytes as BlobPart], { type: page.type }));
  data.set("page", String(number));
  data.set("pageCount", String(pageCount));
  return data;
}

export type ExtractAnswer =
  | { kind: "read"; read: PageRead; usage: UsageRecord[]; retriedBecause: string | null; unresolved: string[] }
  | { kind: "turn"; degrees: 90 | 180 | 270; usage: UsageRecord[] };

export async function extract(
  page: PageDraft,
  number: number,
  pageCount: number,
  signal: AbortSignal,
  onFound: (count: number) => void,
  onBusy: () => void,
): Promise<ExtractAnswer> {
  let result: ExtractAnswer | null = null;
  await streamLines("/api/extract", pageData(page, number, pageCount), signal, (line) => {
    if (line.type === "progress") onFound(line.found as number);
    if (line.type === "busy") onBusy();
    if (line.type === "result") result = line as unknown as ExtractAnswer;
  });
  return result!;
}

export type VerifyAnswer = { check: PageCheck; usage: UsageRecord[]; retriedBecause: string | null };

export async function verify(
  page: PageDraft,
  read: PageRead,
  pageCount: number,
  signal: AbortSignal,
  onBusy: () => void,
): Promise<VerifyAnswer> {
  const data = pageData(page, read.page, pageCount);
  data.set("list", JSON.stringify({ language: read.language, fields: read.fields }));
  let result: VerifyAnswer | null = null;
  await streamLines("/api/verify", data, signal, (line) => {
    if (line.type === "busy") onBusy();
    if (line.type === "result") result = line as unknown as VerifyAnswer;
  });
  return result!;
}

export async function explain(
  { title, issuer }: Pick<FormDoc, "title" | "issuer">,
  fields: readonly FormField[],
  language: LanguageCode,
  signal: AbortSignal,
  onBatch: (explanations: Record<string, Explanation>, usage: UsageRecord[]) => void,
): Promise<string[]> {
  let failed: string[] = [];
  await streamLines("/api/explain", { about: { title, issuer }, fields, language }, signal, (line) => {
    if (line.type === "batch") onBatch(line.explanations as Record<string, Explanation>, line.usage as UsageRecord[]);
    if (line.type === "result") failed = line.failed as string[];
  });
  return failed;
}

/** The fine print of one page. */
export async function scan(
  page: PageDraft,
  number: number,
  pageCount: number,
  fields: readonly FormField[],
  language: LanguageCode,
  signal: AbortSignal,
): Promise<{ finePrint: FinePrint; usage: UsageRecord[] }> {
  const data = pageData(page, number, pageCount);
  data.set("list", JSON.stringify({ language, fields }));
  let result: { finePrint: FinePrint; usage: UsageRecord[] } | null = null;
  await streamLines("/api/scan", data, signal, (line) => {
    if (line.type === "result") result = line as unknown as { finePrint: FinePrint; usage: UsageRecord[] };
  });
  return result!;
}

export type Edit = { fieldId: string; value: string | null };
export type InterviewAnswer = {
  reply: InterviewReply;
  answers: Answers;
  session: string;
  usage: UsageRecord[];
  refused: { fieldId: string; problem: string }[];
};

export async function interview(
  request:
    | { kind: "start"; form: FormDoc; language: LanguageCode; edits: Edit[] }
    | { kind: "turn"; session: string; says: string | null; language: LanguageCode; edits: Edit[] },
  signal: AbortSignal,
  onEvent: (event: InterviewEvent) => void,
  onBusy: () => void,
): Promise<InterviewAnswer> {
  let result: InterviewAnswer | null = null;
  await streamLines("/api/interview", request, signal, (line) => {
    if (line.type === "busy") onBusy();
    if (line.type === "saved" || line.type === "rejected") onEvent(line as unknown as InterviewEvent);
    if (line.type === "result") result = line as unknown as InterviewAnswer;
  });
  return result!;
}
