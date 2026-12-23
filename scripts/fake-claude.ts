/**
 * Runs the stand-in for Claude on its own, to work on the screens without a key:
 *
 *   npm run fake-claude
 *   (another terminal) set ANTHROPIC_BASE_URL=http://127.0.0.1:8787 and ANTHROPIC_API_KEY=test, then npm run dev
 *
 * It only knows the sample forms, and everything it says is scripted.
 */
import { startFakeClaude } from "../tests/helpers/fake-claude";
import { createStandIn } from "./lib/stand-in";

const standIn = await createStandIn({ paceMs: 250 });
const server = await startFakeClaude(standIn.respond, Number(process.env.PORT ?? 8787));
console.log(`Stand-in for Claude at ${server.url}. It is a script, not a model. Stop it with Ctrl+C.`);
