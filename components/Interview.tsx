"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { PageDraft } from "@/lib/client/pages";
import { isSuspicious } from "@/lib/form/fine-print";
import { displayValue, maskNumbersInText } from "@/lib/form/mask";
import type { Answers, Explanation, FinePrint, FormDoc } from "@/lib/form/schema";
import { namesOf, partsToName } from "@/lib/form/names";
import { progress } from "@/lib/form/state";
import { textForPaper } from "@/lib/form/values";
import { LANGUAGES } from "@/lib/i18n/languages";
import { AS_TYPED, ErrorNote, gently, goOnFrom, type ScreenProps } from "./common";
import { ScamWarning } from "./FinePrint";
import { QuestionIcon, SendIcon } from "./icons";
import { Listen } from "./Listen";
import { PagePaper } from "./PagePaper";
import type { useInterview } from "./useInterview";

/** One question at a time, next to the place on the paper where the answer goes. */
export function Interview({
  t,
  language,
  form,
  pages,
  answers,
  explanations,
  finePrint,
  isFree,
  talk,
  onFinish,
}: ScreenProps & {
  form: FormDoc;
  pages: PageDraft[];
  answers: Answers;
  explanations: Record<string, Explanation>;
  finePrint: FinePrint;
  isFree: boolean;
  talk: ReturnType<typeof useInterview>;
  onFinish: () => void;
}) {
  const { reply, said, saved, busy, slow, error } = talk;
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const field = form.fields.find((f) => f.id === reply?.field_id) ?? null;
  const lastSaved = form.fields.find((f) => f.id === saved.at(-1)) ?? null;
  const shown = (busy ? (lastSaved ?? field) : field) ?? form.fields[0];
  const part = shown && partsToName(form.fields).get(shown.id);
  const nameOf = namesOf(form.fields);
  const page = pages[(shown?.page ?? 1) - 1] ?? pages[0]!;
  const { done, total } = progress(form, answers);
  const finished = reply?.stage === "done" && !busy;
  // What comes after the last question is the same for everybody, so the app says it. The agent once told somebody to sign on the screen.
  // And nobody should print and sign a form that may be a scam.
  const says = finished ? t(isSuspicious(form, finePrint) ? "finishTitleOpen" : "finishHelp") : reply?.message;

  // Put the cursor in the box. On a phone that would open the keyboard over the question, so
  // there the page goes back to the top instead, where the paper and the new question are.
  // In the same moment as the question, because a little later somebody could be typing already.
  useLayoutEffect(() => {
    if (busy) return;
    if (window.matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
    else {
      window.scrollTo({ top: 0, behavior: gently() });
      const question = document.querySelector<HTMLElement>(".question");
      if (question) goOnFrom(question);
    }
  }, [busy, reply]);

  const send = (message: string) => {
    const trimmed = message.trim();
    if (!trimmed || busy) return;
    setText("");
    talk.say(trimmed.slice(0, 2000));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(text);
  };

  return (
    <main className="screen interview">
      <ScamWarning t={t} language={language} form={form} finePrint={finePrint} />
      <div className="interview-paper">
        <PagePaper
          page={page}
          number={shown?.page ?? 1}
          form={form}
          answers={answers}
          focusId={shown?.id ?? null}
          follow
          label={t("onYourForm", { n: shown?.page ?? 1 })}
        />
        {shown && (
          <p className="caption">
            {t("onYourForm", { n: shown.page })}:{" "}
            {part && (
              <span lang={form.language} dir="auto">
                {part}:{" "}
              </span>
            )}
            <b lang={form.language} dir="auto">
              {shown.label}
            </b>
          </p>
        )}
      </div>

      <div className="interview-talk">
        <div
          className="progress"
          role="progressbar"
          aria-label={t("answeredCount", { done, total })}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>
        <p className="progress-text">{t("answeredCount", { done, total })}</p>

        {said && (
          <div className="slip">
            <small>{t("youSaid")}</small>
            <q lang={language} dir="auto">
              {field?.type === "phone" ? said : maskNumbersInText(said)}
            </q>
            {saved.map((id) => {
              const savedField = form.fields.find((f) => f.id === id);
              const answer = answers[id];
              if (!savedField || !answer) return null;
              return (
                <p key={id} className="slip-line">
                  <span lang={form.language} dir="auto">
                    {nameOf(savedField)}
                  </span>
                  <b dir="auto">
                    {answer.status === "answered"
                      ? displayValue(savedField, textForPaper(savedField, answer.value, form.language))
                      : answer.status === "skipped"
                        ? t("stillBlank")
                        : t("doesNotApply")}
                  </b>
                </p>
              );
            })}
          </div>
        )}

        <div aria-live="polite">
          {busy ? (
            <p className="working">{t(slow ? "busyNow" : "nextQuestion")}</p>
          ) : (
            says && (
              <h1 className="question" lang={language} dir={LANGUAGES[language].dir} data-field={field?.id}>
                {says}
              </h1>
            )
          )}
        </div>
        {!busy && says && <Listen t={t} language={language} text={says} withLabel />}

        {error && (
          <ErrorNote error={error} language={language}>
            <button type="button" className="button button--small" onClick={talk.retry}>
              {t("tryAgain")}
            </button>
          </ErrorNote>
        )}

        {finished ? (
          <button type="button" className="button button--main button--wide" onClick={onFinish}>
            {t("checkMyAnswers")}
          </button>
        ) : (
          reply &&
          !busy && (
            <>
              {reply.quick_replies.length > 0 && (
                <div className="quick" lang={language} dir={LANGUAGES[language].dir}>
                  {reply.quick_replies.map(({ text: answer, printed }) => (
                    <button key={answer} type="button" className="button" onClick={() => send(answer)}>
                      {answer}
                      {printed && printed !== answer && (
                        <small lang={form.language} dir="auto">
                          {printed}
                        </small>
                      )}
                    </button>
                  ))}
                </div>
              )}
              <form className="answer" onSubmit={submit}>
                <label htmlFor="answer">{t("yourAnswer")}</label>
                <textarea
                  id="answer"
                  ref={input}
                  rows={1}
                  value={text}
                  maxLength={2000}
                  dir="auto"
                  {...AS_TYPED}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
                  }}
                />
                <button type="submit" className="button button--main" disabled={!text.trim()}>
                  {t("send")}
                  <SendIcon />
                </button>
              </form>
              <div className="row row--quiet">
                <button type="button" className="button button--small" onClick={() => send(t("dontKnow"))}>
                  {t("dontKnow")}
                </button>
                <button type="button" className="button button--small" onClick={() => send(t("skipThis"))}>
                  {t("skipThis")}
                </button>
              </div>
              {isFree && <p className="free-answers">{t("freeAnswers")}</p>}
              {field && (
                <Meaning key={field.id} t={t} language={language} explanation={explanations[field.id]} />
              )}
            </>
          )
        )}

        {!finished && (
          <button type="button" className="link link--start link--last" onClick={onFinish}>
            {t("stopHere")}
          </button>
        )}
      </div>
    </main>
  );
}

/** The explanation in both languages, so that a helper who speaks only one can follow too. */
function Meaning({ t, language, explanation }: ScreenProps & { explanation: Explanation | undefined }) {
  return (
    <details className="meaning">
      <summary>
        <QuestionIcon />
        {t("whatDoesItMean")}
      </summary>
      {explanation ? (
        <>
          {language !== "en" && (
            <p lang={language} dir={LANGUAGES[language].dir}>
              {explanation.translated} <Listen t={t} language={language} text={explanation.translated} />
            </p>
          )}
          <p lang="en" dir="ltr">
            {explanation.english} {language === "en" && <Listen t={t} language={language} text={explanation.english} />}
          </p>
        </>
      ) : (
        <p>{t("noExplanation")}</p>
      )}
    </details>
  );
}
