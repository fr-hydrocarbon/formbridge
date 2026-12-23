import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A stand-in for the Claude API that speaks the real wire format, so tests run the real
 * SDK, the real streaming code and the real retry logic without a key and without cost.
 *
 * It is not a model. Its answers are written by the test, so passing here says nothing
 * about how well the prompts work. Only `npm run eval` measures that.
 */
export type FakeBlock =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string; signature: string }
  | { type: "tool_use"; id: string; name: string; input: unknown };

export type FakeReply = {
  content?: FakeBlock[];
  stop_reason?: string;
  usage?: { input_tokens: number; output_tokens: number };
  /** Wait this long before answering. */
  delayMs?: number;
  /** Wait this long between pieces of a streamed answer. */
  paceMs?: number;
  /** Answer with an HTTP error instead. */
  error?: { status: number; type: string; message?: string };
};

export type FakeRequest = {
  model: string;
  system: unknown;
  messages: { role: string; content: unknown }[];
  tools?: { name: string }[];
  output_config?: { effort?: string; format?: { type: string; schema: unknown } };
  max_tokens: number;
  stream?: boolean;
  [key: string]: unknown;
};

export type Responder = (request: FakeRequest, callNumber: number) => FakeReply | Promise<FakeReply>;

export const json = (value: unknown): FakeReply => ({ content: [{ type: "text", text: JSON.stringify(value) }] });

export async function startFakeClaude(respond: Responder, port = 0) {
  const requests: FakeRequest[] = [];
  const headers: IncomingMessage["headers"][] = [];
  let responder = respond;

  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: String(error) } }));
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as FakeRequest;
    requests.push(body);
    headers.push(req.headers);
    const reply = await responder(body, requests.length);
    if (reply.delayMs) await new Promise((r) => setTimeout(r, reply.delayMs));
    if (res.destroyed) return;

    if (reply.error) {
      res.writeHead(reply.error.status, { "content-type": "application/json", "x-should-retry": "false" });
      res.end(
        JSON.stringify({
          type: "error",
          error: { type: reply.error.type, message: reply.error.message ?? "fake error" },
          request_id: "req_fake",
        }),
      );
      return;
    }

    const content = reply.content ?? [];
    const usage = {
      input_tokens: 1000,
      output_tokens: 200,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      ...reply.usage,
    };
    const message = {
      id: `msg_fake_${requests.length}`,
      type: "message",
      role: "assistant",
      model: body.model,
      content,
      stop_reason: reply.stop_reason ?? (content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn"),
      stop_sequence: null,
      stop_details: null,
      usage,
    };
    if (body.stream) await streamMessage(res, message, content, reply.paceMs ?? 0);
    else {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(message));
    }
  }

  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    requests,
    headers,
    respondWith: (next: Responder) => {
      responder = next;
      requests.length = 0;
      headers.length = 0;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

async function streamMessage(
  res: ServerResponse,
  message: { usage: { output_tokens: number }; stop_reason: string; stop_sequence: null; [key: string]: unknown },
  content: FakeBlock[],
  paceMs: number,
) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const event = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);

  event("message_start", {
    message: { ...message, content: [], stop_reason: null, usage: { ...message.usage, output_tokens: 1 } },
  });
  for (const [index, block] of content.entries()) {
    if (block.type === "text") {
      event("content_block_start", { index, content_block: { type: "text", text: "" } });
      for (let i = 0; i < block.text.length; i += 400) {
        if (paceMs) await new Promise((r) => setTimeout(r, paceMs));
        event("content_block_delta", { index, delta: { type: "text_delta", text: block.text.slice(i, i + 400) } });
      }
    } else if (block.type === "thinking") {
      event("content_block_start", { index, content_block: { type: "thinking", thinking: "", signature: "" } });
      event("content_block_delta", { index, delta: { type: "signature_delta", signature: block.signature } });
    } else {
      event("content_block_start", { index, content_block: { ...block, input: {} } });
      event("content_block_delta", {
        index,
        delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) },
      });
    }
    event("content_block_stop", { index });
  }
  event("message_delta", {
    delta: { stop_reason: message.stop_reason, stop_sequence: null },
    usage: { output_tokens: message.usage.output_tokens },
  });
  event("message_stop", {});
  res.end();
}
