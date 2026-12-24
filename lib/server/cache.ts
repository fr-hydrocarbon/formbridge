import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Component } from "@/lib/ai/models";

/**
 * Real model answers, stored by a hash of exactly what was sent.
 *
 * - data/cache ships with the app and holds answers for the sample forms only, so the live
 *   demo does not wait for a slow call and does not use up the free requests of the day.
 * - .cache/answers is for development and the eval. It is written only when
 *   FORMBRIDGE_DEV_CACHE=1, and it is git-ignored. `npm run eval -- --ship` writes to
 *   data/cache as well.
 *
 * When a script plays the AI, in tests and practice mode, stored answers of the real models are
 * left alone. On a deployed server nothing is ever written, and a person's own form is never cached.
 */
const SHIPPED = path.join(process.cwd(), "data", "cache");
const LOCAL = path.join(process.cwd(), ".cache", "answers");
const localCacheOn = () => process.env.FORMBRIDGE_DEV_CACHE === "1" && process.env.VERCEL === undefined;
const shipping = () => localCacheOn() && process.env.FORMBRIDGE_SHIP_CACHE === "1";
/** `npm run eval -- --fresh` must not find the answers of the last measurement. */
const mayReadShipped = () => !process.env.GEMINI_BASE_URL && process.env.FORMBRIDGE_FRESH !== "1";

/**
 * The parts include the prompt and the schema, so a change to either makes old answers invalid
 * by itself. The model is not part of the key: a stand-by may have answered.
 */
export function cacheKey(component: Component, parts: readonly (string | Uint8Array)[]): string {
  const hash = createHash("sha256");
  for (const part of [component, ...parts]) {
    const bytes = typeof part === "string" ? Buffer.from(part, "utf8") : part;
    // The length goes in first, so ["ab","c"] and ["a","bc"] get different keys.
    hash.update(`${bytes.byteLength}:`).update(bytes);
  }
  return `${component}-${hash.digest("hex").slice(0, 40)}`;
}

export async function readCache<T>(key: string): Promise<T | null> {
  for (const folder of [...(mayReadShipped() ? [SHIPPED] : []), ...(localCacheOn() ? [LOCAL] : [])]) {
    try {
      const value = JSON.parse(await readFile(path.join(folder, `${key}.json`), "utf8")) as T;
      if (shipping() && folder === LOCAL) await writeCache(key, value);
      return value;
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

export async function writeCache(key: string, value: unknown): Promise<void> {
  if (!localCacheOn()) return;
  for (const folder of shipping() ? [LOCAL, SHIPPED] : [LOCAL]) {
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, `${key}.json`), JSON.stringify(value));
  }
}
