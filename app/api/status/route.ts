export const dynamic = "force-dynamic";

/** Tells the page whether live reading is possible. Says nothing about the key itself. */
export function GET() {
  const live = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);
  return Response.json({ live }, { headers: { "Cache-Control": "no-store" } });
}
