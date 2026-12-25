import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractPage } from "@/lib/ai/extract";
import { verifyPage } from "@/lib/ai/verify";
import type { FormField } from "@/lib/form/schema";
import { probeImage } from "@/lib/image/probe";
import { SAMPLES } from "@/lib/samples";
import { forVisitor } from "@/lib/server/limits";

/**
 * The sample forms open without the AI, from the stored answers of its real models. They are found by a
 * hash of the picture and the prompt, so a changed prompt would lose them without a word.
 */
describe("the sample forms", () => {
  beforeEach(() => {
    for (const name of ["GEMINI_BASE_URL", "FORMBRIDGE_FRESH", "FORMBRIDGE_DEV_CACHE", "FORMBRIDGE_SHIP_CACHE", "GEMINI_API_KEY"]) vi.stubEnv(name, "");
    vi.stubGlobal("fetch", () => Promise.reject(new Error("asked the AI")));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  /** Both readings of every page, as the app gets them. */
  async function open(file: string): Promise<FormField[]> {
    const { pages = [file] } = SAMPLES.find((s) => s.file === file)!;
    const signal = AbortSignal.timeout(5000);
    const fields = await Promise.all(
      pages.map(async (picture, i) => {
        const bytes = new Uint8Array(readFileSync(path.join("samples/forms", picture)));
        const image = { bytes, probe: probeImage(bytes)!, page: i + 1, pageCount: pages.length };
        const first = await extractPage(image, signal);
        if (first.kind !== "read") throw new Error("a sample has to be turned");
        if (first.read.fields.length === 0) return [];
        const { check } = await verifyPage(image, first.read.fields, first.read.language, signal);
        return first.read.fields.map((f) => ({ ...f, check: check.checks[f.id] ?? null }));
      }),
    );
    return fields.flat();
  }

  it.each(SAMPLES.map((s) => s.file))("%s opens without the AI", async (file) => {
    const fields = await open(file);
    expect(fields.length).toBeGreaterThan(5);
    expect(fields.filter((f) => !f.check || f.check.verdict === "not_checked")).toEqual([]);
  });

  it("open for visitors from countries where the free AI may not be used. The notice there says so", async () => {
    const visitor = new Request("http://localhost", { headers: { "x-vercel-ip-country": "DE" } });
    expect((await forVisitor(visitor, () => open("clinic-intake.jpg"))).length).toBeGreaterThan(5);
  });

  it("show a real disagreement, exactly one, about the digit that was written over", async () => {
    const disputed = (await open("corrected-number.jpg")).filter((f) => f.check?.verdict !== "agree");
    expect(disputed.map((f) => [f.label, f.existingValue, f.check!.seenValue])).toEqual([["Member number", "40071836", "400717836"]]);
  });
});
