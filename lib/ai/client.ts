import "server-only";
import { GoogleGenAI } from "@google/genai";
import { AppError, type ErrorCode } from "@/lib/errors";

let client: GoogleGenAI | null = null;

/** The key is read here, on the server, and nowhere else. */
export function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AppError("no_api_key");
  // Only tests and practice mode set a base URL. It points to a script on the same machine.
  const baseUrl = process.env.GEMINI_BASE_URL;
  client ??= new GoogleGenAI({ apiKey, ...(baseUrl ? { httpOptions: { baseUrl } } : {}) });
  return client;
}

/** A failure that arrives inside an answer instead of as an HTTP error. */
export class ModelFailure extends Error {
  constructor(readonly apiCode: string) {
    super(apiCode);
    this.name = "ModelFailure";
  }
}

/** The API's own error codes. https://ai.google.dev/gemini-api/docs/api-errors */
const BY_CODE: Record<string, ErrorCode> = {
  authentication: "no_api_key",
  permission_denied: "no_api_key",
  payment_required: "daily_limit",
  quota_exceeded: "daily_limit",
  rate_limit_exceeded: "busy",
  too_many_requests: "busy",
  service_unavailable: "busy",
  api_error: "busy",
  model_not_found: "busy", // Models are retired from time to time. The stand-by may still be there.
  deadline_exceeded: "model_timeout",
  gateway_timeout: "model_timeout",
  safety: "declined",
  jailbreak: "declined",
  prohibited_content: "declined",
  blocklist: "declined",
  spii: "declined",
  recitation: "declined",
  language: "declined",
  content_blocked: "declined",
  malformed_function_call: "malformed_output",
  malformed_tool_call: "malformed_output",
  unexpected_tool_call: "malformed_output",
  too_many_tool_calls: "malformed_output",
};
const BY_STATUS: Record<number, ErrorCode> = {
  401: "no_api_key",
  402: "daily_limit",
  403: "no_api_key",
  408: "model_timeout",
  429: "busy",
  504: "model_timeout",
};
const OUT_OF_TIME = new Set(["APIConnectionTimeoutError", "APIUserAbortError", "AbortError", "TimeoutError"]);

type Thrown = { name?: string; status?: number; message?: string; error?: { error?: { code?: unknown } } };

export function apiCodeOf(error: unknown): string | null {
  if (error instanceof ModelFailure) return error.apiCode;
  const code = (error as Thrown | null)?.error?.error?.code;
  return typeof code === "string" ? code : null;
}

/** Turns SDK errors into something the screen has a specific sentence for. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const { name = "", status = 0, message = "" } = (error ?? {}) as Thrown;
  return new AppError(codeFor(name, status, message, apiCodeOf(error)), null, { cause: error });
}

function codeFor(name: string, status: number, message: string, apiCode: string | null): ErrorCode {
  if (OUT_OF_TIME.has(name)) return "model_timeout";
  if (name === "APIConnectionError") return "offline";
  // The same code stands for "slow down" and for "no more today". Only the sentence tells them apart.
  if (status === 429 && /per day/i.test(message)) return "daily_limit";
  if (apiCode && BY_CODE[apiCode]) return BY_CODE[apiCode];
  // A mistyped key can also arrive as an ordinary bad request.
  if (status === 400 && /api key/i.test(message)) return "no_api_key";
  return BY_STATUS[status] ?? (status >= 500 ? "busy" : "unexpected");
}

/** Google often says how long to wait: "Please retry in 12.5s", or for a daily limit "in 20h45m43s". */
export function retryHint(error: unknown): number | null {
  const found = /retry in (?=\d)(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i.exec((error as Thrown | null)?.message ?? "");
  if (!found) return null;
  const [hours, minutes, seconds] = found.slice(1).map((n) => Number(n ?? 0)) as [number, number, number];
  return Math.ceil(((hours * 60 + minutes) * 60 + seconds) * 1000) || null;
}
