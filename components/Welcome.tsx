"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { inOrder, LANGUAGES, type LanguageCode } from "@/lib/i18n/languages";
import { LOST_CONNECTION } from "@/lib/i18n/offline";
import type { Translate } from "@/lib/i18n/strings";
import { useVoice } from "@/lib/client/speech";
import { gently, type ScreenProps } from "./common";
import { CheckIcon, LookIcon, QuestionIcon, SendIcon, TurnIcon } from "./icons";
import { Listen } from "./Listen";

/** One question from a paper form, asked the way FormBridge asks it, and what somebody says to it. */
const ASKED: Partial<Record<LanguageCode, { asks: string; said: string }>> = {
  es: { asks: "¿En qué fecha nació?", said: "el 3 de mayo de 1988" },
  ar: { asks: "ما هو تاريخ ميلادك؟", said: "٣ مايو ١٩٨٨" },
  zh: { asks: "您的出生日期是哪天？", said: "1988年5月3日" },
  bn: { asks: "আপনার জন্ম তারিখ কত?", said: "৩ মে ১৯৮৮" },
};
/** Who fills in the form: a made-up name that is common among the people who read this, in the letters of the form. */
const PATIENTS: Record<Exclude<LanguageCode, "en">, string> = {
  es: "López, María",
  ar: "Hassan, Mariam",
  zh: "Wang, Wei",
  vi: "Nguyen, Lan",
  hi: "Kumar, Amit",
  bn: "Akter, Fatema",
  ur: "Khan, Ayesha",
  fr: "Dupont, Marie",
  pt: "Silva, Ana",
  ht: "Pierre, Rose",
  tl: "Dela Cruz, Juan",
  ko: "Kim, Ji-hye",
  ru: "Ivanova, Anna",
  th: "Jaidee, Somchai",
};
/** Browsers do not know how people write a date in Haitian Creole. */
const DATE_BY_HAND: Partial<Record<LanguageCode, string>> = { ht: "3 me 1988" };

/**
 * What the yellow slip says, in the language of the page. Only beside English it speaks Spanish, because
 * two English papers would not show what this is about. In the languages without a question of their own,
 * the title of the yellow paper stands in for it.
 */
function slipFor(language: LanguageCode, t: Translate) {
  const code = language === "en" ? "es" : language;
  const date = () =>
    DATE_BY_HAND[code] ??
    new Intl.DateTimeFormat(code, { dateStyle: "long", calendar: "gregory", timeZone: "UTC" }).format(Date.UTC(1988, 4, 3));
  return { code, patient: PATIENTS[code], ...(ASKED[code] ?? { asks: t("canaryTitle"), said: date() }) };
}

/** How long taps do not count after the page has moved by itself. */
const SETTLING_MS = 500;

/**
 * The page changes to the language of the browser by itself, the other languages that the browser names
 * move up, and the button that reads aloud comes when the device has found its voice. All of this moves
 * the list. A finger that was on its way would land on another language. So a tap right after such a
 * change does not count.
 */
function useSteadyTaps(layout: string) {
  const last = useRef(layout);
  const changedAt = useRef(-Infinity);
  // Before anybody can see the change, so that no tap comes in between.
  useLayoutEffect(() => {
    if (last.current === layout) return;
    last.current = layout;
    changedAt.current = performance.now();
  }, [layout]);
  return (event: MouseEvent) => {
    // When the finger came down, not when a busy phone got round to it. The keyboard does not lose its place.
    if (event.detail > 0 && event.timeStamp - changedAt.current < SETTLING_MS) event.stopPropagation();
  };
}

/**
 * On a phone, the picture is far below the first screen. There it waits until the line with the date can
 * be seen, and plays from the start. Where any of it is in sight already, it plays, and nobody interrupts it.
 */
function usePlaysInSight(scene: string) {
  const date = useRef<HTMLElement>(null);
  const [waiting, setWaiting] = useState<string | null>(null);
  useEffect(() => {
    const line = date.current;
    if (!line || !("IntersectionObserver" in window)) return;
    if (line.closest(".crossing")!.getBoundingClientRect().top < innerHeight) return;
    const isMostly = 0.9; // All of it can come out as a little less than 1.
    const watcher = new IntersectionObserver(
      (looks) => {
        const isInSight = looks.at(-1)!.intersectionRatio >= isMostly;
        setWaiting(isInSight ? null : scene);
        if (isInSight) watcher.disconnect();
      },
      { threshold: isMostly },
    );
    watcher.observe(line);
    return () => watcher.disconnect();
  }, [scene]);
  return { date, isWaiting: waiting === scene };
}

export function Welcome({
  t,
  language,
  named,
  opening,
  missing,
  isFree,
  onChoose,
  onSample,
}: ScreenProps & {
  /** The languages that the browser names. Somebody who set up a device in English often added their own. */
  named: readonly LanguageCode[];
  /** The language that was tapped, while its texts are on the way. */
  opening: LanguageCode | null;
  /** The language that was tapped, but whose texts did not arrive. */
  missing: LanguageCode | null;
  /** The free AI service must not get real personal details. People should know before they take a photo. */
  isFree: boolean;
  onChoose: (code: LanguageCode) => void;
  /** Leads to the sample forms, for people who have no form with them. */
  onSample: () => void;
}) {
  // English is also for everybody whose language the app does not speak. Any other language is their own.
  const isTheirs = language !== "en";
  const hasVoice = useVoice(language) !== null;
  const languages = inOrder(language, named);
  const onlySteadyTaps = useSteadyTaps(`${languages.join()} ${isTheirs && hasVoice}`); // In English, that button is below the list.
  const again = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!missing) return;
    again.current?.focus({ preventScroll: true }); // Safari does not keep the keyboard on a button that was tapped.
    again.current?.nextElementSibling?.scrollIntoView({ block: "nearest", behavior: gently() });
  }, [missing]);

  const beforeTheStart = (
    <>
      {isFree && <NotPrivate t={t} language={language} />}
      <p className="lead">{t("intro")}</p>
      <div className="hero-more">
        <Listen t={t} language={language} text={[isFree && t("freeAnswers"), t("intro")].filter(Boolean).join(" ")} withLabel />
        {isTheirs && (
          <button type="button" className="link" onClick={onSample}>
            {t("orSample")}
          </button>
        )}
      </div>
    </>
  );
  const start = (
    <button type="button" className="button button--main button--wide welcome-go" onClick={() => onChoose(language)}>
      {t("addTitle")}
      <SendIcon />
    </button>
  );

  return (
    <main className="welcome" onClickCapture={onlySteadyTaps}>
      <section className="hero">
        <div className="hero-words">
          <h1>
            {/* Two lines that each make sense, in every language. */}
            {t("tagline")
              .split("\n")
              .map((line) => (
                <span key={line} className="line">
                  {line}{" "}
                </span>
              ))}
          </h1>
          {isTheirs && start}
          {isTheirs && beforeTheStart}
          <h2 id="choose" className="choose">
            {t(isTheirs ? "changeLanguage" : "chooseLanguage")}
          </h2>
          <div className={isTheirs ? "languages" : "languages languages--first"} role="group" aria-labelledby="choose">
            {languages.map((code) => {
              const { native, english } = LANGUAGES[code];
              const isNow = isTheirs && code === language;
              return (
                <Fragment key={code}>
                  <button
                    ref={missing === code ? again : undefined}
                    type="button"
                    lang={code}
                    className={missing === code ? "language language--again" : "language"}
                    aria-busy={opening === code}
                    aria-current={isNow || undefined}
                    onClick={() => onChoose(code)}
                  >
                    <span className="language-name">
                      {native}
                      {isNow && <CheckIcon />}
                      {missing === code && <TurnIcon />}
                    </span>
                    {/* For relatives and volunteers who help somebody to find a language they cannot read themselves. */}
                    {!isTheirs && english !== native && (
                      <small lang="en" aria-hidden="true">
                        {english}
                      </small>
                    )}
                  </button>
                  {missing === code && (
                    <div className="error-note" role="alert" lang={code} dir={LANGUAGES[code].dir}>
                      <LookIcon />
                      <h3>{LOST_CONNECTION[code]}</h3>
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>
          {/* The name of the language says enough while it is on its way, and needs no translation. */}
          <span className="visually-hidden" role="status" lang={opening ?? undefined}>
            {opening && `${LANGUAGES[opening].native} …`}
          </span>
          {!isTheirs && beforeTheStart}
        </div>
        <Crossing t={t} language={language} />
      </section>

      <section className="triplicate">
        <article className="copy copy--white">
          <h2>{t("whiteTitle")}</h2>
          <p>{t("whiteText")}</p>
        </article>
        <article className="copy copy--canary">
          <h2>{t("canaryTitle")}</h2>
          <p>{t("canaryText")}</p>
        </article>
        <article className="copy copy--pink">
          <h2>{t("pinkTitle")}</h2>
          <p>{t("pinkText")}</p>
        </article>
      </section>
      {/* On a phone, the way on is far above by now. */}
      {isTheirs && <div className="welcome-end">{start}</div>}
    </main>
  );
}

/** Where the photo goes, before anybody takes one. It stands on the next screen too, but only after the photo. */
function NotPrivate({ t, language }: ScreenProps) {
  return (
    <details className="not-private">
      <summary className="free-answers">
        {t("freeAnswers")}
        <span className="why" title={t("whatDoesItMean")}>
          {"\u2060" /* Ties the mark to the last word, so that it never stands on a line of its own. */}
          <QuestionIcon />
          <span className="visually-hidden"> {t("whatDoesItMean")}</span>
        </span>
      </summary>
      <p>
        {t("whatIsSent")} <strong>{t("freeNotice")}</strong>{" "}
        <Listen t={t} language={language} text={`${t("whatIsSent")} ${t("freeNotice")}`} />
      </p>
    </details>
  );
}

/** The idea in one picture: people answer in their own words, and it lands in the right box. */
function Crossing({ t, language }: ScreenProps) {
  // It plays once. A picture that never stops moving makes the text beside it hard to read for some people.
  const slip = slipFor(language, t);
  const { date, isWaiting } = usePlaysInSight(slip.code);

  return (
    <div className={isWaiting ? "crossing crossing--waits" : "crossing"} aria-hidden="true">
      <div className="crossing-stack">
        <div className="crossing-form" lang="en" dir="ltr">
          <strong>PATIENT REGISTRATION</strong>
          <span className="blank blank--more">
            <i>Last name, first name</i>
            <b>{slip.patient}</b>
          </span>
          <span key={slip.code} className="blank blank--now">
            <span className="crossing-slip" lang={slip.code} dir={LANGUAGES[slip.code].dir}>
              <span>{slip.asks}</span>
              <em>{slip.said}</em>
            </span>
            <i>Date of birth (MM/DD/YYYY)</i>
            <b ref={date}>
              <span className="writes">05/03/1988</span>
            </b>
            <svg className="crossing-arrow" viewBox="0 0 150 74">
              <path className="draws" d="M138 4C140 44 90 66 14 52" pathLength={1} />
              <path className="appears" d="M30 38L12 52l20 13" />
            </svg>
          </span>
          <span className="blank">
            <i>Do you need an interpreter?</i>
            <span className="ticks">
              <s className="is-ticked" /> Yes <s /> No
            </span>
          </span>
          <span className="blank blank--more">
            <i>Insurance member ID</i>
            <b />
          </span>
          <span className="blank blank--sign">
            <i>Patient signature</i>
            <b />
          </span>
        </div>
      </div>
    </div>
  );
}
