"use client";

import { useEffect, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";
import type { AppError, ErrorCode } from "@/lib/errors";
import { LANGUAGES, type LanguageCode } from "@/lib/i18n/languages";
import { ENGLISH_DISCLAIMER, errorText, translator, type Translate } from "@/lib/i18n/strings";
import { BackIcon, BrandMark, CameraIcon, CheckIcon, DownloadIcon, LanguageIcon, LookIcon, QuestionIcon } from "./icons";
import type { Step } from "./useSteps";

export type ScreenProps = { t: Translate; language: LanguageCode };

/**
 * For every text field. Names and addresses are not spelling mistakes: a phone must not change them,
 * and red lines under them only worry people. Some browsers also send what is typed to a spelling service.
 */
export const AS_TYPED = { autoComplete: "off", autoCorrect: "off", spellCheck: false } as const;

/** Reading the form and looking at the result belong together. */
const STOPS: { steps: readonly Step[]; Icon: () => ReactNode }[] = [
  { steps: ["add"], Icon: CameraIcon },
  { steps: ["reading", "review"], Icon: CheckIcon },
  { steps: ["interview"], Icon: QuestionIcon },
  { steps: ["finish"], Icon: DownloadIcon },
];

/** Moves the keyboard and screen readers to a heading or a part of the page, without scrolling. */
export function goOnFrom(place: HTMLElement) {
  place.tabIndex = -1;
  place.focus({ preventScroll: true });
}

/**
 * A button that did its work can disappear, and the place on the page with it. Then the heading
 * around it is where to go on. `count` is how many there are of what the button changes.
 */
export function useKeepPlace(count: number, heading: string) {
  const last = useRef(count);
  useEffect(() => {
    if (last.current === count) return;
    last.current = count;
    // Safari only lets go of a button some time after it is gone.
    const timer = setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const place = document.querySelector<HTMLElement>(heading) ?? document.querySelector<HTMLElement>("main h1");
      if (!place) return;
      goOnFrom(place);
      place.scrollIntoView({ block: "nearest", behavior: gently() }); // The page may have become much shorter.
    }, 50);
    return () => clearTimeout(timer);
  }, [count, heading]);
}

/** How long taps do not count after the page has moved by itself. */
const SETTLING_MS = 500;

/**
 * Some changes move what can be tapped: other words arrive, or a decision folds up and the next one takes its
 * place. A finger that was on its way would land on something else. So a tap right after such a change does not
 * count. `layout` says what the place of the buttons depends on.
 */
export function useSteadyTaps(layout: string) {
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

/** Scripts have to ask for themselves whether the person wants less movement. The stylesheet cannot do it for them. */
export const gently = (): ScrollBehavior =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

export function Header({
  t,
  language,
  step,
  onBack,
  onLanguage,
  onStartOver,
}: ScreenProps & { step: Step; onBack: (() => void) | null; onLanguage: (() => void) | null; onStartOver: (() => void) | null }) {
  const now = STOPS.findIndex((stop) => stop.steps.includes(step));
  // The screen before has a "Go back" at the same place. The second tap of a double tap would go back once more.
  const onlySteadyTaps = useSteadyTaps(step);
  return (
    <header className="header" onClickCapture={onlySteadyTaps}>
      <span className="header-start">
        <span className="brand">
          <BrandMark />
          <span className="brand-name">FormBridge</span>
        </span>
        {onBack && (
          <button type="button" className="header-button" onClick={onBack}>
            <BackIcon />
            {t("goBack")}
          </button>
        )}
      </span>
      {/* Pictures only, for the eye. The title of each screen says the same in words. */}
      {now >= 0 && (
        <span className="steps" aria-hidden="true">
          {STOPS.map(({ Icon }, i) => (
            <span key={i} className={i < now ? "is-done" : i === now ? "is-now" : ""}>
              <Icon />
            </span>
          ))}
        </span>
      )}
      <span className="header-actions">
        {onLanguage && (
          <button
            type="button"
            className="header-button"
            onClick={onLanguage}
            aria-label={`${t("changeLanguage")}: ${LANGUAGES[language].native}`}
          >
            <LanguageIcon />
            <span lang={language}>{LANGUAGES[language].native}</span>
          </button>
        )}
        {onStartOver && (
          <button type="button" className="header-button" onClick={onStartOver}>
            {t("startOver")}
          </button>
        )}
      </span>
    </header>
  );
}

/** The English words in small type, for a helper who does not speak the person's language. Not if they are `shown` already. */
export const InEnglish = ({ text, shown }: { text: string; shown?: string }) =>
  text === shown ? null : (
    <p className="in-english" lang="en" dir="ltr">
      {text}
    </p>
  );

/** On every screen, in the person's language and in English. */
export function Banner({ language }: { language: LanguageCode }) {
  const own = translator(language)("disclaimer");
  return (
    <aside className="banner">
      <p>
        {own !== ENGLISH_DISCLAIMER && (
          <span lang={language} dir={LANGUAGES[language].dir}>
            {own}
          </span>
        )}
        <span lang="en" dir="ltr">
          {ENGLISH_DISCLAIMER}
        </span>
      </p>
    </aside>
  );
}

const FILM = "https://youtu.be/GG5Z8AYDZyY";
/** Trying again does not help here. But the samples have been read before, and the film shows the rest. */
const NO_AI: readonly ErrorCode[] = ["region", "daily_limit"];

export function ErrorNote({
  error,
  language,
  where,
  children,
}: {
  error: AppError;
  language: LanguageCode;
  where?: string;
  children?: ReactNode;
}) {
  const t = translator(language);
  const text = errorText(language, error.code);
  // What the model saw helps ("This is a photo of a receipt"). Page counts and the like do too.
  const showDetail = error.detail && ["not_a_form", "unreadable"].includes(error.code);
  return (
    <div className="error-note" role="alert">
      <LookIcon />
      <div>
        <h3>{where ? `${where}: ${text.title}` : text.title}</h3>
        <p>{text.help}</p>
        {NO_AI.includes(error.code) && (
          <p>
            {t("samplesStillOpen")}{" "}
            <a className="link" href={FILM} target="_blank" rel="noreferrer">
              {t("watchFilm")}
            </a>
          </p>
        )}
        {showDetail && (
          <p className="error-detail" lang="en" dir="ltr">
            {error.detail}
          </p>
        )}
        {children && <div className="row">{children}</div>}
      </div>
    </div>
  );
}
