"use client";

import { useState, type ReactNode } from "react";
import type { PageDraft } from "@/lib/client/pages";
import { displayPair, displayValue } from "@/lib/form/mask";
import { addMissed, issueOf, keepFirst, removeField, takeSecond, type IssueKind } from "@/lib/form/review";
import type { Explanation, FormDoc, FormField } from "@/lib/form/schema";
import { handsOff } from "@/lib/form/state";
import type { ScreenProps } from "./common";
import { CheckIcon, HandIcon, LookIcon } from "./icons";
import { PagePaper, type Marker } from "./PagePaper";

/** Shows every question that was found, how sure the readers are, and every disagreement. */
export function Review({
  t,
  language,
  form,
  pages,
  missed,
  decoys,
  explanations,
  onForm,
  onMissed,
  onNext,
}: ScreenProps & {
  form: FormDoc;
  pages: PageDraft[];
  missed: FormField[];
  decoys: { planted: number; caught: number };
  explanations: Record<string, Explanation>;
  onForm: (form: FormDoc) => void;
  onMissed: (missed: FormField[]) => void;
  onNext: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  /** Unreadable fields the person has looked at and wants to keep as they are. */
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());

  const numbers = new Map(form.fields.map((f, i) => [f.id, i + 1]));
  const issues = form.fields.filter((f) => issueOf(f) !== null && !seen.has(f.id));
  const issueIds = new Set(issues.map((f) => f.id));
  const others = form.fields.filter((f) => handsOff(f) === "someone_else" && !issueIds.has(f.id));
  const yours = form.fields.filter((f) => !["someone_else", null].includes(handsOff(f)) && !issueIds.has(f.id));
  const rest = form.fields.filter((f) => handsOff(f) === null && !issueIds.has(f.id));
  const unchecked = rest.filter((f) => f.check?.verdict === "not_checked");
  const agreed = rest.filter((f) => f.check?.verdict !== "not_checked");
  const toDecide = issues.length + missed.length;

  const markers = (page: number): Marker[] =>
    form.fields
      .filter((f) => f.page === page)
      .map((f) => ({
        id: f.id,
        number: numbers.get(f.id)!,
        tone: issueIds.has(f.id) || f.check?.verdict === "not_checked" ? "look" : handsOff(f) ? "you" : "agree",
      }));

  const pick = (id: string) => {
    setPicked(id);
    document.getElementById(`field-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const item = (field: FormField, children?: ReactNode) => (
    <FieldItem
      key={field.id}
      t={t}
      language={language}
      formLanguage={form.language}
      field={field}
      number={numbers.get(field.id)}
      explanation={explanations[field.id]}
      isPicked={picked === field.id}
      onPick={() => setPicked(field.id)}
    >
      {children}
    </FieldItem>
  );

  return (
    <main className="screen review">
      <div className="review-papers" role="region" aria-label={form.title ?? t("whiteTitle")} tabIndex={0}>
        {pages.map((page, i) => (
          <PagePaper
            key={page.id}
            page={page}
            number={i + 1}
            form={form}
            markers={markers(i + 1)}
            focusId={picked}
            onPick={pick}
            label={`${t("page")} ${i + 1}`}
          />
        ))}
      </div>

      <div className="review-list">
        <h1>{t("reviewTitle")}</h1>
        {form.title && (
          <p className="form-title" lang={form.language} dir="auto">
            {form.title}
          </p>
        )}
        <p className="lead">{toDecide ? t("reviewDecide") : t("reviewAllGood")}</p>

        {decoys.caught < decoys.planted && <Notice>{t("decoyWarning")}</Notice>}
        {form.textAimedAtAi.length > 0 && (
          <Notice>
            {t("aiTextFound")}
            {form.textAimedAtAi.map((text) => (
              <q key={text} lang={form.language} dir="auto">
                {text}
              </q>
            ))}
          </Notice>
        )}

        {toDecide > 0 && (
          <section>
            <h2 className="group group--look">
              <LookIcon />
              {t("lookAtThese")} ({toDecide})
            </h2>
            <ul className="fields">
              {issues.map((field) =>
                item(
                  field,
                  <Decision
                    t={t}
                    formLanguage={form.language}
                    field={field}
                    kind={issueOf(field)!}
                    onFirst={() => onForm(keepFirst(form, field.id))}
                    onSecond={() => onForm(takeSecond(form, field.id))}
                    onRemove={() => onForm(removeField(form, field.id))}
                    onLeave={() => setSeen((s) => new Set(s).add(field.id))}
                  />,
                ),
              )}
              {missed.map((field) =>
                item(
                  field,
                  <div className="decision">
                    <p>
                      <strong>{t("onlySecond")}</strong>
                    </p>
                    <div className="row">
                      <button
                        type="button"
                        className="button button--small"
                        onClick={() => {
                          onForm(addMissed(form, field));
                          onMissed(missed.filter((m) => m.id !== field.id));
                        }}
                      >
                        {t("addIt")}
                      </button>
                      <button
                        type="button"
                        className="button button--small"
                        onClick={() => onMissed(missed.filter((m) => m.id !== field.id))}
                      >
                        {t("leaveItOut")}
                      </button>
                    </div>
                  </div>,
                ),
              )}
            </ul>
          </section>
        )}

        {yours.length > 0 && (
          <section>
            <h2 className="group group--you">
              <HandIcon />
              {t("onlyYou")} ({yours.length})
            </h2>
            <p>{t("onlyYouIntro")}</p>
            <ul className="fields">{yours.map((field) => item(field))}</ul>
          </section>
        )}

        {others.length > 0 && (
          <details className="fields-more">
            <summary className="group">
              {t("someoneElse")} ({others.length})
            </summary>
            <p>{t("someoneElseIntro")}</p>
            <ul className="fields">{others.map((field) => item(field))}</ul>
          </details>
        )}

        {unchecked.length > 0 && (
          <details className="fields-more" open={agreed.length === 0}>
            <summary className="group group--look">
              <LookIcon />
              {t("notChecked")} ({unchecked.length})
            </summary>
            <ul className="fields">{unchecked.map((field) => item(field))}</ul>
          </details>
        )}

        {agreed.length > 0 && (
          <details className="fields-more" open={toDecide === 0}>
            <summary className="group group--agree">
              <CheckIcon />
              {t("readersAgree")} ({agreed.length})
            </summary>
            <ul className="fields">{agreed.map((field) => item(field))}</ul>
          </details>
        )}

        <div className="next">
          <button type="button" className="button button--main button--wide" onClick={onNext}>
            {t("startQuestions")}
          </button>
        </div>
      </div>
    </main>
  );
}

const Notice = ({ children }: { children: ReactNode }) => (
  <div className="notice">
    <LookIcon />
    <div>{children}</div>
  </div>
);

function FieldItem({
  t,
  language,
  formLanguage,
  field,
  number,
  explanation,
  isPicked,
  onPick,
  children,
}: ScreenProps & {
  formLanguage: string;
  field: FormField;
  number: number | undefined;
  explanation: Explanation | undefined;
  isPicked: boolean;
  onPick: () => void;
  children?: ReactNode;
}) {
  const confidence = { high: t("sure"), medium: t("someDoubt"), low: t("unsure") }[field.confidence];
  const reserved = handsOff(field);
  const todo =
    reserved && { signature: t("signHere"), consent: t("agreeHere"), secret: t("secretHere"), someone_else: null }[reserved];
  return (
    <li id={`field-${field.id}`} className={`field ${isPicked ? "is-picked" : ""}`} onClick={onPick}>
      <span className="field-number">{number ?? "+"}</span>
      <div className="field-body">
        <p className="field-label" lang={formLanguage} dir="auto">
          {field.label}
          {field.required && <em lang={language}>{t("required")}</em>}
        </p>
        {explanation && (
          <p className="field-help" lang={language} dir="auto">
            {language === "en" ? explanation.english : explanation.translated}
          </p>
        )}
        {field.options.length > 0 && (
          <p className="field-options" lang={formLanguage} dir="auto">
            {field.options.map((o) => o.label).join(" · ")}
          </p>
        )}
        {field.existingValue && !children && (
          <p className="field-written">
            {t("alreadyWritten")}: <b dir="auto">{displayValue(field, field.existingValue)}</b>
          </p>
        )}
        {todo && <p className="field-todo">{todo}</p>}
        <p className="field-facts">
          <span className={`confidence confidence--${field.confidence}`}>{confidence}</span>
          {field.check?.verdict === "decided" && <span>{t("decided")}</span>}
          {!field.box && <span>{t("noPlace")}</span>}
        </p>
        {children}
      </div>
    </li>
  );
}

/** Both readings, side by side. The app never picks one. */
function Decision({
  t,
  formLanguage,
  field,
  kind,
  onFirst,
  onSecond,
  onRemove,
  onLeave,
}: {
  t: ScreenProps["t"];
  formLanguage: string;
  field: FormField;
  kind: IssueKind;
  onFirst: () => void;
  onSecond: () => void;
  onRemove: () => void;
  onLeave: () => void;
}) {
  const check = field.check!;
  const heading = kind === "unreadable" ? t("cannotRead") : t("readersDisagree");
  const small = "button button--small";
  const readings =
    kind === "label"
      ? [field.label, check.seenLabel]
      : kind === "value"
        ? displayPair(field, field.existingValue, check.seenValue)
        : null;

  return (
    <div className="decision">
      <p>
        <strong>{heading}.</strong>{" "}
        <span lang="en" dir="ltr">
          {check.reason}
        </span>
      </p>
      {readings ? (
        <div className="readings">
          {readings.map((reading, i) => (
            <div key={i} className="reading-card">
              <small>{i === 0 ? t("firstReading") : t("secondReading")}</small>
              <b lang={formLanguage} dir="auto">
                {reading || "—"}
              </b>
              <button type="button" className={small} onClick={i === 0 ? onFirst : onSecond}>
                {t("useThis")}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="row">
          <button type="button" className={small} onClick={kind === "unreadable" ? onLeave : onFirst}>
            {t("keepIt")}
          </button>
          <button type="button" className={small} onClick={onRemove}>
            {t("removeIt")}
          </button>
        </div>
      )}
      {kind === "value" && (
        <button type="button" className="link link--start" onClick={onLeave}>
          {t("askMe")}
        </button>
      )}
    </div>
  );
}
