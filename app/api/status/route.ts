export const dynamic = "force-dynamic";

const LOCAL_SERVER = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/;

/** Tells the page whether live reading is possible. Says nothing about the key itself. */
export function GET() {
  const live = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);
  // The tests point the app at a script on this machine. The page says so, so that nobody
  // mistakes a screenshot of a test run for something Claude did.
  const scripted = LOCAL_SERVER.test(process.env.ANTHROPIC_BASE_URL ?? "");
  return Response.json({ live, scripted }, { headers: { "Cache-Control": "no-store" } });
}
