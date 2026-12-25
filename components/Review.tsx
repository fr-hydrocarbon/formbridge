"use client";

import { useState, type ReactNode } from "react";
import type { PageDraft } from "@/lib/client/pages";
import { displayPair, displayValue } from "@/lib/form/mask";
import { addMissed, hasSecondReading, issueOf, keepFirst, openDecisions, removeField, takeSecond } from "@/lib/form/review";
import { officeCanHelp, sortFlags } from "@/lib/form/fine-print";
import type { Explanation, FinePrint, Flag, FormDoc, FormField } from "@/lib/form/schema";
import { handsOff } from "@/lib/form/state";
import { gently, useKeepPlace, type ScreenProps } from "./common";
import { LooseFlags, Reasons, ScamWarning, type ScanState } from "./FinePrint";
import { Listen } from "./Listen";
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
  finePrint,
  scan,
  onForm,
  onMissed,
  onNext,
}: ScreenProps & {
  form: FormDoc;
  pages: PageDraft[];
  missed: FormField[];
  decoys: { planted: number; caught: number };
  explanations: Record<string, Explanation>;
  finePrint: FinePrint;
  scan: ScanState;
  onForm: (form: FormDoc) => void;
  onMissed: (missed: FormField[]) => void;
  onNext: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  /** Unreadable fields the person has looked at and wants to keep as they are. */
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());

  const numbers = new Map(form.fields.map((f, i) => [f.id, i + 1]));
  const decisions = openDecisions(form).filter(([f]) => !seen.has(f!.id));
  const issueIds = new Set(decisions.flat().map((f) => f.id));
  const others = form.fields.filter((f) => handsOff(f) === "someone_else" && !issueIds.has(f.id));
  const yours = form.fields.filter((f) => !["someone_else", null].includes(handsOff(f)) && !issueIds.has(f.id));
  const rest = form.fields.filter((f) => handsOff(f) === null && !issueIds.has(f.id));
  const unchecked = rest.filter((f) => f.check?.verdict === "not_checked");
  const agreed = rest.filter((f) => f.check?.verdict !== "not_checked");
  const toDecide = decisions.length + missed.length;
  useKeepPlace(toDecide, ".group--look");
  const { byField, loose } = sortFlags(form, finePrint);
  const askTheOffice = officeCanHelp(form, finePrint);

  const markers = (page: number): Marker[] =>
    form.fields
      .filter((f) => f.page === page)
      .map((f) => ({
        id: f.id,
        number: numbers.get(f.id)!,
        tone:
          issueIds.has(f.id) || f.check?.verdict === "not_checked" ? "look" : handsOff(f) === "someone_else" ? "other" : handsOff(f) ? "you" : "agree",
      }));

  const pick = (id: string) => {
    setPicked(id);
    document.getElementById(`field-${id}`)?.scrollIntoView({ block: "center", behavior: gently() });
  };
  const item = (field: FormField, children?: ReactNode) => (
    <FieldItem
      key={field.id}
      t={t}
      language={language}
      formLanguage={form.language}
      field={field}
      number={numbers.get(field.id)}
      explanation={!askTheOffice && ["signature", "consent"].includes(handsOff(field) ?? "") ? undefined : explanations[field.id]}
      flags={byField.get(field.id)}
      isPicked={picked === field.id}
      onPick={() => setPicked(field.id)}
    >
      {children}
    </FieldItem>
  );

  return (
    <main className="screen review">
      <ScamWarning t={t} finePrint={finePrint} />
      <div className="review-head">
        <h1>{t("reviewTitle")}</h1>
        {form.title && (
          <p className="form-title" lang={form.language} dir="auto">
            {form.title}
          </p>
        )}
        <p className="lead">{toDecide ? t("reviewDecide") : t("reviewAllGood")}</p>
      </div>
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
            label={t("page", { n: i + 1 })}
          />
        ))}
      </div>

      <div className="review-list">
        {decoys.caught < decoys.planted && <Notice>{t("decoyWarning")}</Notice>}
        {form.textAimedAtAi.length > 0 && (
          <Notice>
            {t("aiTextFound")} {askTheOffice && t("askWhyItIsThere")}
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
              {decisions.map((fields) => {
                const [field] = fields as [FormField];
                const ids = fields.map((f) => f.id);
                return item(
                  field,
                  <Decision
                    t={t}
                    formLanguage={form.language}
                    field={field}
                    count={fields.length}
                    onFirst={() => onForm(keepFirst(form, ...ids))}
                    onSecond={() => onForm(takeSecond(form, ...ids))}
                    onRemove={() => onForm(removeField(form, field.id))}
                    onLeave={() => setSeen((s) => new Set(s).add(field.id))}
                  />,
                );
              })}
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
            {askTheOffice && <p>{t("onlyYouIntro")}</p>}
            <ul className="fields">{yours.map((field) => item(field))}</ul>
          </section>
        )}

        <LooseFlags t={t} language={language} formLanguage={form.language} flags={loose} scan={scan} />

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
  flags,
  isPicked,
  onPick,
  children,
}: ScreenProps & {
  formLanguage: string;
  field: FormField;
  number: number | undefined;
  explanation: Explanation | undefined;
  flags: readonly Flag[] | undefined;
  isPicked: boolean;
  onPick: () => void;
  children?: ReactNode;
}) {
  const confidence = { high: t("sure"), medium: t("someDoubt"), low: t("unsure") }[field.confidence];
  const help = explanation && (language === "en" ? explanation.english : explanation.translated);
  const reserved = handsOff(field);
  const todo =
    reserved && { signature: t("signHere"), consent: t("agreeHere"), secret: t("secretHere"), someone_else: null }[reserved];
  return (
    <li id={`field-${field.id}`} className={`field ${isPicked ? "is-picked" : ""}`} onClick={onPick}>
      {number === undefined || !field.box ? (
        <span className="field-number">{number ?? "+"}</span>
      ) : (
        <button
          type="button"
          className="field-number"
          aria-pressed={isPicked}
          aria-label={`${number}: ${t("onYourForm", { n: field.page })}`}
          onClick={onPick}
        >
          {number}
        </button>
      )}
      <div className="field-body">
        <p className="field-label" lang={formLanguage} dir="auto">
          {field.label}
          {field.required && <em lang={language}>{t("required")}</em>}
        </p>
        {flags ? (
          <Reasons t={t} language={language} flags={flags} />
        ) : (
          help && (
            <p className="field-help" lang={language} dir="auto">
              {help} <Listen t={t} language={language} text={help} />
            </p>
          )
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

/** Differences the app found by itself. For the others, the second reader says what is wrong. */
const FOUND_BY_APP = {
  existing_value: "differsValue",
  options: "differsOptions",
  filled_by: "differsFiller",
  required: "differsRequired",
} as const;

function readingsOf(t: ScreenProps["t"], field: FormField): [first: string | null, second: string | null] {
  const { seenLabel, seenValue, seenOptions } = field.check!;
  const isMine = field.filledBy === "person";
  switch (issueOf(field)) {
    case "existing_value":
      return displayPair(field, field.existingValue, seenValue);
    case "options":
      return [field.options.map((o) => o.label).join(" · "), seenOptions.join(" · ")];
    case "filled_by":
      return [t(isMine ? "fillerYou" : "fillerOther"), t(isMine ? "fillerOther" : "fillerYou")];
    case "required":
      return [t(field.required ? "required" : "notRequired"), t(field.required ? "notRequired" : "required")];
    default:
      return [field.label, seenLabel];
  }
}

/** Both readings, side by side. The app never picks one. */
function Decision({
  t,
  formLanguage,
  field,
  count,
  onFirst,
  onSecond,
  onRemove,
  onLeave,
}: {
  t: ScreenProps["t"];
  formLanguage: string;
  field: FormField;
  /** How many questions this one decision is about. */
  count: number;
  onFirst: () => void;
  onSecond: () => void;
  onRemove: () => void;
  onLeave: () => void;
}) {
  const issue = issueOf(field)!;
  const why = issue in FOUND_BY_APP ? t(FOUND_BY_APP[issue as keyof typeof FOUND_BY_APP]) : null;
  const small = "button button--small";
  /** Words from the paper stay in its language. "Required" and "You" are ours. */
  const isFromPaper = issue !== "filled_by" && issue !== "required";

  return (
    <div className="decision">
      <div>
        <strong>{t(issue === "unreadable" ? "cannotRead" : "readersDisagree")}</strong>
        <p>
          {why ?? (
            <span lang="en" dir="ltr">
              {field.check!.reason}
            </span>
          )}
          {count > 1 && <> {t("oneForAll", { n: count })}</>}
        </p>
      </div>
      {hasSecondReading(field) ? (
        <div className="readings">
          {readingsOf(t, field).map((reading, i) => (
            <div key={i} className="reading-card">
              <small>{i === 0 ? t("firstReading") : t("secondReading")}</small>
              {reading ? (
                <b lang={isFromPaper ? formLanguage : undefined} dir="auto">
                  {reading}
                </b>
              ) : (
                <b>{t("nothingWritten")}</b>
              )}
              <button type="button" className={small} onClick={i === 0 ? onFirst : onSecond}>
                {t("useThis")}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="row">
          <button type="button" className={small} onClick={issue === "unreadable" ? onLeave : onFirst}>
            {t("keepIt")}
          </button>
          <button type="button" className={small} onClick={onRemove}>
            {t("removeIt")}
          </button>
        </div>
      )}
      {issue === "existing_value" && (
        <button type="button" className="link link--start" onClick={onLeave}>
          {t("askMe")}
        </button>
      )}
    </div>
  );
}
