import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Stored answers, tried out in a folder of their own. */
describe("stored answers", () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), "formbridge-cache-"));
    vi.spyOn(process, "cwd").mockReturnValue(folder);
    vi.resetModules();
    mkdirSync(path.join(folder, "data", "cache"), { recursive: true });
    writeFileSync(path.join(folder, "data", "cache", "extract-1.json"), JSON.stringify({ from: "the last measurement" }));
    for (const name of ["GEMINI_BASE_URL", "FORMBRIDGE_FRESH", "FORMBRIDGE_DEV_CACHE", "FORMBRIDGE_SHIP_CACHE"]) vi.stubEnv(name, "");
    vi.stubEnv("VERCEL", undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
  });
  const open = () => import("@/lib/server/cache");

  it("gives the live demo the answers for the samples", async () => {
    const { readCache } = await open();
    expect(await readCache("extract-1")).toEqual({ from: "the last measurement" });
    expect(await readCache("extract-2")).toBeNull();
  });

  it("does not mix them into tests, where a script plays the AI", async () => {
    vi.stubEnv("GEMINI_BASE_URL", "http://127.0.0.1:9");
    const { readCache } = await open();
    expect(await readCache("extract-1")).toBeNull();
  });

  it("does not hand them to a fresh measurement", async () => {
    vi.stubEnv("FORMBRIDGE_FRESH", "1");
    vi.stubEnv("FORMBRIDGE_DEV_CACHE", "1");
    const { readCache, writeCache } = await open();
    expect(await readCache("extract-1")).toBeNull();
    await writeCache("extract-1", { from: "this measurement" });
    expect(await readCache("extract-1")).toEqual({ from: "this measurement" });
  });

  it("writes nothing on a deployed server, whatever the settings say", async () => {
    vi.stubEnv("FORMBRIDGE_DEV_CACHE", "1");
    vi.stubEnv("FORMBRIDGE_SHIP_CACHE", "1");
    vi.stubEnv("VERCEL", "1");
    const { readCache, writeCache } = await open();
    await writeCache("extract-3", { from: "a stranger's form" });
    vi.stubEnv("VERCEL", undefined);
    expect(await readCache("extract-3")).toBeNull();
  });
});