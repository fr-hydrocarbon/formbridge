import type { ErrorCode } from "@/lib/errors";
import { countryOf, isPaidPlan, mayServe } from "@/lib/server/terms";

export const dynamic = "force-dynamic";

const LOCAL_SERVER = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/;

export type ServiceStatus = {
  /** Why live reading will not work, so that people hear it before they take a photo. */
  problem: ErrorCode | null;
  /** On the free plan nothing private may be sent, and the page has to say so. */
  free: boolean;
  /**
   * The tests point the app at a script on this machine. The page shows it, so that nobody
   * mistakes a screenshot of a test run for something an AI did.
   */
  scripted: boolean;
};

/** Tells the page what to expect. Says nothing about the key itself. */
export function GET(request: Request) {
  const status: ServiceStatus = {
    problem: !process.env.GEMINI_API_KEY ? "no_api_key" : mayServe(countryOf(request)) ? null : "region",
    free: !isPaidPlan(),
    scripted: LOCAL_SERVER.test(process.env.GEMINI_BASE_URL ?? ""),
  };
  return Response.json(status, { headers: { "Cache-Control": "no-store" } });
}
