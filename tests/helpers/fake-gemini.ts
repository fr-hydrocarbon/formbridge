import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A stand-in for the Gemini API that speaks the real wire format, so tests run the real
 * SDK, the real streaming code and the real retry logic without a key and without using up
 * free requests.
 *
 * It is not a model. Its answers are written by the test, so passing here says nothing
 * about how well the prompts work. Only `npm run eval` measures that.
 */
export type FakeStep =
  | { type: "model_output"; content: { type: "text"; text: string }[] }
  | { type: "thought"; signature: string }
  | { type: "function_call"; id: string; name: string; arguments: unknown };

export type FakeReply = {
  steps?: FakeStep[];
  status?: "completed" | "requires_action" | "incomplete" | "failed";
  usage?: { total_input_tokens?: number; total_cached_tokens?: number; total_output_tokens?: number; total_thought_tokens?: number };
  /** Wait this long before answering. */
  delayMs?: number;
  /** Wait this long between pieces of a streamed answer. */
  paceMs?: number;
  /** Answer with an HTTP error instead. */
  error?: { status: number; code: string; message?: string };
  /** Start a streamed answer, then fail in the middle with this code. */
  breaksWith?: string;
};

/** A step as it was sent: something said, a tool call, a tool result or a thought. */
export type SentStep = {
  type: string;
  content?: { type: string; text?: string; data?: string; mime_type?: string }[];
  id?: string;
  name?: string;
  arguments?: Record<string, string>;
  call_id?: string;
  is_error?: boolean;
  result?: { type: string; text: string }[];
};

export type FakeRequest = {
  model: string;
  store?: boolean;
  stream?: boolean;
  system_instruction: string;
  input: SentStep[];
  tools?: { name: string }[];
  response_format?: { mime_type: string; schema: unknown };
  generation_config: { thinking_level: string; max_output_tokens: number; tool_choice?: "none" | { allowed_tools: { mode: string; tools: string[] } }; [key: string]: unknown };
  [key: string]: unknown;
};

export type Responder = (request: FakeRequest, callNumber: number) => FakeReply | Promise<FakeReply>;

export const text = (value: string): FakeReply => ({ steps: [{ type: "model_output", content: [{ type: "text", text: value }] }] });
export const json = (value: unknown): FakeReply => text(JSON.stringify(value));
/** The words in a step. */
export const wordsOf = (step: SentStep | undefined): string => (step?.content ?? []).flatMap((c) => c.text ?? []).join("\n");

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startFakeGemini(respond: Responder, port = 0) {
  const requests: FakeRequest[] = [];
  let responder = respond;

  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => fail(res, 500, "api_error", String(error)));
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    if (req.method !== "POST" || !/^\/v1(beta)?\/interactions$/.test(req.url ?? "")) return fail(res, 404, "not_found", "no such page");
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as FakeRequest;
    requests.push(body);
    // Two rules of the real API, in its own words.
    const choice = body.generation_config.tool_choice;
    const mode = typeof choice === "object" ? choice.allowed_tools.mode : undefined;
    if (mode && !["any", "validated"].includes(mode)) return fail(res, 400, "invalid_request", "allowed_tools mode must be either ANY or VALIDATED.");
    if (mode === "any" && body.response_format) {
      return fail(res, 400, "invalid_request", "Forced function calling (ANY mode) with a response mime type: 'application/json' is unsupported");
    }
    const reply = await responder(body, requests.length);
    if (reply.delayMs) await sleep(reply.delayMs);
    if (res.destroyed) return;
    if (reply.error) return fail(res, reply.error.status, reply.error.code, reply.error.message ?? "fake error");

    const steps = reply.steps ?? [];
    const interaction = {
      id: `v1_fake_${requests.length}`,
      object: "interaction",
      model: body.model,
      status: reply.status ?? (steps.some((s) => s.type === "function_call") ? "requires_action" : "completed"),
      usage: { total_input_tokens: 1000, total_cached_tokens: 0, total_output_tokens: 200, total_thought_tokens: 0, ...reply.usage },
    };
    if (body.stream) return stream(res, interaction, steps, reply);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ...interaction, steps }));
  }

  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    respondWith: (next: Responder) => {
      responder = next;
      requests.length = 0;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

function fail(res: ServerResponse, status: number, code: string, message: string) {
  if (!res.headersSent) res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: { code, message } }));
}

async function stream(res: ServerResponse, interaction: { id: string }, steps: FakeStep[], reply: FakeReply) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const event = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ ...data, event_type: type })}\n\n`);

  event("interaction.created", { interaction: { ...interaction, status: "in_progress", usage: undefined } });
  for (const [index, step] of steps.entries()) {
    if (step.type === "model_output") {
      event("step.start", { index, step: { type: "model_output" } });
      for (const { text: whole } of step.content) {
        for (let i = 0; i < whole.length; i += 400) {
          if (reply.paceMs) await sleep(reply.paceMs);
          event("step.delta", { index, delta: { type: "text", text: whole.slice(i, i + 400) } });
        }
      }
    } else if (step.type === "thought") {
      event("step.start", { index, step: { type: "thought" } });
      event("step.delta", { index, delta: { type: "thought_signature", signature: step.signature } });
    } else {
      event("step.start", { index, step: { ...step, arguments: {} } });
      event("step.delta", { index, delta: { type: "arguments_delta", arguments: JSON.stringify(step.arguments) } });
    }
    event("step.stop", { index });
  }
  if (reply.breaksWith) event("error", { error: { code: reply.breaksWith, message: "fake error" } });
  else event("interaction.completed", { interaction });
  res.write("event: done\ndata: [DONE]\n\n");
  res.end();
}
