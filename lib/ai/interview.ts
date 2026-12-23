import "server-only";
import type { Interactions } from "@google/genai";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { InterviewReplySchema, type Answer, type FormDoc, type InterviewReply } from "@/lib/form/schema";
import { describeField, editField, openFields, seedAnswers, setField, validateForm } from "@/lib/form/state";
import { LANGUAGES, type LanguageCode } from "@/lib/i18n/languages";
import type { InterviewSession } from "@/lib/server/session";
import type { UsageRecord } from "./models";
import { INTERVIEW_SYSTEM } from "./prompts";
import { ask, parseAnswer, says, setupOf } from "./run";

/** Component C. The agent talks; these four tools are the only way it can touch the form. */
const TOOLS: Interactions.Tool[] = [
  {
    type: "function",
    name: "listMissing",
    description:
      "Lists the fields that are still open, in the order they appear on the form. Call it at the start, and again whenever you are not sure what is left.",
  },
  {
    type: "function",
    name: "getField",
    description:
      "Returns everything known about one field: printed label, options, printed help and current value. Call it before you explain a field or ask about one you have not seen in full.",
    parameters: {
      type: "object",
      properties: { field_id: { type: "string", description: "The id of the field" } },
      required: ["field_id"],
    },
  },
  {
    type: "function",
    name: "setField",
    description:
      "Records one answer. This is the only way to put anything on the form. Call it once for each field the person's words answer. The app rejects an answer whose user_quote is not something the person wrote, a value that does not fit the field, and any signature or agreement. The result lists the next open fields.",
    parameters: {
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
    },
  },
  {
    type: "function",
    name: "validateForm",
    description:
      "Checks the whole form for contradictions, impossible dates and required fields that are still open. Call it when nothing is left to ask, before you finish.",
  },
];

const THINKING = "low";
/** For the eval, which stores whole conversations. */
export const INTERVIEW_SETUP = JSON.stringify([setupOf(INTERVIEW_SYSTEM, InterviewReplySchema, THINKING), TOOLS]);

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
  onBusy?: () => void,
): Promise<{ session: InterviewSession; reply: InterviewReply; usage: UsageRecord[] }> {
  if (before.personMessages.length >= MAX_MESSAGES) throw new AppError("session_expired");

  // Work on a copy. If the turn fails, the browser still holds the last good session.
  const session: InterviewSession = {
    ...before,
    personMessages: input.says === null ? before.personMessages : [...before.personMessages, input.says],
    // Earlier steps are never edited: a model's thoughts have to go back exactly as they came.
    transcript: [...before.transcript, says(turnText(before, input))],
  };
  const usage: UsageRecord[] = [];
  let discarded = 0;
  let nudged = 0;

  for (let step = 0; step < MAX_STEPS; step++) {
    const answer = await ask({
      role: "interviewer",
      component: "interview",
      system: INTERVIEW_SYSTEM,
      input: session.transcript,
      tools: TOOLS,
      schema: InterviewReplySchema,
      thinking: THINKING,
      maxTokens: 8_000,
      keepSteps: true,
      signal,
      onBusy,
    });
    usage.push(answer.usage);

    if (answer.cutOff) {
      // Throw the half answer away and ask again, once.
      if (discarded++ > 0) throw new AppError("malformed_output");
      continue;
    }

    session.transcript.push(...answer.steps);
    const calls = answer.steps.filter((s) => s.type === "function_call");
    if (calls.length) {
      for (const call of calls) session.transcript.push(runTool(session, call, onEvent));
      continue;
    }

    const parsed = parseAnswer(answer.text, InterviewReplySchema);
    const nudge = parsed.ok ? unfinished(session, parsed.value) : { app_event: "invalid_reply", problems: parsed.problems };
    if (nudge && nudged++ === 0) {
      session.transcript.push(says(JSON.stringify(nudge)));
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
  call: Interactions.FunctionCallStep,
  onEvent: (event: InterviewEvent) => void,
): Interactions.FunctionResultStep {
  const answer = (value: object, isError = false): Interactions.FunctionResultStep => ({
    type: "function_result",
    call_id: call.id,
    name: call.name,
    result: [{ type: "text", text: JSON.stringify(value) }],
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
      const input = FieldIdInput.safeParse(call.arguments);
      const field = input.success ? session.form.fields.find((f) => f.id === input.data.field_id) : undefined;
      return field
        ? answer(describeField(field, session.answers))
        : answer({ problem: "There is no field with that id. Call listMissing to see the ids." }, true);
    }
    case "setField": {
      const input = SetFieldInputSchema.safeParse(call.arguments);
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
