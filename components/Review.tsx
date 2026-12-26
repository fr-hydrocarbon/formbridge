"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import type { PageDraft } from "@/lib/client/pages";
import { markDifferences } from "@/lib/form/differing";
import { displayPair, displayValue } from "@/lib/form/mask";
import {
  addMissed,
  hasSecondReading,
  issueOf,
  keepFirst,
  openDecisions,
  removeField,
  settledDecisions,
  takeSecond,
  type Issue,
  type Reading,
  type Settled,
} from "@/lib/form/review";
import { isSuspicious, sortFlags } from "@/lib/form/fine-print";
import { namesOf } from "@/lib/form/names";
import type { Difference, Explanation, FinePrint, Flag, FormDoc, FormField } from "@/lib/form/schema";
import { handsOff } from "@/lib/form/state";
import { translator, type StringKey } from "@/lib/i18n/strings";
import { gently, goOnFrom, InEnglish, useKeepPlace, useSteadyTaps, type ScreenProps } from "./common";
import { LooseFlags, Reasons, ScamWarning, ScanNote, type ScanState } from "./FinePrint";
import { Listen } from "./Listen";
import { CheckIcon, HandIcon, LookIcon } from "./icons";
import { PagePaper, type Marker } from "./PagePaper";

const english = translator("en");

/** Shows every question that was found, how sure the readers are, and every disagreement. */
export function Review({
  t,
  language,
  read,
  form,
  pages,
  missed,
  decoys,
  explanations,
  isExplained,
  finePrint,
  scan,
  onForm,
  onMissed,
  onReopen,
  onStartOver,
  onNext,
}: ScreenProps & {
  /** What the readers found, before the person decided anything. */
  read: Reading;
  form: FormDoc;
  pages: PageDraft[];
  missed: FormField[];
  decoys: { planted: number; caught: number };
  explanations: Record<string, Explanation>;
  /** Whatever explanation is missing now does not come any more. */
  isExplained: boolean;
  finePrint: FinePrint;
  scan: ScanState;
  onForm: (form: FormDoc) => void;
  onMissed: (missed: FormField[]) => void;
  onReopen: (ids: readonly string[]) => void;
  onStartOver: () => void;
  onNext: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  /** Doubts the person has looked at and leaves as they are, or wants to be asked about later. */
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());

  const numbers = new Map(form.fields.map((f, i) => [f.id, i + 1]));
  const doubts = openDecisions(form);
  const decisions = doubts.filter(([f]) => !seen.has(f!.id));
  const issueIds = new Set(decisions.flat().map((f) => f.id));
  const settled: Settled[] = [
    ...settledDecisions(read, { form, missed }),
    ...doubts.filter(([f]) => seen.has(f!.id)).map((fields) => ({ before: fields as Settled["before"], now: fields[0]! })),
  ];
  const settledIds = new Set(settled.map((s) => s.before[0].id));
  const others = form.fields.filter((f) => handsOff(f) === "someone_else" && !issueIds.has(f.id));
  const secrets = form.fields.filter((f) => handsOff(f) === "secret" && !issueIds.has(f.id));
  const yours = form.fields.filter((f) => ["signature", "consent"].includes(handsOff(f) ?? "") && !issueIds.has(f.id));
  const rest = form.fields.filter((f) => handsOff(f) === null && !issueIds.has(f.id));
  const unchecked = rest.filter((f) => f.check?.verdict === "not_checked");
  const agreed = rest.filter((f) => f.check?.verdict === "agree");
  /** One decision can be about a whole part of the form. These are its other questions. */
  const alsoDecided = rest.filter((f) => !unchecked.includes(f) && !agreed.includes(f) && !settledIds.has(f.id));
  const toDecide = decisions.length + missed.length;
  useKeepPlace(toDecide, ".group--look, .group--decided");
  const { byField, loose } = sortFlags(form, finePrint);
  const nameOf = namesOf([...form.fields, ...missed]);
  /** Then nothing on this screen may help to fill the form in, or lead on by itself. */
  const isSuspect = isSuspicious(form, finePrint);

  /** "Both readers agree" is an all-clear. So nothing may be suspicious, open, unchecked, or settled by the person. */
  const pagesUnchecked = [...new Set(form.fields.filter((f) => f.check?.verdict === "not_checked").map((f) => f.page))];
  const failed = () => (pages.length > 1 ? `${pagesUnchecked.map((n) => t("page", { n })).join(" · ")}: ${t("checkFailed")}` : t("checkFailed"));
  const summary = toDecide ? t("reviewDecide") : pagesUnchecked.length ? failed() : settled.length || isSuspect ? null : t("reviewAllGood");

  const toneOf = (field: FormField): Marker["tone"] => {
    if (issueOf(field) || field.check?.verdict === "not_checked") return "look";
    const reserved = handsOff(field);
    return reserved ? ({ someone_else: "other", secret: "look", signature: "you", consent: "you" } as const)[reserved] : "agree";
  };
  const markers = (page: number): Marker[] =>
    form.fields.filter((f) => f.page === page).map((f) => ({ id: f.id, number: numbers.get(f.id)!, tone: toneOf(f) }));

  // A decision folds up and the next one takes its place, or an explanation arrives. All of this moves the buttons of a decision.
  const undecided = [...decisions.map(([f]) => f!), ...missed].map((f) => [f.id, issueOf(f), f.id in explanations, byField.has(f.id)]);
  const onlySteadyTaps = useSteadyTaps(JSON.stringify([isSuspect, scan.failed, undecided]));

  /**
   * From the list to the place on the paper. Side by side, only the paper moves. On a phone it is far above the
   * list, so only the number leads there. A tap on the paper leads back.
   */
  const showOnPaper = (id: string, isNumber: boolean) => {
    setPicked(id);
    const mark = document.querySelector(`.review-papers [data-id="${CSS.escape(id)}"]`);
    const papers = mark?.closest(".review-papers");
    if (!mark || !papers) return;
    if (getComputedStyle(papers).position !== "sticky") {
      if (isNumber) mark.scrollIntoView({ block: "center", behavior: gently() });
      return;
    }
    const [place, all] = [mark.getBoundingClientRect(), papers.getBoundingClientRect()];
    papers.scrollBy({ top: place.top + place.height / 2 - all.top - all.height / 2, behavior: gently() });
  };
  const pick = (id: string) => {
    setPicked(id);
    const card = document.getElementById(`field-${id}`);
    card?.closest("details")?.setAttribute("open", ""); // It may be in a list that is closed.
    card?.scrollIntoView({ block: "center", behavior: gently() });
  };
  const goToDecisions = () => {
    const heading = document.querySelector<HTMLElement>(".group--look");
    if (!heading) return;
    goOnFrom(heading);
    heading.scrollIntoView({ block: "start", behavior: gently() });
  };
  /** The place on the paper, large, so that nobody has to look for it to decide. */
  const closeUp = (field: FormField) =>
    field.box &&
    pages[field.page - 1] && (
      <PagePaper
        page={pages[field.page - 1]!}
        number={field.page}
        form={{ ...form, fields: [field] }}
        focusId={field.id}
        follow
        isCloseUp
        label={t("onYourForm", { n: field.page })}
      />
    );
  const item = (field: FormField, children?: ReactNode) => (
    <FieldItem
      key={field.id}
      t={t}
      language={language}
      formLanguage={form.language}
      field={field}
      name={nameOf(field)}
      number={numbers.get(field.id)}
      tone={toneOf(field)}
      explanation={isSuspect && handsOff(field) !== "secret" ? undefined : (explanations[field.id] ?? (isExplained ? "missing" : undefined))}
      flags={byField.get(field.id)}
      isSuspect={isSuspect}
      isPicked={picked === field.id}
      onPick={(isNumber) => showOnPaper(field.id, isNumber)}
    >
      {children}
    </FieldItem>
  );

  const place = new Map([...read.form.fields, ...read.missed].map((f, i) => [f.id, i]));
  /** Open or settled, every decision stays where it is on the form. */
  const cards = [
    ...decisions.map((fields) => {
      const [field] = fields as [FormField];
      const ids = fields.map((f) => f.id);
      return {
        id: field.id,
        card: item(
          field,
          <Decision
            t={t}
            language={language}
            formLanguage={form.language}
            field={field}
            count={fields.length}
            closeUp={closeUp(field)}
            onFirst={() => onForm(keepFirst(form, ...ids))}
            onSecond={() => onForm(takeSecond(form, ...ids))}
            onRemove={() => onForm(removeField(form, field.id))}
            onLeave={() => setSeen((s) => new Set(s).add(field.id))}
          />,
        ),
      };
    }),
    ...missed.map((field) => {
      const done = () => onMissed(missed.filter((m) => m.id !== field.id));
      return {
        id: field.id,
        card: item(
          field,
          <div className="decision">
            <div>
              <p>
                <strong>{t("onlySecond")}</strong> <Listen t={t} language={language} text={t("onlySecond")} />
              </p>
              <InEnglish text={english("onlySecond")} shown={t("onlySecond")} />
            </div>
            {closeUp(field)}
            <div className="row">
              <button
                type="button"
                className="button button--small"
                onClick={() => {
                  onForm(addMissed(form, field));
                  done();
                }}
              >
                {t("addIt")}
              </button>
              <button type="button" className="button button--small" onClick={done}>
                {t("leaveItOut")}
              </button>
            </div>
          </div>,
        ),
      };
    }),
    ...settled.map((decision) => {
      const { before, now } = decision;
      const [{ id }] = before;
      return {
        id,
        card: (
          <SettledItem
            key={id}
            t={t}
            language={language}
            formLanguage={form.language}
            settled={decision}
            name={nameOf(now ?? before[0])}
            number={numbers.get(id)}
            hasOwnCard={now !== null && handsOff(now) !== null}
            isPicked={picked === id}
            onChange={() => {
              if (seen.has(id)) setSeen((s) => new Set([...s].filter((other) => other !== id)));
              else onReopen(before.map((f) => f.id));
            }}
          />
        ),
      };
    }),
  ].sort((a, b) => place.get(a.id)! - place.get(b.id)!);

  return (
    <main className="screen review">
      <ScamWarning t={t} language={language} form={form} finePrint={finePrint} />
      <div className="review-head">
        <h1>{t("reviewTitle")}</h1>
        {form.title && (
          <p className="form-title" lang={form.language} dir="auto">
            {form.title}
          </p>
        )}
        {summary && (
          <p className="lead">
            {summary} <Listen t={t} language={language} text={summary} />
          </p>
        )}
        {/* Silence would look like "nothing to worry about", and so would a note far below the good news about the questions. */}
        {!scan.waiting && <ScanNote t={t} scan={scan} isSuspect={isSuspect} />}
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
        {decoys.caught < decoys.planted && <Notice t={t} language={language} text={t("decoyWarning")} />}
        {form.textAimedAtAi.length > 0 && (
          <Notice t={t} language={language} text={isSuspect ? t("aiTextFound") : `${t("aiTextFound")} ${t("askWhyItIsThere")}`}>
            {form.textAimedAtAi.map((text) => (
              <q key={text} lang={form.language} dir="auto">
                {text}
              </q>
            ))}
          </Notice>
        )}

        {secrets.length > 0 && (
          <section>
            <h2 className="group group--warn">
              <LookIcon />
              {t("secretHere")} ({secrets.length})
            </h2>
            <ul className="fields">{secrets.map((field) => item(field))}</ul>
          </section>
        )}

        {cards.length > 0 && (
          <section onClickCapture={onlySteadyTaps}>
            {toDecide > 0 ? (
              <h2 className="group group--look">
                <LookIcon />
                {t("lookAtThese")} ({toDecide})
              </h2>
            ) : (
              <h2 className="group group--decided">
                <CheckIcon />
                {t("decided")} ({settled.length})
              </h2>
            )}
            <ul className="fields">
              {cards.map(({ card }) => card)}
              {alsoDecided.map((field) => item(field))}
            </ul>
          </section>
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

        {yours.length > 0 && (
          <section>
            <h2 className="group group--you">
              <HandIcon />
              {t("onlyYou")} ({yours.length})
            </h2>
            {!isSuspect && <p>{t("onlyYouIntro")}</p>}
            <ul className="fields">{yours.map((field) => item(field))}</ul>
          </section>
        )}

        <LooseFlags t={t} language={language} formLanguage={form.language} flags={loose} scan={scan} isSuspect={isSuspect} />

        {others.length > 0 && (
          <details className="fields-more">
            <summary className="group">
              {t("someoneElse")} ({others.length})
            </summary>
            <p>{t("someoneElseIntro")}</p>
            <ul className="fields">{others.map((field) => item(field))}</ul>
          </details>
        )}

        {agreed.length > 0 && (
          <details className="fields-more" open={cards.length === 0}>
            <summary className="group group--agree">
              <CheckIcon />
              {t("readersAgree")} ({agreed.length})
            </summary>
            <ul className="fields">{agreed.map((field) => item(field))}</ul>
          </details>
        )}

        {/* Nobody should go past a doubt or a warning without noticing. Who wants to go on anyway finds the way at the end. */}
        {(isSuspect || toDecide > 0) && (
          <button type="button" className="link link--start" onClick={onNext}>
            {t("startQuestions")}
          </button>
        )}
        <div className="next">
          <button type="button" className="button button--main button--wide" onClick={isSuspect ? onStartOver : toDecide > 0 ? goToDecisions : onNext}>
            {isSuspect ? t("startOver") : toDecide > 0 ? `${t("lookAtThese")} (${toDecide})` : t("startQuestions")}
          </button>
        </div>
      </div>
    </main>
  );
}

const Notice = ({ t, language, text, children }: ScreenProps & { text: string; children?: ReactNode }) => (
  <div className="notice">
    <LookIcon />
    <div>
      {text} <Listen t={t} language={language} text={text} />
      {children}
    </div>
  </div>
);

function FieldItem({
  t,
  language,
  formLanguage,
  field,
  name,
  number,
  tone,
  explanation,
  flags,
  isSuspect,
  isPicked,
  onPick,
  children,
}: ScreenProps & {
  formLanguage: string;
  field: FormField;
  name: string;
  number: number | undefined;
  /** The colour of its mark on the paper. */
  tone: Marker["tone"];
  /** Undefined while it is on the way, and where there should be none. */
  explanation: Explanation | "missing" | undefined;
  flags: readonly Flag[] | undefined;
  /** Nobody should be told to sign a form that may be a scam. */
  isSuspect: boolean;
  isPicked: boolean;
  onPick: (isNumber: boolean) => void;
  /** What there is to decide about it. */
  children?: ReactNode;
}) {
  const [isShown, setIsShown] = useState(false);
  const written = field.existingValue && displayValue(field, field.existingValue);
  const confidence = { high: t("sure"), medium: t("someDoubt"), low: t("unsure") }[field.confidence];
  const told = explanation === "missing" ? undefined : explanation;
  const help = told && (language === "en" ? told.english : told.translated);
  const reserved = handsOff(field);
  /** What only the person can do, and what there is to decide: a helper has to understand that as well. */
  const isReserved = reserved !== null && reserved !== "someone_else";
  const isInEnglish = formLanguage.startsWith("en");
  const todo =
    reserved &&
    {
      signature: isSuspect ? null : t("signHere"),
      consent: t("agreeHere"),
      secret: children ? t("secretHere") : null, // Without a decision it is in the list with this heading.
      someone_else: null,
    }[reserved];
  return (
    <li id={`field-${field.id}`} className={`field ${isPicked ? "is-picked" : ""}`} onClick={() => onPick(false)}>
      {number === undefined || !field.box ? (
        <span className="field-number">{number ?? "+"}</span>
      ) : (
        <button
          type="button"
          className={`field-number field-number--${tone}`}
          aria-pressed={isPicked}
          aria-label={`${number}: ${t("onYourForm", { n: field.page })}`}
          onClick={(event) => {
            event.stopPropagation();
            onPick(true);
          }}
        >
          {number}
        </button>
      )}
      <div className="field-body">
        <p className="field-label" lang={formLanguage} dir="auto">
          {name}
          {field.required && <em lang={language}>{t("required")}</em>}
        </p>
        {flags ? (
          <Reasons t={t} language={language} flags={flags} withEnglish={isReserved || Boolean(children)} />
        ) : (
          help && (
            <>
              <p className="field-help" lang={language} dir="auto">
                {help} <Listen t={t} language={language} text={help} />
              </p>
              {/* In a decision, below a question that is in English itself, it would only say the same again. */}
              {(isReserved || (children && !isInEnglish)) && <InEnglish text={told.english} shown={help} />}
            </>
          )
        )}
        {explanation === "missing" && !flags && (isReserved || children) && <p className="field-help">{t("noExplanation")}</p>}
        {field.options.length > 0 && (
          <p className="field-options" lang={formLanguage} dir="auto">
            {field.options.map((o) => o.label).join(" · ")}
          </p>
        )}
        {written && !children && (
          <p className="field-written">
            {t("alreadyWritten")}: <b dir="auto">{isShown ? field.existingValue : written}</b>{" "}
            {written !== field.existingValue && (
              <button type="button" className="link" onClick={() => setIsShown((shown) => !shown)}>
                {isShown ? t("hide") : t("show")}
                <span className="visually-hidden">: {name}</span>
              </button>
            )}
          </p>
        )}
        {todo && <p className="field-todo">{todo}</p>}
        <p className="field-facts">
          {/* "Clear" would be wrong while the readers disagree. */}
          {!(children && field.confidence === "high") && <span className={`confidence confidence--${field.confidence}`}>{confidence}</span>}
          {field.check?.verdict === "decided" && <span>{t("decided")}</span>}
          {!field.box && <span>{t("noPlace")}</span>}
        </p>
      </div>
      {children}
    </li>
  );
}

/** A decision that was made. It stays in its place, folded, and it can be taken back. */
function SettledItem({
  t,
  language,
  formLanguage,
  settled,
  name,
  number,
  hasOwnCard,
  isPicked,
  onChange,
}: ScreenProps & {
  formLanguage: string;
  settled: Settled;
  name: string;
  number: number | undefined;
  /** The question is also in the list of what only the person can do, or somebody else. The paper leads there. */
  hasOwnCard: boolean;
  isPicked: boolean;
  onChange: () => void;
}) {
  const field = settled.now ?? settled.before[0];
  return (
    <li id={hasOwnCard ? undefined : `field-${field.id}`} className={`field ${isPicked ? "is-picked" : ""}`}>
      <span className="field-number">{number ?? "–"}</span>
      <div className="field-body">
        <p className="field-label" lang={formLanguage} dir="auto">
          {name}
        </p>
        <div className="settled">
          <CheckIcon />
          <p>
            <span className="visually-hidden">{t("decided")}: </span>
            {choiceMade(t, settled).map(({ words, isFromPaper }, i) => (
              <b key={i} lang={isFromPaper ? formLanguage : language} dir="auto">
                {words}
              </b>
            ))}
          </p>
          <button type="button" className="link" onClick={onChange}>
            {t("change")}
            <span className="visually-hidden">: {name}</span>
          </button>
        </div>
      </div>
    </li>
  );
}

/** Why there is something to decide. */
const WHY: Record<Issue, StringKey> = {
  label: "differsLabel",
  not_on_page: "differsPlace",
  type: "differsKind",
  unreadable: "differsReadable",
  existing_value: "differsValue",
  options: "differsOptions",
  filled_by: "differsFiller",
  required: "differsRequired",
};
/** Here the second reader says more exactly what is wrong, but only in English. The app found the other differences by itself. */
const SAID_BY_READER: readonly Issue[] = ["label", "not_on_page", "type", "unreadable"];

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

/** Words from the paper stay in its language. "Required" and "You" are ours. */
const isFromPaper = (issue: Issue) => issue !== "filled_by" && issue !== "required";

/** Which part of a question each difference is about. */
const ABOUT = { label: "label", existing_value: "existingValue", options: "options", filled_by: "filledBy", required: "required" } as const satisfies Partial<
  Record<Difference, keyof FormField>
>;

/** What the person chose, in the words that stood there. A question can differ in more than one thing. */
function choiceMade(t: ScreenProps["t"], { before: [was], now }: Settled): { words: string; isFromPaper: boolean }[] {
  const button = (key: "addIt" | "leaveItOut" | "removeIt" | "keepIt" | "askMe") => [{ words: t(key), isFromPaper: false }];
  if (was.source === "second_reader") return button(now ? "addIt" : "leaveItOut");
  if (!now) return button("removeIt");
  const issue = issueOf(now);
  if (issue) return button(issue === "existing_value" ? "askMe" : "keepIt"); // Put off, so it is still open.
  const { differences } = was.check!;
  return differences.flatMap((difference, i) => {
    const step = { ...was, check: { ...was.check!, differences: differences.slice(i) } };
    if (!hasSecondReading(step)) return button("keepIt");
    const about = ABOUT[difference as keyof typeof ABOUT];
    const isFirst = JSON.stringify(now[about]) === JSON.stringify(was[about]);
    return [{ words: readingsOf(t, step)[isFirst ? 0 : 1] ?? t("nothingWritten"), isFromPaper: isFromPaper(difference) }];
  });
}

/** Both readings, and in them what differs. "Required" and "You" are words of the app, and differ as a whole. */
function bothReadings(t: ScreenProps["t"], field: FormField): [first: ReactNode, second: ReactNode] {
  const [first, second] = readingsOf(t, field);
  if (!first || !second || !isFromPaper(issueOf(field)!)) return [first, second];
  const [a, b] = markDifferences(first, second).map((pieces) => pieces.map(({ text, differs }, i) => (differs ? <mark key={i}>{text}</mark> : text)));
  return [a, b];
}

/** Both readings, one below the other, so that their digits line up. The app never picks one. */
function Decision({
  t,
  language,
  formLanguage,
  field,
  count,
  closeUp,
  onFirst,
  onSecond,
  onRemove,
  onLeave,
}: ScreenProps & {
  formLanguage: string;
  field: FormField;
  /** How many questions this one decision is about. */
  count: number;
  /** The place on the paper. */
  closeUp: ReactNode;
  onFirst: () => void;
  onSecond: () => void;
  onRemove: () => void;
  onLeave: () => void;
}) {
  const issue = issueOf(field)!;
  const small = "button button--small";
  const title = issue === "unreadable" ? "cannotRead" : "readersDisagree";
  const why = (words: ScreenProps["t"]) => (count > 1 ? `${words(WHY[issue])} ${words("oneForAll", { n: count })}` : words(WHY[issue]));
  const said = (words: ScreenProps["t"]) => `${words(title)}. ${why(words)}`;
  const inEnglish = [said(english), SAID_BY_READER.includes(issue) && field.check!.reason].filter((text) => text && text !== said(t)).join(" ");
  const longest = Math.max(...readingsOf(t, field).map((reading) => reading?.length ?? 0));

  return (
    <div className="decision">
      <div>
        <strong>{t(title)}</strong>
        <p>
          {why(t)} <Listen t={t} language={language} text={said(t)} />
        </p>
        {inEnglish && <InEnglish text={inEnglish} />}
      </div>
      {closeUp}
      {hasSecondReading(field) ? (
        <div className="readings" style={{ "--longest": longest } as CSSProperties}>
          {bothReadings(t, field).map((reading, i) => (
            <div key={i} className="reading-card">
              <p>
                <small>{t(i === 0 ? "firstReading" : "secondReading")}</small>
                <b
                  className={issue === "existing_value" ? "is-writing" : undefined}
                  lang={reading && isFromPaper(issue) ? formLanguage : undefined}
                  dir="auto"
                >
                  {reading ?? t("nothingWritten")}
                </b>
              </p>
              <button type="button" className={small} onClick={i === 0 ? onFirst : onSecond}>
                {t("useThis")}
                <span className="visually-hidden">: {t(i === 0 ? "firstReading" : "secondReading")}</span>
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
