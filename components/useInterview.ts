"use client";

import { useCallback, useRef, useState } from "react";
import { interview, type Edit, type InterviewAnswer } from "@/lib/client/api";
import { asAppError } from "@/lib/client/reader";
import type { UsageRecord } from "@/lib/ai/models";
import type { AppError } from "@/lib/errors";
import type { Answers, FormDoc, InterviewReply } from "@/lib/form/schema";
import { editField } from "@/lib/form/state";
import type { LanguageCode } from "@/lib/i18n/languages";

type Request = { says: string | null; restart: boolean };

/**
 * Runs the conversation. The server keeps nothing between turns: it hands back a signed
 * session, which stays in this tab's memory and goes along with the next message.
 */
export function useInterview(options: {
  form: FormDoc | null;
  language: LanguageCode;
  answers: Answers;
  onAnswers: (change: (answers: Answers) => Answers) => void;
  onUsage: (usage: UsageRecord[]) => void;
}) {
  const { form, language, answers, onAnswers, onUsage } = options;
  const [reply, setReply] = useState<InterviewReply | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [saved, setSaved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** The AI service has no free place at the moment, so the next question takes longer. */
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const session = useRef<string | null>(null);
  /** What the server has not heard of yet. An edit stays in here until an answer shows that it has arrived. */
  const waitingEdits = useRef<Edit[]>([]);
  const lastRequest = useRef<Request>({ says: null, restart: true });
  const work = useRef<AbortController | null>(null);

  const run = useCallback(
    async (request: Request) => {
      if (!form) return;
      work.current?.abort();
      const controller = new AbortController();
      work.current = controller;
      lastRequest.current = request;
      setBusy(true);
      setSlow(false);
      setError(null);
      setSaved([]);
      setSaid(request.says);

      const starting = request.restart || session.current === null;
      const waiting = [...waitingEdits.current];
      const edits = starting ? editsFrom(answers) : waiting;
      try {
        const result: InterviewAnswer = await interview(
          starting
            ? { kind: "start", form, language, edits }
            : { kind: "turn", session: session.current!, says: request.says, language, edits },
          controller.signal,
          (event) => {
            if (event.type !== "saved") return;
            setSaved((ids) => [...ids, event.fieldId]);
            onAnswers((now) => ({ ...now, [event.fieldId]: event.answer }));
          },
          () => setSlow(true),
        );
        waitingEdits.current = waitingEdits.current.slice(waiting.length);
        session.current = result.session;
        setReply(result.reply);
        onUsage(result.usage);
        // The server's copy counts, plus anything changed on screen while it was working.
        onAnswers((now) =>
          waitingEdits.current.reduce((all, e) => applyEdit(form, all, e), keepQuotes(now, result.answers)),
        );
      } catch (e) {
        if (controller.signal.aborted) return;
        setError(asAppError(e));
      } finally {
        if (work.current === controller) setBusy(false);
      }
    },
    [form, language, answers, onAnswers, onUsage],
  );

  const begin = useCallback(() => void run({ says: null, restart: true }), [run]);
  const say = useCallback((text: string) => void run({ says: text, restart: false }), [run]);
  const retry = useCallback(() => {
    const expired = error?.code === "session_expired";
    void run(expired ? { says: null, restart: true } : lastRequest.current);
  }, [run, error]);

  /** A change made directly on screen. Returns false if the value does not fit the question. */
  const edit = useCallback(
    (fieldId: string, value: string | null): boolean => {
      if (!form) return false;
      const result = editField(form, answers, fieldId, value);
      if (!result.ok) return false;
      onAnswers((now) => ({ ...now, [fieldId]: result.answer }));
      waitingEdits.current.push({ fieldId, value });
      return true;
    },
    [form, answers, onAnswers],
  );

  /** After an edit answered the question on screen, move on without waiting for a message. */
  const goOn = useCallback(() => void run({ says: null, restart: false }), [run]);

  const reset = useCallback(() => {
    work.current?.abort();
    session.current = null;
    waitingEdits.current = [];
    lastRequest.current = { says: null, restart: true };
    setReply(null);
    setSaid(null);
    setSaved([]);
    setError(null);
    setBusy(false);
  }, []);

  return { reply, said, saved, busy, slow, error, begin, say, retry, edit, goOn, reset };
}

/** Everything already answered, so that a new conversation does not ask again. */
function editsFrom(answers: Answers): Edit[] {
  return Object.entries(answers)
    .filter(([, a]) => a.via !== "on_form")
    .map(([fieldId, a]) => ({ fieldId, value: a.status === "answered" ? a.value : null }));
}

/**
 * After a restart the server only knows the values, not the words they came from. Those
 * are still in this tab, so an answer that has not changed keeps its "You said". And what
 * does not apply was sent as a blank, but it is nothing that is still to be filled in.
 */
function keepQuotes(before: Answers, after: Answers): Answers {
  return Object.fromEntries(
    Object.entries(after).map(([id, answer]) => {
      const old = before[id];
      const sameStatus = old?.status === answer.status || (old?.status === "not_applicable" && answer.status === "skipped");
      const same = old?.via === "chat" && sameStatus && old.value === answer.value;
      return [id, same && answer.quote === null ? old : answer];
    }),
  );
}

function applyEdit(form: FormDoc, answers: Answers, { fieldId, value }: Edit): Answers {
  const result = editField(form, answers, fieldId, value);
  return result.ok ? result.answers : answers;
}
