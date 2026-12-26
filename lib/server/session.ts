import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Step } from "@/lib/ai/run";
import { AppError } from "@/lib/errors";
import type { Answers, FormDoc } from "@/lib/form/schema";

/**
 * The interview keeps no data on the server. The whole session travels to the browser and
 * back with every message, signed so that it cannot be altered on the way.
 *
 * The signature matters for two reasons. A model's earlier thoughts have to come back exactly
 * as they were. And without it anyone could post a made-up transcript and use this server as
 * a free chat API.
 */
export type InterviewSession = {
  v: 2;
  form: FormDoc;
  answers: Answers;
  /** What the person typed or tapped. The only text that counts as evidence. */
  personMessages: string[];
  /** Fields the agent has asked about. "I don't know" says nothing about any other field. */
  asked: string[];
  /** Answers that were refused only because of how the agent wrote them down, with the person's words. */
  refused?: { fieldId: string; words: string }[];
  transcript: Step[];
  issuedAt: number;
};

const MAX_AGE_MS = 12 * 60 * 60 * 1000;
let processKey: Buffer | null = null;

function signingKey(): Buffer {
  if (process.env.SESSION_SECRET) return createHmac("sha256", process.env.SESSION_SECRET).update("formbridge").digest();
  if (process.env.GEMINI_API_KEY) {
    // One-way, so the signature reveals nothing about the key. Same on every instance.
    return createHmac("sha256", process.env.GEMINI_API_KEY).update("formbridge-session-v1").digest();
  }
  processKey ??= randomBytes(32);
  return processKey;
}

const sign = (payload: string) => createHmac("sha256", signingKey()).update(payload).digest();

export function sealSession(session: InterviewSession): string {
  const payload = JSON.stringify(session);
  return `${sign(payload).toString("base64url")}.${payload}`;
}

export function openSession(sealed: string, now = Date.now()): InterviewSession {
  const dot = sealed.indexOf(".");
  const given = Buffer.from(sealed.slice(0, Math.max(dot, 0)), "base64url");
  const payload = sealed.slice(dot + 1);
  const expected = sign(payload);
  if (dot < 1 || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new AppError("session_expired");
  }
  const session = JSON.parse(payload) as InterviewSession;
  if (session.v !== 2 || now - session.issuedAt > MAX_AGE_MS) throw new AppError("session_expired");
  return session;
}
