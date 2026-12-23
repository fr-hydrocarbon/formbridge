import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { extractPage, type PageImage } from "@/lib/claude/extract";
import { explainFields } from "@/lib/claude/explain";
import { costOf } from "@/lib/claude/models";
import { verifyPage } from "@/lib/claude/verify";
import { AppError } from "@/lib/errors";
import type { Explanation } from "@/lib/form/schema";
import { resetLimits } from "@/lib/server/limits";
import { json, startFakeClaude, type FakeRequest } from "./helpers/fake-claude";
import { extracted, field, page } from "./helpers/forms";

let fake: Awaited<ReturnType<typeof startFakeClaude>>;
const signal = () => AbortSignal.timeout(5_000);
const image: PageImage = {
  bytes: new Uint8Array([1, 2, 3]),
  probe: { type: "image/png", width: 1700, height: 2200, orientation: 1 },
  page: 1,
  pageCount: 1,
};

beforeAll(async () => {
  fake = await startFakeClaude(() => json({}));
  vi.stubEnv("ANTHROPIC_BASE_URL", fake.url);
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
});
afterAll(() => fake.close());
beforeEach(() => resetLimits());

const failure = async (work: Promise<unknown>): Promise<AppError> => {
  const error = await work.then(
    () => new Error("expected a failure"),
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};
const lastUserText = (request: FakeRequest) => JSON.stringify(request.messages.at(-1)!.content);

describe("extraction call", () => {
  const good = page([extracted({ id: "name", label: "Full name" })]);

  it("sends the page image to Opus and returns its fields", async () => {
    fake.respondWith(() => json(good));
    const progress: number[] = [];
    const result = await extractPage(image, signal(), (n) => progress.push(n));
    expect(result).toMatchObject({ kind: "read", retriedBecause: null, read: { fields: [{ id: "p1_name" }] } });
    expect(progress).toEqual([1]);

    const [request] = fake.requests;
    expect(request!.model).toBe("claude-opus-5-6");
    expect(request!.messages[0]!.content).toMatchObject([
      { type: "image", source: { media_type: "image/png" }, transformations: { oversized_image: "error" } },
      { type: "text" },
    ]);
    expect(request!.output_config!.format!.type).toBe("json_schema");
    // These settings return a 400 on this model.
    for (const removed of ["temperature", "top_p", "top_k", "tool_choice"]) expect(request).not.toHaveProperty(removed);
  });

  it("sends a schema that structured outputs accept", async () => {
    fake.respondWith(() => json(good));
    await extractPage(image, signal());
    const schema = JSON.stringify(fake.requests[0]!.output_config!.format!.schema);
    expect(schema).not.toMatch(/"(nullable|minimum|maximum|minLength|maxLength|oneOf|not)":/);
    expect(schema).not.toMatch(/"additionalProperties":(true|\{)/);
  });

  it("retries once, telling the model what was wrong", async () => {
    fake.respondWith((_request, n) => (n === 1 ? json({ ...good, fields: [{ id: "name" }] }) : json(good)));
    const result = await extractPage(image, signal());
    expect(result).toMatchObject({ kind: "read", retriedBecause: expect.stringContaining("fields.0.label") });
    expect(fake.requests).toHaveLength(2);
    expect(lastUserText(fake.requests[1]!)).toContain("fields.0.label");
  });

  it("retries on broken JSON and on rules the schema cannot express", async () => {
    fake.respondWith((_request, n) => (n === 1 ? { content: [{ type: "text", text: '{"page_kind": "for' }] } : json(good)));
    expect(await extractPage(image, signal())).toMatchObject({ retriedBecause: expect.stringContaining("not valid JSON") });

    const twice = page([extracted({ id: "a" }), extracted({ id: "a" })]);
    fake.respondWith((_request, n) => json(n === 1 ? twice : good));
    expect(await extractPage(image, signal())).toMatchObject({ retriedBecause: expect.stringContaining("used twice") });
  });

  it("gives up after the second bad answer instead of looping", async () => {
    fake.respondWith(() => ({ content: [{ type: "text", text: "Sorry, here is your JSON:" }] }));
    expect((await failure(extractPage(image, signal()))).code).toBe("malformed_output");
    expect(fake.requests).toHaveLength(2);
  });

  it("throws away an answer that was cut off, and asks again with more room", async () => {
    fake.respondWith((_request, n) => (n === 1 ? { ...json(good), stop_reason: "max_tokens" } : json(good)));
    expect(await extractPage(image, signal())).toMatchObject({ kind: "read" });
    expect(fake.requests[1]!.max_tokens).toBe(fake.requests[0]!.max_tokens * 2);
    expect(fake.requests[1]!.messages).toHaveLength(1);
  });

  it("handles schema_enforcement_failed the same way", async () => {
    fake.respondWith((_request, n) => (n === 1 ? { content: [], stop_reason: "schema_enforcement_failed" } : json(good)));
    expect(await extractPage(image, signal())).toMatchObject({ kind: "read" });
  });

  it("gives each kind of bad image its own message", async () => {
    fake.respondWith(() => json(page([], { page_kind: "not_a_form", problem: "This is a photo of a cat." })));
    expect(await failure(extractPage(image, signal()))).toMatchObject({ code: "not_a_form", detail: "This is a photo of a cat." });
    fake.respondWith(() => json(page([], { page_kind: "unreadable", problem: "The page is too dark." })));
    expect(await failure(extractPage(image, signal()))).toMatchObject({ code: "unreadable" });
  });

  it("lets an instruction page through with nothing to fill in", async () => {
    fake.respondWith(() => json(page([], { page_kind: "instructions" })));
    expect(await extractPage(image, signal())).toMatchObject({ kind: "read", read: { fields: [] } });
  });

  it("asks the app to turn a sideways page", async () => {
    for (const [rotation, degrees] of [["turned_left", 90], ["upside_down", 180], ["turned_right", 270]] as const) {
      fake.respondWith(() => json(page([], { rotation })));
      expect(await extractPage(image, signal())).toMatchObject({ kind: "turn", degrees });
    }
  });

  it("maps API failures to messages a person can act on", async () => {
    const cases = [
      [401, "authentication_error", "no_api_key"],
      [402, "billing_error", "daily_limit"],
      [429, "rate_limit_error", "busy"],
      [529, "overloaded_error", "busy"],
      [504, "timeout_error", "model_timeout"],
      [400, "invalid_request_error", "unexpected"],
    ] as const;
    for (const [status, type, code] of cases) {
      fake.respondWith(() => ({ error: { status, type } }));
      expect((await failure(extractPage(image, signal()))).code, `${status}`).toBe(code);
    }
  });

  it("recognises a spending limit and an empty balance, which arrive as ordinary bad requests", async () => {
    const messages = [
      "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.",
      "You have reached your specified workspace API usage limits.",
      "Your credit balance is too low to access the Anthropic API.",
    ];
    for (const message of messages) {
      fake.respondWith(() => ({ error: { status: 400, type: "invalid_request_error", message } }));
      expect((await failure(extractPage(image, signal()))).code).toBe("daily_limit");
    }
  });

  it("reports a refusal and a timeout", async () => {
    fake.respondWith(() => ({ content: [], stop_reason: "refusal" }));
    expect((await failure(extractPage(image, signal()))).code).toBe("declined");
    fake.respondWith(() => ({ ...json(good), delayMs: 2_000 }));
    expect((await failure(extractPage(image, AbortSignal.timeout(150)))).code).toBe("model_timeout");
  });

  it("stops at the daily limit without calling the API", async () => {
    vi.stubEnv("MAX_MODEL_CALLS_PER_DAY", "1");
    fake.respondWith(() => json(good));
    await extractPage(image, signal());
    expect((await failure(extractPage(image, signal()))).code).toBe("daily_limit");
    expect(fake.requests).toHaveLength(1);
    vi.stubEnv("MAX_MODEL_CALLS_PER_DAY", "");
  });

  it("measures what the call cost", async () => {
    fake.respondWith(() => ({ ...json(good), usage: { input_tokens: 7000, output_tokens: 3000 } }));
    const { usage } = await extractPage(image, signal());
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ component: "extract", model: "claude-opus-5-6", fromCache: false });
    expect(usage[0]!.costUsd).toBeCloseTo((7000 * 4 + 3000 * 20) / 1e6, 10);
    expect(costOf("some-future-model", usage[0]!)).toBeNull();
  });
});

describe("verification call", () => {
  const fields = ["Name", "Phone", "Email", "City"].map((label, i) => field({ id: `p1_f${i}`, label, check: null }));
  type List = { fields: { id: string; label: string }[] };
  const listIn = (request: FakeRequest): List => {
    const text = (request.messages[0]!.content as { text?: string }[]).find((b) => b.text)!.text!;
    return JSON.parse(text.slice(text.indexOf("\n") + 1)) as List;
  };
  const verdicts = (request: FakeRequest, verdictFor: (label: string) => string) =>
    json({
      checks: listIn(request).fields.map((f) => ({
        id: f.id,
        verdict: verdictFor(f.label),
        seen_label: f.label,
        seen_value: null,
        reason: "r",
        differs_in: "nothing",
      })),
      missed_fields: [],
    });
  const real = new Set(fields.map((f) => f.label));

  it("is a separate call that sees neither boxes nor confidence, plus two hidden decoys", async () => {
    fake.respondWith((request) => verdicts(request, (label) => (real.has(label) ? "agree" : "disagree")));
    const { check } = await verifyPage(image, fields, "en", signal());
    expect(check.decoys).toEqual({ planted: 2, caught: 2 });
    expect(Object.values(check.checks).map((c) => c.verdict)).toEqual(["agree", "agree", "agree", "agree"]);

    const list = listIn(fake.requests[0]!);
    expect(list.fields).toHaveLength(6);
    expect(JSON.stringify(list)).not.toMatch(/box|confidence|decoy/);
    expect(fake.requests[0]!.messages).toHaveLength(1);
  });

  it("distrusts a reader that agrees with everything", async () => {
    fake.respondWith((request) => verdicts(request, () => "agree"));
    const { check } = await verifyPage(image, fields, "en", signal());
    expect(check.decoys.caught).toBe(0);
    expect(Object.values(check.checks).every((c) => c.verdict === "not_checked")).toBe(true);
  });

  it("asks again when an id is missing from the report", async () => {
    fake.respondWith((request, n) =>
      n === 1 ? json({ checks: [], missed_fields: [] }) : verdicts(fake.requests[0]!, () => "disagree"),
    );
    const { retriedBecause } = await verifyPage(image, fields, "en", signal());
    expect(retriedBecause).toContain("missing these ids");
  });
});

describe("explanations", () => {
  const fields = Array.from({ length: 14 }, (_, i) => field({ id: `p1_f${i}`, label: `Label ${i}` }));
  const idsIn = (request: FakeRequest) =>
    (JSON.parse((request.messages[0]!.content as { text: string }[])[0]!.text) as { fields: { id: string }[] }).fields.map(
      (f) => f.id,
    );
  const reply = (ids: string[], english = "Write your name here.") =>
    json({ explanations: ids.map((id) => ({ id, english, translated: "Escriba su nombre aquí." })) });

  it("runs small groups side by side and covers every field", async () => {
    let running = 0;
    let most = 0;
    fake.respondWith(async (request) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 40));
      running--;
      return reply(idsIn(request));
    });
    const got: Record<string, Explanation> = {};
    const { failed } = await explainFields(fields, "es", signal(), (batch) => Object.assign(got, batch));
    expect(failed).toEqual([]);
    expect(Object.keys(got)).toHaveLength(14);
    expect(fake.requests).toHaveLength(3);
    expect(most).toBe(3);
    expect(fake.requests[0]!.model).toBe("claude-sonnet-5-6");
  });

  it("keeps the good groups when one group fails", async () => {
    fake.respondWith((request) =>
      idsIn(request).includes("p1_f0") ? { error: { status: 529, type: "overloaded_error" } } : reply(idsIn(request)),
    );
    const got: Record<string, Explanation> = {};
    const { failed } = await explainFields(fields, "es", signal(), (batch) => Object.assign(got, batch));
    expect(failed).toHaveLength(6);
    expect(Object.keys(got)).toHaveLength(8);
  });

  it("asks for simpler English when the text is too hard to read", async () => {
    const hard = "Indicate the residential municipality corresponding to your documentation of identification.";
    fake.respondWith((_request, n) => reply(["p1_f0"], n === 1 ? hard : undefined));
    const got: Record<string, Explanation> = {};
    await explainFields([fields[0]!], "es", signal(), (batch) => Object.assign(got, batch));
    expect(fake.requests).toHaveLength(2);
    expect(lastUserText(fake.requests[1]!)).toContain("grade 6");
    expect(got.p1_f0!.english).toBe("Write your name here.");
  });
});
