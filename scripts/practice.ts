/**
 * Opens the app without a key and without cost: npm run practice
 *
 * A script plays Claude. It only knows the sample forms, answers in Spanish, English and
 * Arabic, and the app shows a "Test mode" label the whole time.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { startFakeClaude } from "../tests/helpers/fake-claude";
import { createStandIn } from "./lib/stand-in";

const claude = await startFakeClaude((await createStandIn({ paceMs: 250 })).respond);
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", process.env.PORT ?? "3000"], {
  cwd: path.resolve(import.meta.dirname, ".."),
  stdio: "inherit",
  env: { ...process.env, ANTHROPIC_BASE_URL: claude.url, ANTHROPIC_API_KEY: "test-key-not-real" },
});
app.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => app.kill());
