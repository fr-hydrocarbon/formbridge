import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { InterviewReplySchema, type Answer, type FormDoc, type InterviewReply } from "@/lib/form/schema";
import { describeField, editField, openFields, seedAnswers, setField, validateForm } from "@/lib/form/state";
import { LANGUAGES, type LanguageCode } from "@/lib/i18n/languages";
import { countModelCall } from "@/lib/server/limits";
import type { InterviewSession } from "@/lib/server/session";
import { getClient, toAppError } from "./client";
import { HELPER_MODEL, type UsageRecord } from "./models";
import { INTERVIEW_SYSTEM } from "./prompts";
import { FALLBACK, logUsage, parseAnswer, schemaFormat, usageFrom } from "./run";

/** Component C. The agent talks; these four tools are the only way it can touch the form. */
const TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "listMissing",
    description:
      "Lists the fields that are still open, in the order they appear on the form. Call it at the start, and again whenever you are not sure what is left.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: "getField",
    description:
      "Returns everything known about one field: printed label, options, printed help and current value. Call it before you explain a field or ask about one you have not seen in full.",
    input_schema: {
      type: "object",
      properties: { field_id: { type: "string", description: "The id of the field" } },
      required: ["field_id"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "setField",
    description:
      "Records one answer. This is the only way to put anything on the form. Call it once for each field the person's words answer. The app rejects an answer whose user_quote is not something the person wrote, a value that does not fit the field, and any signature or agreement. The result lists the next open fields.",
    input_schema: {
      type: "object",
      properties: {
        field_id: { type: "string", description: "The id of the field" },
        action: {
          type: "string",
          enum: ["answer", "skip", "not_applicable"],
          description:
            "answer: record value. skip: the person does not know or does not want to say. not_applicable: the question cannot apply to them.",
        },
        value: {
          type: "string",
          description:
            "What goes on the paper. Dates as YYYY-MM-DD, tick boxes as yes or no, choices copied from the printed options. Empty for skip and not_applicable.",
        },
        user_quote: {
          type: "string",
          description: "The person's exact words that this answer comes from, copied from one person_says message.",
        },
      },
      required: ["field_id", "action", "value", "user_quote"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "validateForm",
    description:
      "Checks the whole form for contradictions, impossible dates and required fields that are still open. Call it when nothing is left to ask, before you finish.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
];

const FieldIdInput = z.object({ field_id: z.string() });
const SetFieldInputSchema = z.object({
  field_id: z.string(),
  action: z.enum(["answer", "skip", "not_applicable"]),
  value: z.string(),
  user_quote: z.string(),
});

const MAX_STEPS = 12;
const NEXT_SHOWN = 4;
const MAX_MESSAGES = 200;

export type InterviewEvent =
  | { type: "saved"; fieldId: string; answer: Answer }
  | { type: "rejected"; fieldId: string; code: string };

export type Edit = { fieldId: string; value: string | null };

export function startSession(form: FormDoc, now = Date.now()): InterviewSession {
  return { v: 1, form, answers: seedAnswers(form), personMessages: [], transcript: [], issuedAt: now };
}

/** Fields changed by hand on screen, applied under the same rules as everything else. */
export function applyEdits(session: InterviewSession, edits: readonly Edit[]) {
  const applied: string[] = [];
  const refused: { fieldId: string; problem: string }[] = [];
  let answers = session.answers;
  for (const edit of edits) {
    const result = editField(session.form, answers, edit.fieldId, edit.value);
    if (result.ok) {
      answers = result.answers;
      applied.push(edit.fieldId);
    } else refused.push({ fieldId: edit.fieldId, problem: result.problem });
  }
  return { session: { ...session, answers }, applied, refused };
}

export type TurnInput = { language: LanguageCode; says: string | null; editedFields: readonly string[] };

/** One turn: the person said something, the agent records it and asks the next question. */
export async function interviewTurn(
  before: InterviewSession,
  input: TurnInput,
  signal: AbortSignal,
  onEvent: (event: InterviewEvent) => void,
): Promise<{ session: InterviewSession; reply: InterviewReply; usage: UsageRecord[] }> {
  if (before.personMessages.length >= MAX_MESSAGES) throw new AppError("session_expired");

  // Work on a copy. If the turn fails, the browser still holds the last good session.
  const session: InterviewSession = {
    ...before,
    personMessages: input.says === null ? before.personMessages : [...before.personMessages, input.says],
    // Earlier entries are never edited: the API checks that the model's thinking still
    // belongs to exactly this conversation.
    transcript: [...before.transcript, { role: "user", content: turnText(before, input) }],
  };
  const usage: UsageRecord[] = [];
  let discarded = 0;
  let nudged = 0;

  for (let step = 0; step < MAX_STEPS; step++) {
    const message = await callAgent(session, signal, usage);

    if (message.stop_reason === "refusal") throw new AppError("declined");

    if (message.stop_reason === "tool_use") {
      session.transcript.push({ role: "assistant", content: message.content });
      const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
      for (const block of message.content) {
        if (block.type === "tool_use") results.push(runTool(session, block, onEvent));
      }
      session.transcript.push({ role: "user", content: results });
      continue;
    }

    if (message.stop_reason !== "end_turn") {
      // Cut off or off-schema: throw the answer away and ask again, once.
      if (discarded++ > 0) throw new AppError("malformed_output");
      continue;
    }

    session.transcript.push({ role: "assistant", content: message.content });
    const parsed = parseAnswer(message, InterviewReplySchema);
    const nudge = parsed.ok ? unfinished(session, parsed.value) : { app_event: "invalid_reply", problems: parsed.problems };
    if (nudge && nudged++ === 0) {
      session.transcript.push({ role: "user", content: JSON.stringify(nudge) });
      continue;
    }
    if (!parsed.ok) throw new AppError("malformed_output");
    return { session, reply: tidyReply(session, parsed.value), usage };
  }
  throw new AppError("unexpected", "The assistant did not finish its turn.");
}

function turnText(session: InterviewSession, input: TurnInput): string {
  const lines: object[] = [];
  if (session.transcript.length === 0) {
    lines.push({ app_event: "start", language: LANGUAGES[input.language].prompt });
  }
  if (input.editedFields.length) lines.push({ app_event: "person_edited_on_screen", field_ids: input.editedFields });
  if (input.says !== null) lines.push({ person_says: input.says });
  if (lines.length === 0) lines.push({ app_event: "continue" });
  // JSON keeps the person's words visibly apart from the app's own events.
  return lines.map((line) => JSON.stringify(line)).join("\n");
}

async function callAgent(session: InterviewSession, signal: AbortSignal, usage: UsageRecord[]) {
  countModelCall();
  const started = Date.now();
  try {
    const message = await getClient().beta.messages.create(
      {
        ...FALLBACK,
        model: HELPER_MODEL,
        max_tokens: 6_000,
        system: [{ type: "text", text: INTERVIEW_SYSTEM, cache_control: { type: "ephemeral" } }],
        tools: TOOLS,
        messages: session.transcript,
        output_config: { effort: "low", format: schemaFormat(InterviewReplySchema) },
        cache_control: { type: "ephemeral" },
      },
      { signal },
    );
    const records = usageFrom("interview", message, Date.now() - started);
    logUsage(records);
    usage.push(...records);
    return message;
  } catch (error) {
    throw toAppError(error);
  }
}

/** The app decides when the form is done, not the model. */
function unfinished(session: InterviewSession, reply: InterviewReply): object | null {
  if (reply.stage !== "done") return null;
  const { openRequired, openOptional, problems } = validateForm(session.form, session.answers);
  const open = [...openRequired, ...openOptional].map((f) => f.id);
  if (open.length === 0 && problems.length === 0) return null;
  return { app_event: "not_finished", still_open: open.slice(0, 20), problems };
}

function tidyReply(session: InterviewSession, reply: InterviewReply): InterviewReply {
  const known = session.form.fields.some((f) => f.id === reply.field_id);
  const stillOpen = openFields(session.form, session.answers).length > 0;
  return {
    message: reply.message.trim(),
    field_id: known ? reply.field_id : null,
    quick_replies: reply.quick_replies
      .map((q) => q.trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 6),
    stage: reply.stage === "done" && stillOpen ? "asking" : reply.stage,
  };
}

function runTool(
  session: InterviewSession,
  call: Anthropic.Beta.Messages.BetaToolUseBlock,
  onEvent: (event: InterviewEvent) => void,
): Anthropic.Beta.Messages.BetaToolResultBlockParam {
  const answer = (value: object, isError = false): Anthropic.Beta.Messages.BetaToolResultBlockParam => ({
    type: "tool_result",
    tool_use_id: call.id,
    content: JSON.stringify(value),
    ...(isError ? { is_error: true } : {}),
  });

  switch (call.name) {
    case "listMissing": {
      const open = openFields(session.form, session.answers);
      return answer({
        form_title: session.form.title,
        issued_by: session.form.issuer,
        form_language: session.form.language,
        open_count: open.length,
        open_fields: open.map((f) => describeField(f, session.answers)),
      });
    }
    case "getField": {
      const input = FieldIdInput.safeParse(call.input);
      const field = input.success ? session.form.fields.find((f) => f.id === input.data.field_id) : undefined;
      return field
        ? answer(describeField(field, session.answers))
        : answer({ problem: "There is no field with that id. Call listMissing to see the ids." }, true);
    }
    case "setField": {
      const input = SetFieldInputSchema.safeParse(call.input);
      if (!input.success) return answer({ problem: "The input does not match the tool's schema." }, true);
      const result = setField(session.form, session.answers, session.personMessages, input.data);
      if (!result.ok) {
        onEvent({ type: "rejected", fieldId: input.data.field_id, code: result.code });
        return answer({ saved: false, reason: result.code, problem: result.problem }, true);
      }
      session.answers = result.answers;
      onEvent({ type: "saved", fieldId: input.data.field_id, answer: result.answer });
      const open = openFields(session.form, session.answers);
      return answer({
        saved: true,
        value: result.answer.value,
        ...(result.note ? { note: result.note } : {}),
        open_count: open.length,
        next_open: open.slice(0, NEXT_SHOWN).map((f) => describeField(f, session.answers)),
      });
    }
    case "validateForm": {
      const report = validateForm(session.form, session.answers);
      return answer({
        problems: report.problems,
        open_required: report.openRequired.map((f) => f.id),
        open_optional: report.openOptional.map((f) => f.id),
        required_but_skipped: report.requiredLeftBlank.map((f) => f.id),
      });
    }
    default:
      return answer({ problem: `There is no tool called ${call.name}.` }, true);
  }
}
