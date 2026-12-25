import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { extractPage, type PageImage } from "@/lib/ai/extract";
import { explainFields } from "@/lib/ai/explain";
import { MODELS, PAID_PRICES, paidPriceOf } from "@/lib/ai/models";
import { ask, says, toModelSchema } from "@/lib/ai/run";
import { scanPage, scanProblems } from "@/lib/ai/scan";
import { verifyPage } from "@/lib/ai/verify";
import { AppError } from "@/lib/errors";
import { ExplanationBatchSchema, InterviewReplySchema, PageExtractionSchema, PageVerificationSchema, type Explanation } from "@/lib/form/schema";
import { forVisitor, recovered, resetLimits, rest, restingFor } from "@/lib/server/limits";
import { json, startFakeGemini, text, wordsOf, type FakeReply, type FakeRequest } from "./helpers/fake-gemini";
import { extracted, field, page } from "./helpers/forms";

let fake: Awaited<ReturnType<typeof startFakeGemini>>;
const signal = () => AbortSignal.timeout(5_000);
const image: PageImage = {
  bytes: new Uint8Array([1, 2, 3]),
  probe: { type: "image/png", width: 1700, height: 2200, orientation: 1 },
  page: 1,
  pageCount: 1,
};

beforeAll(async () => {
  fake = await startFakeGemini(() => json({}));
  vi.stubEnv("GEMINI_BASE_URL", fake.url);
  vi.stubEnv("GEMINI_API_KEY", "test-key-not-real");
});
afterAll(() => fake.close());
beforeEach(() => {
  resetLimits();
  vi.stubEnv("FORMBRIDGE_PATIENCE_MS", "1"); // Say "busy" at once. Waiting has a test of its own.
  vi.stubEnv("FORMBRIDGE_HEAD_START_MS", "");
  vi.stubEnv("FORMBRIDGE_SILENCE_MS", "");
});

const failure = async (work: Promise<unknown>): Promise<AppError> => {
  const error = await work.then(
    () => new Error("expected a failure"),
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};
const error = (status: number, code: string, message?: string): FakeReply => ({ error: { status, code, message } });
const asked = (request: FakeRequest) => wordsOf(request.input.at(-1));
const modelsAsked = () => fake.requests.map((r) => r.model);
const good = page([extracted({ id: "name", label: "Full name" })]);

describe("extraction call", () => {
  it("sends the page picture to the first reader and returns its fields", async () => {
    fake.respondWith(() => json(good));
    const progress: number[] = [];
    const result = await extractPage(image, signal(), (n) => progress.push(n));
    expect(result).toMatchObject({ kind: "read", retriedBecause: null, read: { fields: [{ id: "p1_name" }] } });
    expect(progress).toEqual([1]);

    const [request] = fake.requests;
    expect(request!.model).toBe(MODELS.first_reader[0]);
    expect(request!.input[0]!.content).toMatchObject([
      { type: "image", mime_type: "image/png", data: "AQID", resolution: "ultra_high" },
      { type: "text" },
    ]);
    expect(request!.response_format!.mime_type).toBe("application/json");
    // Without this, Google keeps a copy of the conversation for later turns.
    expect(request!.store).toBe(false);
  });

  it("retries once, telling the model what was wrong", async () => {
    fake.respondWith((_request, n) => (n === 1 ? json({ ...good, fields: [{ id: "name" }] }) : json(good)));
    const result = await extractPage(image, signal());
    expect(result).toMatchObject({ kind: "read", retriedBecause: expect.stringContaining("fields.0.label") });
    expect(fake.requests).toHaveLength(2);
    expect(asked(fake.requests[1]!)).toContain("fields.0.label");
    expect(fake.requests[1]!.input[0]!.content![0]!.type).toBe("image");
  });

  it("retries on broken JSON and on rules the schema cannot express", async () => {
    fake.respondWith((_request, n) => (n === 1 ? text('{"page_kind": "for') : json(good)));
    expect(await extractPage(image, signal())).toMatchObject({ retriedBecause: expect.stringContaining("not valid JSON") });

    const twice = page([extracted({ id: "a" }), extracted({ id: "a" })]);
    fake.respondWith((_request, n) => json(n === 1 ? twice : good));
    expect(await extractPage(image, signal())).toMatchObject({ retriedBecause: expect.stringContaining("used twice") });
  });

  it("gives up after the second bad answer instead of looping", async () => {
    fake.respondWith(() => text("Sorry, here is your JSON:"));
    expect((await failure(extractPage(image, signal()))).code).toBe("malformed_output");
    expect(fake.requests).toHaveLength(2);
  });

  it("throws away an answer that was cut off, and asks again with more room", async () => {
    fake.respondWith((_request, n) => (n === 1 ? { ...json(good), status: "incomplete" } : json(good)));
    expect(await extractPage(image, signal())).toMatchObject({ kind: "read" });
    const [first, second] = fake.requests.map((r) => r.generation_config.max_output_tokens);
    expect(second).toBeGreaterThan(first!);
    expect(second).toBeLessThanOrEqual(65_536);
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

  it("measures the call, and what it would have cost on the paid plan", async () => {
    fake.respondWith(() => ({ ...json(good), usage: { total_input_tokens: 7000, total_cached_tokens: 1000, total_output_tokens: 2000, total_thought_tokens: 1000 } }));
    const { usage } = await extractPage(image, signal());
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ component: "extract", model: "gemini-helium", outputTokens: 3000, fromCache: false });
    expect(usage[0]!.paidPriceUsd).toBeCloseTo((6000 * 1.5 + 1000 * 0.075 + 3000 * 7.5) / 1e6, 10);
    expect(paidPriceOf("some-future-model", usage[0]!)).toBeNull();
  });
});

describe("what goes to the API", () => {
  it("is a schema without the parts the API ignores or rejects", () => {
    for (const schema of [PageExtractionSchema, PageVerificationSchema, InterviewReplySchema, ExplanationBatchSchema]) {
      const sent = JSON.stringify(toModelSchema(schema));
      expect(sent).not.toMatch(/"(\$schema|anyOf|oneOf|allOf|minimum|maximum|minItems|maxItems|minLength|maxLength|additionalProperties)":/);
    }
    const { properties } = toModelSchema(PageExtractionSchema) as { properties: Record<string, { type?: unknown; items?: { properties: Record<string, object> } }> };
    expect(properties.problem!.type).toEqual(["string", "null"]);
    const { box_2d: box, type } = properties.fields!.items!.properties;
    expect(box).toMatchObject({ type: ["array", "null"], items: { type: "integer" }, description: expect.any(String) });
    expect(type).toMatchObject({ type: "string", enum: expect.arrayContaining(["signature"]) });
  });

  it("leaves out settings that these models ignore or refuse", async () => {
    fake.respondWith(() => json(good));
    await extractPage(image, signal());
    expect(Object.keys(fake.requests[0]!.generation_config).sort()).toEqual(["max_output_tokens", "thinking_level"]);
  });
});

describe("when a model cannot answer", () => {
  it("maps every kind of failure to a message a person can act on", async () => {
    const cases = [
      [401, "authentication", "no_api_key"],
      [403, "permission_denied", "no_api_key"],
      [402, "payment_required", "daily_limit"],
      [429, "quota_exceeded", "daily_limit"],
      [429, "rate_limit_exceeded", "busy"],
      [503, "service_unavailable", "busy"],
      [500, "something_new", "busy"],
      [404, "model_not_found", "busy"],
      [504, "deadline_exceeded", "model_timeout"],
      [400, "safety", "declined"],
      [400, "spii", "declined"],
      [400, "invalid_request", "unexpected"],
    ] as const;
    for (const [status, apiCode, code] of cases) {
      resetLimits();
      fake.respondWith(() => error(status, apiCode));
      expect((await failure(extractPage(image, signal()))).code, `${status} ${apiCode}`).toBe(code);
    }
    resetLimits();
    fake.respondWith(() => error(400, "invalid_request", "API key not valid. Please pass a valid API key."));
    expect((await failure(extractPage(image, signal()))).code).toBe("no_api_key");
  });

  it("tells a used up day from a busy minute, although Google gives both the same code", async () => {
    vi.stubEnv("FORMBRIDGE_PATIENCE_MS", "1000");
    const [first] = MODELS.first_reader;
    const limit = (words: string, wait: string) =>
      `Rate limit exceeded for model ${first} (limit: ${words} on Free Tier). Please retry in ${wait} or upgrade your tier at https://aistudio.google.com/rate-limit.`;
    fake.respondWith(() => error(429, "too_many_requests", limit("20 requests per day", "20h45m43s")));
    expect((await failure(extractPage(image, signal()))).code).toBe("daily_limit");
    expect(fake.requests).toHaveLength(MODELS.first_reader.length);
    expect(restingFor(first!) / 3_600_000).toBeCloseTo(20.76, 1);

    resetLimits();
    fake.respondWith((_request, n) => (n === 1 ? error(429, "too_many_requests", limit("5 requests per minute", "38s")) : json(good)));
    expect((await extractPage(image, signal())).usage[0]!.model).toBe(MODELS.first_reader[1]);
    expect(restingFor(first!) / 1000).toBeCloseTo(38, 0);
  });

  it("notices a failure in the middle of a streamed answer", async () => {
    fake.respondWith(() => ({ ...json(good), breaksWith: "safety" }));
    expect((await failure(extractPage(image, signal()))).code).toBe("declined");
  });

  it("goes to the stand-by when the first choice is used up, and stays there", async () => {
    const [first, standBy] = MODELS.first_reader;
    fake.respondWith((request) => (request.model === first ? error(429, "quota_exceeded") : json(good)));
    const { usage } = await extractPage(image, signal());
    expect(usage[0]!.model).toBe(standBy);
    await extractPage(image, signal());
    expect(modelsAsked()).toEqual([first, standBy, standBy]);
  });

  it("gives a refused page to the other model once", async () => {
    fake.respondWith((_request, n) => (n === 1 ? error(400, "prohibited_content") : json(good)));
    expect(await extractPage(image, signal())).toMatchObject({ kind: "read" });
    expect(modelsAsked()).toEqual(MODELS.first_reader.slice(0, 2));
  });

  it("does not ask another model when the question itself or the key is wrong", async () => {
    for (const [status, code] of [[400, "invalid_request"], [401, "authentication"]] as const) {
      fake.respondWith(() => error(status, code));
      await failure(extractPage(image, signal()));
      expect(fake.requests).toHaveLength(1);
    }
  });

  it("waits a moment when every model is busy, as long as Google says", async () => {
    vi.stubEnv("FORMBRIDGE_PATIENCE_MS", "3000");
    const models = MODELS.first_reader.length;
    fake.respondWith((_request, n) => (n <= models ? error(429, "rate_limit_exceeded", "Please retry in 0.2s.") : json(good)));
    const from = Date.now();
    let notes = 0;
    const answer = await extractPage(image, signal(), undefined, () => notes++);
    expect(answer).toMatchObject({ kind: "read" });
    expect(Date.now() - from).toBeGreaterThanOrEqual(190);
    expect(answer.usage[0]!.milliseconds).toBeGreaterThanOrEqual(190); // The wait counts too.
    expect(fake.requests).toHaveLength(models + 1);
    expect(notes).toBe(1); // The screen was told to say so.
  });

  it("leaves a busy model alone for longer each time, and starts over once it has answered", () => {
    const pauses: number[] = [];
    const fail = () => rest("m", (failures) => (pauses.push(failures), 0));
    fail();
    fail();
    fail();
    recovered("m");
    fail();
    expect(pauses).toEqual([1, 2, 3, 1]);
  });

  it("counts failures side by side as one", () => {
    const pauses: number[] = [];
    for (let i = 0; i < 3; i++) rest("m", (failures) => (pauses.push(failures), 5_000));
    expect(pauses).toEqual([1, 1, 1]);
    expect(restingFor("m")).toBeGreaterThan(4_000);
  });

  it("gives a question that is stuck in a queue to the next model as well, and takes the first answer", async () => {
    // Pauses in these tests are generous, because a busy computer adds some of its own.
    vi.stubEnv("FORMBRIDGE_HEAD_START_MS", "400");
    const [first, standBy] = MODELS.first_reader;
    fake.respondWith((request) => (request.model === first ? { ...json(good), delayMs: 4_500 } : json(good)));
    const from = Date.now();
    const { usage } = await extractPage(image, signal());
    expect(usage.map((u) => u.model)).toEqual([standBy]);
    expect(Date.now() - from).toBeLessThan(3_000);
    expect(modelsAsked()).toEqual([first, standBy]);
    // Being slow once is no reason to leave the model alone.
    expect(restingFor(first!)).toBe(0);
  });

  it("does not disturb a model that has begun to write", async () => {
    vi.stubEnv("FORMBRIDGE_HEAD_START_MS", "400");
    const long = page(Array.from({ length: 12 }, (_, i) => extracted({ id: `f${i}`, label: `Label ${i}` })));
    fake.respondWith(() => ({ ...json(long), paceMs: 90 }));
    const { usage } = await extractPage(image, signal());
    expect(usage[0]!.model).toBe(MODELS.first_reader[0]);
    expect(usage[0]!.milliseconds).toBeGreaterThan(500); // Longer than the head start, or this would prove nothing.
    expect(fake.requests).toHaveLength(1);
  });

  describe("a turn of the interview, which keeps a person waiting", () => {
    const [first, standBy] = MODELS.interviewer;
    const askNow = () =>
      ask({ role: "interviewer", component: "interview", system: "s", input: [says("hi")], schema: z.object({ a: z.string() }), thinking: "low", maxTokens: 100, signal: signal(), keepSteps: true });

    it("goes round again when both models are stuck, because a fresh question often goes straight through", async () => {
      vi.stubEnv("FORMBRIDGE_HEAD_START_MS", "400");
      fake.respondWith((_request, n) => (n <= 2 ? { ...json({ a: "late" }), delayMs: 4_500 } : json({ a: "now" })));
      const answer = await askNow();
      expect(answer.text).toContain("now");
      expect(answer.usage.milliseconds).toBeLessThan(3_500);
      expect(modelsAsked()).toEqual([first, standBy, first]);
    });

    it("does not go round again when both have refused", async () => {
      fake.respondWith(() => error(400, "prohibited_content"));
      expect((await failure(askNow())).code).toBe("declined");
      expect(modelsAsked()).toEqual([first, standBy]);
    });
  });

  it("lets a model that was taking a break join later", async () => {
    vi.stubEnv("FORMBRIDGE_HEAD_START_MS", "150");
    const [first, second, third] = MODELS.first_reader;
    rest(first!, () => 900);
    fake.respondWith((request) => (request.model === first ? json(good) : { ...json(good), delayMs: 4_500 }));
    expect((await extractPage(image, signal())).usage[0]!.model).toBe(first);
    expect(modelsAsked()).toEqual([second, third, first]);
  });

  it("still waits for a stuck model when no stand-by can help", async () => {
    vi.stubEnv("FORMBRIDGE_HEAD_START_MS", "60");
    const [first] = MODELS.first_reader;
    fake.respondWith((request) => (request.model === first ? { ...json(good), delayMs: 400 } : error(503, "service_unavailable")));
    const { usage } = await extractPage(image, signal());
    expect(usage[0]!.model).toBe(first);
  });

  it("gives up on a call that nobody is left to step in for, and asks again", async () => {
    vi.stubEnv("FORMBRIDGE_PATIENCE_MS", "3000");
    vi.stubEnv("FORMBRIDGE_HEAD_START_MS", "60");
    vi.stubEnv("FORMBRIDGE_SILENCE_MS", "400");
    const [first, standBy] = MODELS.risk_scanner;
    const nothing = json({ flags: [], to_bring: [], deadlines: [] });
    // As it happened: the first choice was busy, and the stand-by got stuck in the queue.
    fake.respondWith((request, n) => (n === 1 ? error(503, "service_unavailable", "Please retry in 0.5s.") : request.model === standBy ? { ...nothing, delayMs: 4_500 } : nothing));
    const { usage } = await scanPage(image, [], "es", signal());
    expect(usage[0]!.milliseconds).toBeLessThan(3_000);
    expect(modelsAsked()).toEqual([first, standBy, first]);
  });

  it("gives up on an answer that stops in the middle", async () => {
    vi.stubEnv("FORMBRIDGE_SILENCE_MS", "400");
    const [first, standBy] = MODELS.first_reader;
    fake.respondWith((request) => (request.model === first ? { ...json(good), paceMs: 4_500 } : json(good)));
    const { usage } = await extractPage(image, signal());
    expect(usage[0]!.model).toBe(standBy);
    expect(usage[0]!.milliseconds).toBeLessThan(3_000);
    expect(restingFor(first!)).toBeGreaterThan(0);
  });

  it("never asks two models at once on the paid plan, where both would cost money", async () => {
    vi.stubEnv("FORMBRIDGE_HEAD_START_MS", "30");
    vi.stubEnv("GEMINI_PAID", "1");
    fake.respondWith(() => ({ ...json(good), delayMs: 200 }));
    await extractPage(image, signal());
    expect(fake.requests).toHaveLength(1);
    vi.stubEnv("GEMINI_PAID", "");
  });

  it("stops waiting when the person leaves", async () => {
    vi.stubEnv("FORMBRIDGE_PATIENCE_MS", "60000");
    fake.respondWith(() => error(429, "rate_limit_exceeded"));
    expect((await failure(extractPage(image, AbortSignal.timeout(200)))).code).toBe("model_timeout");
  });

  it("reports a model that takes too long", async () => {
    fake.respondWith(() => ({ ...json(good), delayMs: 2_000 }));
    expect((await failure(extractPage(image, AbortSignal.timeout(150)))).code).toBe("model_timeout");
  });

  it("can be given a daily limit of its own", async () => {
    vi.stubEnv("MAX_MODEL_CALLS_PER_DAY", "1");
    fake.respondWith(() => json(good));
    await extractPage(image, signal());
    expect((await failure(extractPage(image, signal()))).code).toBe("daily_limit");
    expect(fake.requests).toHaveLength(1);
    vi.stubEnv("MAX_MODEL_CALLS_PER_DAY", "");
  });
});

describe("the terms of the free service", () => {
  const from = (country: string) =>
    forVisitor(new Request("http://x.test", { headers: { "x-vercel-ip-country": country } }), () => extractPage(image, signal()));

  it("does not serve countries where Google does not allow it", async () => {
    fake.respondWith(() => json(good));
    for (const country of ["DE", "GB", "CH", "NO", "CN"]) expect((await failure(from(country))).code, country).toBe("region");
    expect(fake.requests).toHaveLength(0);
    for (const country of ["US", "BD", "TH", "MX"]) expect(await from(country)).toMatchObject({ kind: "read" });
  });

  it("opens Europe, but not every country, for a paid key", async () => {
    vi.stubEnv("GEMINI_PAID", "1");
    fake.respondWith(() => json(good));
    expect(await from("DE")).toMatchObject({ kind: "read" });
    expect((await failure(from("CN"))).code).toBe("region");
    vi.stubEnv("GEMINI_PAID", "");
  });
});

describe("the choice of models", () => {
  it("never lets a model check its own reading", () => {
    expect(MODELS.first_reader.filter((m) => MODELS.second_reader.includes(m))).toEqual([]);
  });

  it("has a stand-by for every job and a price for every model", () => {
    for (const models of Object.values(MODELS)) {
      expect(models.length).toBeGreaterThan(1);
      for (const model of models) expect(PAID_PRICES).toHaveProperty([model]);
    }
  });
});

describe("verification call", () => {
  const fields = ["Name", "Phone", "Email", "City"].map((label, i) => field({ id: `p1_f${i}`, label, check: null }));
  type List = { fields: { id: string; label: string }[] };
  const listIn = (request: FakeRequest): List => {
    const words = wordsOf(request.input[0]).split("\n");
    return JSON.parse(words[1]!) as List;
  };
  const verdicts = (request: FakeRequest, verdictFor: (label: string) => string) =>
    json({
      checks: listIn(request).fields.map((f) => ({
        id: f.id,
        seen_label: f.label,
        written: null,
        options: [],
        required: false,
        filled_by: "person",
        verdict: verdictFor(f.label),
        differs_in: verdictFor(f.label) === "disagree" ? "not_on_page" : "nothing",
        reason: "r",
      })),
      missed_fields: [],
    });
  const real = new Set(fields.map((f) => f.label));

  it("goes to a different model that is not told what the first one saw, plus two hidden decoys", async () => {
    fake.respondWith((request) => verdicts(request, (label) => (real.has(label) ? "agree" : "disagree")));
    const { check } = await verifyPage(image, fields, "en", signal());
    expect(check.decoys).toEqual({ planted: 2, caught: 2 });
    expect(Object.values(check.checks).map((c) => c.verdict)).toEqual(["agree", "agree", "agree", "agree"]);

    const list = listIn(fake.requests[0]!);
    expect(list.fields).toHaveLength(6);
    for (const entry of list.fields) expect(Object.keys(entry)).toEqual(["id", "section", "label", "type"]);
    expect(JSON.stringify(list)).not.toContain("decoy");
    expect(fake.requests[0]!.input).toHaveLength(1);
    expect(fake.requests[0]!.model).toBe(MODELS.second_reader[0]);
  });

  it("distrusts a reader that agrees with everything", async () => {
    fake.respondWith((request) => verdicts(request, () => "agree"));
    const { check } = await verifyPage(image, fields, "en", signal());
    expect(check.decoys.caught).toBe(0);
    expect(Object.values(check.checks).every((c) => c.verdict === "not_checked")).toBe(true);
  });

  it("asks again when an id is missing from the report", async () => {
    fake.respondWith((_request, n) =>
      n === 1 ? json({ checks: [], missed_fields: [] }) : verdicts(fake.requests[0]!, () => "disagree"),
    );
    const { retriedBecause } = await verifyPage(image, fields, "en", signal());
    expect(retriedBecause).toContain("missing these ids");
  });
});

describe("risk scan", () => {
  const pay = "I agree to pay for any services that my insurance does not cover.";
  const fields = [field({ id: "p1_pay", label: pay, type: "checkbox", consent: true })];
  const flag = { quote: pay, kind: "pay", field_id: "p1_pay", english: "You pay when your insurance does not.", translated: "Usted paga lo que el seguro no pague." };
  const lease = { quote: "Bring your lease", english: "Your lease", translated: "Su contrato de alquiler" };

  it("sends the picture and the list, and returns flags with their question", async () => {
    fake.respondWith(() => json({ flags: [flag], to_bring: [lease], deadlines: [] }));
    const { finePrint, usage } = await scanPage(image, fields, "es", signal());
    expect(finePrint.flags).toMatchObject([{ page: 1, kind: "pay", fieldId: "p1_pay" }]);
    expect(finePrint.toBring).toEqual([{ page: 1, ...lease }]);
    expect(usage).toMatchObject([{ component: "scan" }]);

    const [request] = fake.requests;
    expect(request!.model).toBe(MODELS.risk_scanner[0]);
    expect(request!.input[0]!.content![0]).toMatchObject({ type: "image", data: "AQID" });
    expect(wordsOf(request!.input[0])).toContain("Spanish");
  });

  it("asks again when a flag names a question that is not there", async () => {
    fake.respondWith((_request, n) => json({ flags: [{ ...flag, field_id: n === 1 ? "p1_made_up" : "p1_pay" }], to_bring: [], deadlines: [] }));
    const { finePrint } = await scanPage(image, fields, "es", signal());
    expect(fake.requests).toHaveLength(2);
    expect(asked(fake.requests[1]!)).toContain("p1_made_up");
    expect(finePrint.flags[0]!.fieldId).toBe("p1_pay");
  });

  it("wants plain English and no empty texts", () => {
    const hard = "Indicate the residential municipality corresponding to your documentation of identification.";
    const scan = (english: string) => ({ flags: [{ ...flag, kind: "pay" as const, english }], to_bring: [], deadlines: [] });
    expect(scanProblems(scan(flag.english), ["p1_pay"], "es")).toEqual([]);
    expect(scanProblems(scan(hard), ["p1_pay"], "es").join()).toContain("grade 6");
    expect(scanProblems({ ...scan(flag.english), to_bring: [{ ...lease, translated: " " }] }, ["p1_pay"], "es").join()).toContain("1 entries have an empty");
  });

  it("asks again when the warnings are in another language, and shows English if that does not help", async () => {
    // From a real run: a French speaker got these in Spanish.
    const french = { ...flag, translated: "Vous devez payer ce que votre assurance ne paie pas." };
    fake.respondWith((_request, n) => json({ flags: [n === 1 ? flag : french], to_bring: [], deadlines: [] }));
    expect((await scanPage(image, fields, "fr", signal())).finePrint.flags[0]!.translated).toBe(french.translated);
    expect(asked(fake.requests[1]!)).toContain("has to be in French");

    fake.respondWith(() => json({ flags: [flag], to_bring: [], deadlines: [] }));
    expect((await scanPage(image, fields, "fr", signal())).finePrint.flags).toMatchObject([{ kind: "pay", translated: flag.english }]);
    expect(fake.requests).toHaveLength(2);
  });

  it("fails instead of reporting that there is nothing to worry about", async () => {
    fake.respondWith(() => text("The form looks fine to me."));
    expect((await failure(scanPage(image, fields, "es", signal()))).code).toBe("malformed_output");
  });
});

describe("explanations", () => {
  const about = { title: "Change of Address", issuer: "Northgate Credit Union" };
  const fields = Array.from({ length: 30 }, (_, i) => field({ id: `p1_f${i}`, label: `Label ${i}` }));
  const idsIn = (request: FakeRequest) =>
    (JSON.parse(request.input[0]!.content![0]!.text!) as { fields: { id: string }[] }).fields.map((f) => f.id);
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
    const { failed } = await explainFields(about, fields, "es", signal(), (batch) => Object.assign(got, batch));
    expect(failed).toEqual([]);
    expect(Object.keys(got)).toHaveLength(30);
    expect(fake.requests).toHaveLength(3);
    expect(most).toBe(3);
    // Every group has to know which form it is about, or a credit union gets an insurance card.
    for (const request of fake.requests) expect(JSON.parse(wordsOf(request.input[0]))).toMatchObject({ form: about.title, issued_by: about.issuer });
    expect(fake.requests[0]!.model).toBe(MODELS.explainer[0]);
  });

  it("keeps the good groups when one group fails", async () => {
    fake.respondWith((request) => (idsIn(request).includes("p1_f0") ? text("no") : reply(idsIn(request))));
    const got: Record<string, Explanation> = {};
    const { failed } = await explainFields(about, fields, "es", signal(), (batch) => Object.assign(got, batch));
    expect(failed).toHaveLength(12);
    expect(Object.keys(got)).toHaveLength(18);
  });

  it("asks for simpler English when the text is too hard to read", async () => {
    const hard = "Indicate the residential municipality corresponding to your documentation of identification.";
    fake.respondWith((_request, n) => reply(["p1_f0"], n === 1 ? hard : undefined));
    const got: Record<string, Explanation> = {};
    await explainFields(about, [fields[0]!], "es", signal(), (batch) => Object.assign(got, batch));
    expect(fake.requests).toHaveLength(2);
    expect(asked(fake.requests[1]!)).toContain("grade 6");
    expect(got.p1_f0!.english).toBe("Write your name here.");
  });

  it("asks again when an explanation is in another language", async () => {
    const french = (ids: string[]) => json({ explanations: ids.map((id) => ({ id, english: "Write your name here.", translated: "Écrivez votre nom ici, avec votre prénom." })) });
    fake.respondWith((request, n) => (n === 1 ? reply(idsIn(request)) : french(["p1_f0", "p1_f1"])));
    const got: Record<string, Explanation> = {};
    await explainFields(about, fields.slice(0, 2), "fr", signal(), (batch) => Object.assign(got, batch));
    expect(fake.requests).toHaveLength(2);
    expect(got.p1_f1!.translated).toContain("votre prénom");
  });
});
