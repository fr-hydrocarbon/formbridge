"use client";

import type { ReactNode } from "react";
import type { AppError } from "@/lib/errors";
import { LANGUAGES, type LanguageCode } from "@/lib/i18n/languages";
import { ENGLISH_DISCLAIMER, errorText, translator, type Translate } from "@/lib/i18n/strings";
import { BackIcon, BrandMark, CameraIcon, CheckIcon, DownloadIcon, HandIcon, LanguageIcon, LookIcon, QuestionIcon } from "./icons";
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

export function Header({
  t,
  language,
  step,
  onBack,
  onLanguage,
  onStartOver,
}: ScreenProps & { step: Step; onBack: (() => void) | null; onLanguage: (() => void) | null; onStartOver: (() => void) | null }) {
  const now = STOPS.findIndex((stop) => stop.steps.includes(step));
  return (
    <header className="header">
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

/** On every screen, in English and in the person's language. */
export function Banner({ language }: { language: LanguageCode }) {
  const own = translator(language)("disclaimer");
  return (
    <aside className="banner" role="note">
      <HandIcon />
      <p>
        <span lang="en" dir="ltr">
          {ENGLISH_DISCLAIMER}
        </span>
        {own !== ENGLISH_DISCLAIMER && (
          <span lang={language} dir={LANGUAGES[language].dir}>
            {own}
          </span>
        )}
      </p>
    </aside>
  );
}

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
  const text = errorText(language, error.code);
  // What the model saw helps ("This is a photo of a receipt"). Page counts and the like do too.
  const showDetail = error.detail && ["not_a_form", "unreadable"].includes(error.code);
  return (
    <div className="error-note" role="alert">
      <LookIcon />
      <div>
        <h3>{where ? `${where}: ${text.title}` : text.title}</h3>
        <p>{text.help}</p>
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
