/**
 * Proves that nothing private is in the files a browser downloads: npm run build && npm run check:bundle
 *
 * Reads every file under .next/static and public, plus the finished HTML, and looks for the
 * key, for the AI SDK and for the prompts. Fails if it finds any of them.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { EXPLAIN_SYSTEM, EXTRACT_SYSTEM, INTERVIEW_SYSTEM, VERIFY_SYSTEM } from "@/lib/ai/prompts";

const root = path.resolve(import.meta.dirname, "..");
if (!existsSync(path.join(root, ".next/BUILD_ID"))) throw new Error("Run npm run build first");

const filesIn = (folder: string): string[] =>
  existsSync(folder)
    ? readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
    : [];
const served = [
  ...filesIn(path.join(root, ".next/static")),
  ...filesIn(path.join(root, "public")),
  ...filesIn(path.join(root, ".next/server/app")).filter((f) => /\.(html|rsc)$/.test(f)),
];

const secrets = new Map<string, string>();
const env = path.join(root, ".env.local");
if (existsSync(env)) {
  for (const line of readFileSync(env, "utf8").split(/\r?\n/)) {
    const [, name, value] = /^\s*(GEMINI_API_KEY|SESSION_SECRET)\s*=\s*["']?([^"'\s]+)/.exec(line) ?? [];
    if (name && value && value.length > 7) secrets.set(`the value of ${name}`, value);
  }
}
const forbidden = new Map([
  ...secrets,
  ["the name of the key", "GEMINI_API_KEY"],
  ["a Google key", "AIza"],
  ["the Gemini API address", "generativelanguage.googleapis.com"],
  ["the Gemini SDK", "x-goog-api-key"],
  ...Object.entries({ EXTRACT_SYSTEM, VERIFY_SYSTEM, EXPLAIN_SYSTEM, INTERVIEW_SYSTEM }).map(
    ([name, text]) => [`the prompt ${name}`, text.slice(0, 60)] as [string, string],
  ),
]);

const found: string[] = [];
for (const file of served) {
  const text = readFileSync(file).toString("latin1");
  for (const [what, needle] of forbidden) {
    if (text.includes(Buffer.from(needle, "utf8").toString("latin1"))) found.push(`${what} is in ${path.relative(root, file)}`);
  }
}

const html = readFileSync(path.join(root, ".next/server/app/index.html"), "utf8");
const first = [...new Set([...html.matchAll(/\/_next\/(static\/[^"']+?\.js)/g)].map((m) => m[1]!))];
const size = first.reduce((sum, file) => sum + gzipSync(readFileSync(path.join(root, ".next", file))).length, 0);
const total = served.filter((f) => f.endsWith(".js")).reduce((sum, f) => sum + statSync(f).size, 0);

console.log(`Checked ${served.length} files for ${forbidden.size} things that must not be there${secrets.size ? "" : " (no .env.local, so no real key to look for)"}.`);
console.log(`JavaScript for the first screen: ${Math.ceil(size / 1024)} KB compressed. All scripts together: ${Math.ceil(total / 1024)} KB before compression.`);
if (found.length) {
  console.log(`FOUND:\n  ${found.join("\n  ")}`);
  process.exitCode = 1;
} else console.log("Nothing private found.");
