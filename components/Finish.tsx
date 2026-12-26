"use client";

import { useEffect, useState, type FormEvent } from "react";
import { downloadFilledForm, prepareDownload } from "@/lib/client/download";
import type { PageDraft } from "@/lib/client/pages";
import { asAppError } from "@/lib/client/reader";
import { totalPaidPrice, type UsageRecord } from "@/lib/ai/models";
import type { AppError } from "@/lib/errors";
import { isIdLike, maskNumbersInText, maskValue } from "@/lib/form/mask";
import { isSuspicious, sortFlags } from "@/lib/form/fine-print";
import { namesOf } from "@/lib/form/names";
import type { Answer, Answers, Explanation, FinePrint, FormDoc, FormField } from "@/lib/form/schema";
import { handsOff, isOnPaper, isTaken, validateForm } from "@/lib/form/state";
import { chosenOptions, MANY, textForPaper } from "@/lib/form/values";
import { AS_TYPED, ErrorNote, type ScreenProps } from "./common";
import { Reasons, Reminders, ScamWarning, ScanNote, type ScanState } from "./FinePrint";
import { DownloadIcon, HandIcon } from "./icons";
import { PagePaper } from "./PagePaper";

/** Three sheets: the form, your words, and what only you can do. Then the download. */
export function Finish({
  t,
  language,
  form,
  pages,
  answers,
  explanations,
  finePrint,
  scan,
  usage,
  isFree,
  onEdit,
  onBack,
}: ScreenProps & {
  form: FormDoc;
  pages: PageDraft[];
  answers: Answers;
  explanations: Record<string, Explanation>;
  finePrint: FinePrint;
  scan: ScanState;
  usage: UsageRecord[];
  isFree: boolean;
  onEdit: (fieldId: string, value: string | null) => boolean;
  onBack: () => void;
}) {
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [notPlaced, setNotPlaced] = useState<ReadonlySet<string>>(new Set());
  const report = validateForm(form, answers);
  const complete = report.openRequired.length + report.openOptional.length === 0;
  const scanOpen = scan.waiting || scan.failed.length > 0;
  const { byField, loose } = sortFlags(form, finePrint);
  const nameOf = namesOf(form.fields);
  /** Then nobody is told to print and sign the form, or to ask the office. */
  const isSuspect = isSuspicious(form, finePrint);

  useEffect(() => {
    prepareDownload().catch(() => {}); // Only a head start. The button tries again and says what is wrong.
  }, []);

  const download = async () => {
    setMaking(true);
    setError(null);
    try {
      const result = await downloadFilledForm({ pages, form, answers, explanations, finePrint, scanFailed: scanOpen, language });
      setNotPlaced(new Set(result.notPlaced));
    } catch (e) {
      setError(asAppError(e));
    } finally {
      setMaking(false);
    }
  };

  return (
    <main className="screen finish">
      <div className="finish-head">
        <h1>{complete && !isSuspect ? t("finishTitle") : t("finishTitleOpen")}</h1>
        {!isSuspect && <p className="lead">{t("finishHelp")}</p>}
        <ScamWarning t={t} language={language} form={form} finePrint={finePrint} />
        <div className="row">
          <button type="button" className="button button--main" disabled={making} onClick={() => void download()}>
            <DownloadIcon />
            {making ? t("makingPdf") : t("download")}
          </button>
          <button type="button" className="button" onClick={onBack}>
            {t("backToQuestions")}
          </button>
        </div>
        <p className="small-print">{t("notSent")}</p>
        {error && <ErrorNote error={error} language={language} />}
      </div>

      <div className="finish-sheets">
        <div className="finish-papers" role="region" aria-label={form.title ?? t("whiteTitle")} tabIndex={0}>
          {pages.map((page, i) => (
            <PagePaper
              key={page.id}
              page={page}
              number={i + 1}
              form={form}
              answers={answers}
              label={t("page", { n: i + 1 })}
            />
          ))}
        </div>

        <div>
          {(report.forThePerson.length + loose.length > 0 || scanOpen) && (
            <section className="copy copy--pink">
              <h2>
                <HandIcon />
                {t("onlyYou")}
              </h2>
              {!isSuspect && <p>{t("onlyYouIntro")}</p>}
              <ul className="todo">
                {report.forThePerson.map((field) => (
                  <li key={field.id}>
                    <b lang={form.language} dir="auto">
                      {nameOf(field)}
                    </b>
                    <Reasons t={t} language={language} flags={byField.get(field.id) ?? []} />
                    <span>
                      {[
                        { signature: !isSuspect && t("signHere"), consent: t("agreeHere"), secret: t("secretHere"), someone_else: null }[
                          handsOff(field)!
                        ],
                        t("page", { n: field.page }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </li>
                ))}
                {loose.map((flag) => (
                  <li key={`${flag.page} ${flag.kind} ${flag.quote}`}>
                    <q lang={form.language} dir="auto">
                      {flag.quote}
                    </q>
                    <Reasons t={t} language={language} flags={[flag]} />
                    <span>{t("page", { n: flag.page })}</span>
                  </li>
                ))}
              </ul>
              <ScanNote t={t} scan={scan} isSuspect={isSuspect} />
            </section>
          )}

          <Reminders t={t} language={language} formLanguage={form.language} finePrint={finePrint} />

          {report.forSomeoneElse.length > 0 && (
            <section className="copy copy--white">
              <h2>{t("someoneElse")}</h2>
              <p>{t("someoneElseIntro")}</p>
              <ul className="parts" lang={form.language} dir="auto">
                {[...new Set(report.forSomeoneElse.map((f) => f.section ?? f.label))].map((part) => (
                  <li key={part}>{part}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="copy copy--canary">
            <h2>{t("yourAnswers")}</h2>
            <ul className="answers">
              {form.fields
                .filter((f) => handsOff(f) === null)
                .map((field) => (
                  <AnswerRow
                    key={field.id}
                    t={t}
                    language={language}
                    form={form}
                    field={field}
                    name={nameOf(field)}
                    answer={answers[field.id]}
                    byHand={notPlaced.has(field.id)}
                    onSave={(value) => onEdit(field.id, value)}
                  />
                ))}
            </ul>
          </section>

          <Costs t={t} usage={usage} isFree={isFree} />
        </div>
      </div>
    </main>
  );
}

function AnswerRow({
  t,
  language,
  form,
  field,
  name,
  answer,
  byHand,
  onSave,
}: ScreenProps & {
  form: FormDoc;
  field: FormField;
  name: string;
  answer: Answer | undefined;
  byHand: boolean;
  onSave: (value: string | null) => boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const written = answer?.status === "answered" ? textForPaper(field, answer.value, form.language) : null;
  const secret = written !== null && isIdLike(field, written);
  const note =
    written === null
      ? null
      : answer?.status === "answered" && answer.via !== "on_form" && isTaken(field) && !isOnPaper(field, answer)
        ? t("alreadyTaken")
        : byHand
          ? t("writeByHand")
          : answer?.respelled
            ? t("checkSpelling")
            : answer?.via === "on_form"
              ? t("alreadyOnForm")
              : null;

  return (
    <li>
      <p className="answer-label" lang={form.language} dir="auto">
        {name}
      </p>
      {editing ? (
        <Editor
          t={t}
          field={field}
          name={name}
          value={answer?.status === "answered" ? answer.value : ""}
          onCancel={() => setEditing(false)}
          onSave={(value) => {
            const fits = onSave(value);
            if (fits) setEditing(false);
            return fits;
          }}
        />
      ) : (
        <>
          <div className="answer-line">
            <p className={written === null ? "answer-value is-blank" : "answer-value"} dir="auto">
              {written === null
                ? answer?.status === "not_applicable"
                  ? t("doesNotApply")
                  : t("stillBlank")
                : secret && !revealed
                  ? maskValue(written)
                  : written}
            </p>
            {secret && (
              <button type="button" className="link" onClick={() => setRevealed((r) => !r)}>
                {revealed ? t("hide") : t("show")}
              </button>
            )}
            {answer?.via !== "on_form" && (
              <button type="button" className="link" onClick={() => setEditing(true)}>
                {t("change")}
                <span className="visually-hidden">: {name}</span>
              </button>
            )}
          </div>
          {answer?.quote && (
            <p className="answer-quote">
              {t("youSaid")}:{" "}
              <q lang={language} dir="auto">
                {secret && !revealed ? maskNumbersInText(answer.quote) : answer.quote}
              </q>
            </p>
          )}
          {note && <p className="answer-note">{note}</p>}
        </>
      )}
    </li>
  );
}

/** The right kind of input for each kind of question. */
function Editor({
  t,
  field,
  name,
  value,
  onSave,
  onCancel,
}: {
  t: ScreenProps["t"];
  field: FormField;
  name: string;
  value: string;
  onSave: (value: string | null) => boolean;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(value);
  const [refused, setRefused] = useState(false);
  const save = (next: string | null) => setRefused(!onSave(next));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(draft);
  };
  const id = `edit-${field.id}`;
  const ticked = chosenOptions(field, draft);
  // After "May 2020", the day is still missing. If the form has room for one, the calendar asks for it.
  const isWhole = /^(\d{4}-\d{2}-\d{2})?$/.test(draft);
  const hasCalendar = field.type === "date" && (isWhole || textForPaper(field, "2001-11-23", "en").includes("23"));

  return (
    <form className="editor" onSubmit={submit}>
      {field.type === "choice_one" || field.type === "choice_many" || field.type === "checkbox" ? (
        <fieldset>
          <legend className="visually-hidden">{name}</legend>
          {(field.type === "checkbox"
            ? [
                { value: "yes", label: t("yes") },
                { value: "no", label: t("no") },
              ]
            : field.options.map((o) => ({ value: o.label, label: o.label }))
          ).map((option) => {
            const many = field.type === "choice_many";
            const checked = many ? ticked.includes(option.value) : draft === option.value;
            return (
              <label key={option.value} dir="auto">
                <input
                  type={many ? "checkbox" : "radio"}
                  name={id}
                  checked={checked}
                  onChange={() =>
                    setDraft(
                      many
                        ? field.options
                            .map((o) => o.label)
                            .filter((l) => (l === option.value ? !checked : ticked.includes(l)))
                            .join(MANY)
                        : option.value,
                    )
                  }
                />
                {option.label}
              </label>
            );
          })}
        </fieldset>
      ) : field.type === "long_text" || field.type === "address" ? (
        <textarea aria-label={name} rows={3} value={draft} dir="auto" {...AS_TYPED} onChange={(e) => setDraft(e.target.value)} />
      ) : (
        <input
          aria-label={name}
          type={hasCalendar ? "date" : "text"}
          inputMode={field.type === "money" ? "decimal" : undefined} // A "number" can be a code with letters in it.
          value={hasCalendar && !isWhole ? "" : draft}
          dir="auto"
          {...AS_TYPED}
          onChange={(e) => setDraft(e.target.value)}
        />
      )}
      {refused && (
        <p className="answer-note" role="alert">
          {t("badValue")}
        </p>
      )}
      <div className="row">
        <button type="submit" className="button button--small button--main">
          {t("save")}
        </button>
        <button type="button" className="button button--small" onClick={onCancel}>
          {t("cancel")}
        </button>
        <button type="button" className="link" onClick={() => save(null)}>
          {t("leaveBlank")}
        </button>
      </div>
    </form>
  );
}

function Costs({ t, usage, isFree }: { t: ScreenProps["t"]; usage: UsageRecord[]; isFree: boolean }) {
  if (usage.length === 0) return null;
  const fresh = usage.filter((u) => !u.fromCache);
  const sum = totalPaidPrice(fresh);
  const price = sum === null ? t("costUnknown") : `US$\u00a0${sum.toFixed(3)}`;
  const seconds = fresh.reduce((sum, u) => sum + u.milliseconds, 0) / 1000;
  return (
    <details className="costs">
      <summary>{t("timeAndCost")}</summary>
      <dl>
        <dt>{t("callsMade")}</dt>
        <dd>
          {fresh.length}
          {fresh.length < usage.length && ` (+${usage.length - fresh.length} ${t("fromCache")})`}
        </dd>
        <dt>{t("timeWorking")}</dt>
        <dd>
          <bdi>{seconds.toFixed(1)} s</bdi>
        </dd>
        <dt>{t("costTotal")}</dt>
        <dd>{isFree && sum !== null ? t("costFree", { price }) : price}</dd>
      </dl>
    </details>
  );
}
