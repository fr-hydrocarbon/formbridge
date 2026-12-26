import "server-only";
import { apiCodeOf, toAppError } from "@/lib/ai/client";
import type { PageImage } from "@/lib/ai/extract";
import { AppError, HTTP_STATUS } from "@/lib/errors";
import { fitsModel } from "@/lib/image/fit";
import { probeImage } from "@/lib/image/probe";
import { forVisitor } from "./limits";

const HEARTBEAT_MS = 10_000;
/** Vercel rejects request bodies over 4.5 MB, so the browser sends less than this. */
const MAX_IMAGE_BYTES = 4_200_000;

export type Send = (event: object) => void;

/**
 * Streams one JSON object per line. Reading a dense page takes a while, so the person sees
 * progress, and the regular pings keep proxies from closing a quiet connection.
 */
export function ndjson(request: Request, deadlineMs: number, run: (send: Send, signal: AbortSignal) => Promise<void>) {
  const deadline = AbortSignal.timeout(deadlineMs);
  const signal = AbortSignal.any([request.signal, deadline]);
  const encoder = new TextEncoder();

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send: Send = (event) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false; // The browser has gone away.
        }
      };
      const heartbeat = setInterval(() => send({ type: "ping" }), HEARTBEAT_MS);
      try {
        await forVisitor(request, () => run(send, signal));
      } catch (error) {
        const failure = deadline.aborted ? new AppError("model_timeout") : toAppError(error);
        report(failure);
        send({ type: "error", code: failure.code, detail: failure.detail });
      } finally {
        clearInterval(heartbeat);
        if (open) controller.close();
        open = false;
      }
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

/** For requests that are refused before any work starts. */
export function refuse(error: unknown): Response {
  const failure = toAppError(error);
  report(failure);
  return Response.json(
    { type: "error", code: failure.code, detail: failure.detail },
    { status: HTTP_STATUS[failure.code] ?? 500, headers: { "Cache-Control": "no-store" } },
  );
}

/** Logs what kind of failure it was. Never the form, the answers, or the model's text. */
function report(failure: AppError): void {
  if (process.env.NODE_ENV === "test") return;
  const cause = failure.cause as { name?: string; status?: number } | undefined;
  console.warn(
    JSON.stringify({ failure: failure.code, cause: cause?.name, status: cause?.status, api_code: apiCodeOf(cause) }),
  );
}

/** The parts of a request that carries a picture. One that breaks off is the sender's mistake, not ours. */
export const partsOf = (request: Request): Promise<FormData> =>
  request.formData().catch(() => {
    throw new AppError("bad_request");
  });

/** A part of the request that carries JSON next to a picture. What cannot be read is null, and the schema refuses it. */
export function jsonPart(data: FormData, name: string): unknown {
  const value = data.get(name);
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function readPageImage(data: FormData): Promise<PageImage> {
  const file = data.get("image");
  const page = Number(data.get("page"));
  const pageCount = Number(data.get("pageCount"));
  if (!(file instanceof Blob) || ![1, 2, 3].includes(page) || ![1, 2, 3].includes(pageCount) || page > pageCount) {
    throw new AppError("bad_request");
  }
  if (file.size > MAX_IMAGE_BYTES) throw new AppError("file_too_big");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const probe = probeImage(bytes);
  if (!probe) throw new AppError("unsupported_file");
  // The browser already turned and resized the page. If it did not, this is not our page.
  if (probe.orientation !== 1 || !fitsModel(probe)) throw new AppError("bad_request");
  return { bytes, probe, page, pageCount };
}
