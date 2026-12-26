import "server-only";
import type { Interactions } from "@google/genai";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { findOption } from "@/lib/form/compare";
import { InterviewReplySchema, type Answer, type FormDoc, type InterviewReply } from "@/lib/form/schema";
import { askable, describeField, doubtAboutName, editField, handsOff, openFields, seedAnswers, setField, validateForm } from "@/lib/form/state";
import { LANGUAGES, type LanguageCode } from "@/lib/i18n/languages";
import type { InterviewSession } from "@/lib/server/session";
import type { UsageRecord } from "./models";
import { INTERVIEW_SYSTEM } from "./prompts";
import { ask, parseAnswer, says, setupOf, type Question } from "./run";

/** Component C. The agent talks; these four tools are the only way it can touch the form. */
const TOOLS: (Interactions.Tool & { type: "function"; name: string })[] = [
  {
    type: "function",
    name: "listMissing",
    description:
      "Lists the fields that are still open, in full and in the order they appear on the form. Call it whenever you are not sure what is left.",
  },
  {
    type: "function",
    name: "getField",
    description:
      "Returns everything known about one field: printed label, options, printed help and current value. listMissing and setField already show open fields in full, so you only need this for another field, such as one the person asks about.",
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
      "Records what the person said. This is the only way to put anything on the form. Give one entry for each field their words answer. The app rejects an answer whose user_quote is not something the person wrote, a value that does not fit the field, a skip or a plain yes or no for a question you have not asked, and any signature or agreement. The result lists the next open fields in full.",
    parameters: {
      type: "object",
      properties: {
        answers: {
          type: "array",
          items: {
            type: "object",
            properties: {
              field_id: { type: "string", description: "The id of the field" },
              action: {
                type: "string",
                enum: ["answer", "skip", "not_applicable"],
                description:
                  "answer: record value. skip: you asked, and the person does not know or does not want to say. not_applicable: the question cannot apply to them.",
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
      },
      required: ["answers"],
    },
  },
  {
    type: "function",
    name: "validateForm",
    description:
      "Checks the whole form for contradictions, impossible dates and required fields that are still open. Call it only when no field is open any more.",
  },
];

const THINKING = "low";
/** For the eval, which stores whole conversations. */
export const INTERVIEW_SETUP = JSON.stringify([setupOf(INTERVIEW_SYSTEM, InterviewReplySchema, THINKING), TOOLS]);

const FieldIdInput = z.object({ field_id: z.string() });
const SetFieldInputSchema = z.object({
  answers: z
    .array(
      z.object({
        field_id: z.string(),
        action: z.enum(["answer", "skip", "not_applicable"]),
        value: z.string(),
        user_quote: z.string(),
      }),
    )
    .min(1)
    .max(60),
});

const MAX_STEPS = 12;
const MAX_NUDGES = 2;
/** How often the agent may correct what it recorded in one turn. */
const MAX_CORRECTIONS = 2;
const NEXT_SHOWN = 4;
const MAX_MESSAGES = 200;

export type InterviewEvent =
  | { type: "saved"; fieldId: string; answer: Answer }
  | { type: "rejected"; fieldId: string; code: string };

export type Edit = { fieldId: string; value: string | null };

export function startSession(form: FormDoc, now = Date.now()): InterviewSession {
  return { v: 2, form, answers: seedAnswers(form), personMessages: [], asked: [], transcript: [], issuedAt: now };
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
  let corrections = 0;
  let hasWritten = false;
  let next = toolsAfterMessage(session);
  const said: Said = { language: input.language, used: [], answeredOtherwise: [], values: [] };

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
      toolChoice: next,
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
      said.values = calls.flatMap((call) => SetFieldInputSchema.safeParse(call.arguments).data?.answers.map((a) => a.value) ?? []);
      const results = calls.map((call) => runTool(session, said, call, onEvent));
      session.transcript.push(...results.map((r) => r.step));
      hasWritten ||= calls.some((c) => c.name === "setField");
      const isComplete = openFields(session.form, session.answers).length === 0;
      const has = (followUp: FollowUp) => results.some((r) => r.followUp === followUp);
      if ((has("again") || has("correct")) && corrections++ < MAX_CORRECTIONS) next = only(has("again") ? "any" : "validated", "setField");
      else if (isComplete && !calls.some((c) => c.name === "validateForm")) next = only("any", "validateForm");
      // It only looked something up. What the person said still has to be written down.
      else if (input.says !== null && !hasWritten) next = only("validated", "setField");
      else next = "none";
      continue;
    }

    const parsed = parseAnswer(answer.text, InterviewReplySchema);
    const nudge = parsed.ok ? objection(session, parsed.value) : { app_event: "invalid_reply", problems: parsed.problems };
    if (nudge && nudged++ < MAX_NUDGES) {
      session.transcript.push(says(JSON.stringify(nudge)));
      next = toolsAfterMessage(session);
      continue;
    }
    if (!parsed.ok) throw new AppError("malformed_output");
    const reply = tidyReply(session, parsed.value);
    session.asked = [...new Set([...session.asked, ...(reply.field_id ? [reply.field_id] : []), ...reply.also_asks])];
    return { session, reply, usage };
  }
  throw new AppError("unexpected", "The assistant did not finish its turn.");
}

/**
 * The app decides at each step what the agent may do. Left to itself, a small model opens with a
 * question that is not on the form, looks up what it has just been shown, or records the same
 * answer again and again. A normal turn is two calls: write down what was said, then reply.
 */
type ToolChoice = NonNullable<Question["toolChoice"]>;
const only = (mode: "any" | "validated", ...tools: string[]): ToolChoice => ({ allowed_tools: { mode, tools } });
const toolsAfterMessage = ({ transcript }: InterviewSession): ToolChoice =>
  transcript.length === 1 ? only("any", "listMissing") : only("validated", ...TOOLS.map((t) => t.name));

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

/** The app decides what may be asked and when the form is done, not the model. */
function objection(session: InterviewSession, reply: InterviewReply): object | null {
  if (reply.stage !== "done") {
    const field = session.form.fields.find((f) => f.id === reply.field_id);
    if (field && handsOff(field) === null) return null;
    const problem = field
      ? "The person does this one by hand, so do not ask about it."
      : "field_id has to be the id of the field your question is about. Ask only what the form asks.";
    return { app_event: "wrong_question", problem: `${problem} Call listMissing to see what is open.` };
  }
  const { openRequired, openOptional, problems } = validateForm(session.form, session.answers);
  const open = [...openRequired, ...openOptional].map((f) => f.id);
  if (open.length === 0 && problems.length === 0) return null;
  return { app_event: "not_finished", still_open: open.slice(0, 20), problems };
}

function tidyReply(session: InterviewSession, reply: InterviewReply): InterviewReply {
  const askableIds = new Set(askable(session.form).map((f) => f.id));
  const options = session.form.fields.find((f) => f.id === reply.field_id)?.options.map((o) => o.label) ?? [];
  const stillOpen = openFields(session.form, session.answers).length > 0;
  return {
    message: reply.message.trim(),
    field_id: reply.field_id !== null && askableIds.has(reply.field_id) ? reply.field_id : null,
    also_asks: reply.also_asks.filter((id) => id !== reply.field_id && askableIds.has(id)),
    quick_replies: reply.quick_replies
      .map(({ text, printed }) => ({ text: text.trim().slice(0, 120), printed: options[findOption(options, printed ?? "")] ?? null }))
      .filter((q) => q.text)
      .slice(0, 6),
    stage: reply.stage === "done" && stillOpen ? "asking" : reply.stage,
  };
}

/**
 * The person's language, which of their words this turn has already used, what they answered in a way the form cannot take,
 * and what the agent wants to write down in this step.
 */
type Said = { language: LanguageCode; used: string[]; answeredOtherwise: string[]; values: string[] };

type Outcome = { field_id: string; saved: boolean; value?: string; note?: string; reason?: string; problem?: string };

/** After a tool call: record a doubtful value once more, or correct what was refused, or ask the person. */
type FollowUp = "again" | "correct" | null;

function runTool(
  session: InterviewSession,
  said: Said,
  call: Interactions.FunctionCallStep,
  onEvent: (event: InterviewEvent) => void,
): { step: Interactions.FunctionResultStep; followUp: FollowUp } {
  const answer = (value: object, isError = false, followUp: FollowUp = isError ? "correct" : null) => ({
    followUp,
    step: {
      type: "function_result" as const,
      call_id: call.id,
      name: call.name,
      result: [{ type: "text" as const, text: JSON.stringify(value) }],
      ...(isError ? { is_error: true } : {}),
    },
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
      let followUp: FollowUp = null;
      // Answers first, so that what is left out can be compared with what was said.
      const entries = [...input.data.answers].sort((a, b) => Number(b.action === "answer") - Number(a.action === "answer"));
      const before = session.answers;
      const results = entries.map((entry): Outcome => {
        const result = setField(session.form, session.answers, { ...session, ...said }, entry);
        if (!result.ok) {
          followUp ??= "correct";
          if (["wrong_alphabet", "wrong_language", "wrong_date"].includes(result.code)) {
            said.answeredOtherwise.push(entry.field_id);
            session.refused = [...(session.refused ?? []), { fieldId: entry.field_id, words: entry.user_quote }];
          }
          onEvent({ type: "rejected", fieldId: entry.field_id, code: result.code });
          return { field_id: entry.field_id, saved: false, reason: result.code, problem: result.problem };
        }
        if (result.lookAgain) followUp = "again";
        session.answers = result.answers;
        if (entry.action === "answer") said.used.push(entry.user_quote);
        onEvent({ type: "saved", fieldId: entry.field_id, answer: result.answer });
        return { field_id: entry.field_id, saved: true, value: result.answer.value, ...(result.note ? { note: result.note } : {}) };
      });
      // Only now, because the rest of a name can stand in the next answer.
      for (const outcome of results) {
        const note = outcome.saved && doubtAboutName(session.form, before, session.answers, outcome.field_id, session.personMessages, said.values);
        if (!note) continue;
        outcome.note ??= note;
        followUp = "again";
      }
      const open = openFields(session.form, session.answers);
      return answer(
        { results, open_count: open.length, next_open: open.slice(0, NEXT_SHOWN).map((f) => describeField(f, session.answers)) },
        results.every((r) => !r.saved),
        followUp,
      );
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
