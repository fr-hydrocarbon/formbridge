import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { AppError } from "@/lib/errors";
import { countryOf, isPaidPlan, mayServe } from "./terms";

/**
 * Who may call a model, and how often. These counters live in one server instance and reset
 * when it restarts. On the free plan that is enough, because Google stops by itself. On the
 * paid plan they slow abuse down but do not cap the bill: set a budget at Google as well.
 */

const PAID_DAILY_CALLS = 400;
const WINDOW_MS = 10 * 60 * 1000;
/** One visitor may be a whole library or classroom behind one address, so this is generous. */
const REQUESTS_PER_WINDOW = 240;

const visitor = new AsyncLocalStorage<{ country: string | null }>();
/** Everything inside `work` counts as done for this visitor. */
export const forVisitor = <T>(request: Request, work: () => T): T => visitor.run({ country: countryOf(request) }, work);

let day = "";
let callsToday = 0;

/** Comes right before every call to a model. Stored answers do not pass through here. */
export function countModelCall(now = new Date()): void {
  if (!mayServe(visitor.getStore()?.country ?? null)) throw new AppError("region");

  const today = now.toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    callsToday = 0;
  }
  const configured = Number(process.env.MAX_MODEL_CALLS_PER_DAY);
  const limit = configured > 0 ? configured : isPaidPlan() ? PAID_DAILY_CALLS : Infinity;
  if (callsToday >= limit) throw new AppError("daily_limit");
  callsToday += 1;
}

/** Models that are busy or used up: until when to leave them alone, and how often in a row they failed. */
const resting = new Map<string, { until: number; failures: number }>();

/** `pause` is told how many times in a row the model has failed, so that the pauses can grow. */
export function rest(model: string, pause: (failures: number) => number): void {
  const last = resting.get(model);
  // Calls that fail side by side count as one failure.
  const failures = last && last.until > Date.now() ? last.failures : (last?.failures ?? 0) + 1;
  resting.set(model, { until: Date.now() + pause(failures), failures });
}
export const recovered = (model: string) => void resting.delete(model);
export const restingFor = (model: string): number => Math.max(0, (resting.get(model)?.until ?? 0) - Date.now());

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
  resting.clear();
  visitors.clear();
}
