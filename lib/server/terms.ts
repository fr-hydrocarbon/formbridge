import "server-only";

/**
 * What Google's terms ask of an app that uses its AI for free. The code keeps to them, so
 * that nobody has to remember them. https://ai.google.dev/gemini-api/terms, effective
 * 23 March 2026.
 *
 * - No personal details may be sent, because Google may use them and people may read them.
 *   The page says so before anything is sent.
 * - People in the European Economic Area, Switzerland and the UK may only be served through
 *   the paid plan.
 * - Some countries may not be served at all.
 */

/** Set GEMINI_PAID=1 when the key belongs to a Google project with billing. */
export const isPaidPlan = () => process.env.GEMINI_PAID === "1";

const PAID_PLAN_ONLY = new Set(
  // The last seven are parts of France and Finland that have a country code of their own.
  "AT BE BG CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK AX GF GP MF MQ RE YT".split(" "),
);
/** Missing from the list at https://ai.google.dev/gemini-api/docs/available-regions. */
const NOT_SERVED = new Set("AF BY CN CU HK IR KP MM MO RU".split(" "));

/** Vercel adds the visitor's country to every request. On your own computer there is none. */
export const countryOf = (request: Request): string | null => request.headers.get("x-vercel-ip-country");

export function mayServe(country: string | null): boolean {
  if (!country) return true;
  return !NOT_SERVED.has(country) && (isPaidPlan() || !PAID_PLAN_ONLY.has(country));
}
