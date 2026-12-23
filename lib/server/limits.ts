import "server-only";
import { AppError } from "@/lib/errors";

/**
 * Keeps a public demo from running up a bill. These counters live in one server instance
 * and reset when it restarts, so they slow abuse down but do not cap it. The hard cap is
 * the spend limit on the Claude Console workspace, which the README tells you to set.
 */

const DEFAULT_DAILY_CALLS = 400;
const WINDOW_MS = 10 * 60 * 1000;
/** One visitor may be a whole library or classroom behind one address, so this is generous. */
const REQUESTS_PER_WINDOW = 240;

let day = "";
let callsToday = 0;

export function countModelCall(now = new Date()): void {
  const today = now.toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    callsToday = 0;
  }
  const configured = Number(process.env.MAX_MODEL_CALLS_PER_DAY);
  const limit = Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_DAILY_CALLS;
  if (callsToday >= limit) throw new AppError("daily_limit");
  callsToday += 1;
}

const visitors = new Map<string, { count: number; resetsAt: number }>();

export function limitVisitor(request: Request, now = Date.now()): void {
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (visitors.size > 5000) {
    for (const [key, entry] of visitors) if (entry.resetsAt <= now) visitors.delete(key);
  }
  const entry = visitors.get(address);
  if (!entry || entry.resetsAt <= now) {
    visitors.set(address, { count: 1, resetsAt: now + WINDOW_MS });
    return;
  }
  entry.count += 1;
  if (entry.count > REQUESTS_PER_WINDOW) throw new AppError("busy");
}

/** For tests. */
export function resetLimits(): void {
  day = "";
  callsToday = 0;
  visitors.clear();
}
