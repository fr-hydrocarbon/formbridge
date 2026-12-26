"use client";

import { Fragment } from "react";
import { isSuspicious } from "@/lib/form/fine-print";
import type { FinePrint, Flag, FormDoc, Reminder } from "@/lib/form/schema";
import type { LanguageCode } from "@/lib/i18n/languages";
import { RISK_TITLES } from "@/lib/i18n/strings";
import { InEnglish, type ScreenProps } from "./common";
import { HandIcon, LookIcon } from "./icons";
import { Listen } from "./Listen";

/** How the scan is doing. A page that failed has to be named, or silence would look like "nothing to worry about". */
export type ScanState = { waiting: boolean; failed: number[]; onRetry: () => void };

const textFor = (language: LanguageCode, item: Reminder) => (language === "en" ? item.english : item.translated);

/** Why to stop here: what kind of thing it is, and what it means for the person. With English below it, a helper understands it too. */
export const Reasons = ({ t, language, flags, withEnglish = false }: ScreenProps & { flags: readonly Flag[]; withEnglish?: boolean }) =>
  flags.map((flag) => (
    <Fragment key={`${flag.kind} ${flag.quote}`}>
      <p className="reason" lang={language} dir="auto">
        <b>{t(RISK_TITLES[flag.kind])}</b>
        {textFor(language, flag)} <Listen t={t} language={language} text={`${t(RISK_TITLES[flag.kind])}. ${textFor(language, flag)}`} />
      </p>
      {withEnglish && <InEnglish text={flag.english} shown={textFor(language, flag)} />}
    </Fragment>
  ));

/** Sentences on the page that belong to no question of their own. If they could not be read, the top of the screen says so. */
export function LooseFlags({
  t,
  language,
  formLanguage,
  flags,
  scan,
  isSuspect,
}: ScreenProps & { formLanguage: string; flags: readonly Flag[]; scan: ScanState; isSuspect: boolean }) {
  if (flags.length === 0 && !scan.waiting) return null;
  return (
    <section>
      <h2 className="group group--you">
        <HandIcon />
        {t("finePrint")} {flags.length > 0 && `(${flags.length})`}
      </h2>
      {scan.waiting && <ScanNote t={t} scan={scan} isSuspect={isSuspect} />}
      <ul className="fields">
        {flags.map((flag) => (
          <li key={`${flag.page} ${flag.kind} ${flag.quote}`} className="field field--quote">
            <div className="field-body">
              <q lang={formLanguage} dir="auto">
                {flag.quote}
              </q>
              <Reasons t={t} language={language} flags={[flag]} withEnglish />
              <p className="field-facts">{t("page", { n: flag.page })}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Still reading", or which page could not be read. */
export function ScanNote({ t, scan, isSuspect }: Pick<ScreenProps, "t"> & { scan: ScanState; isSuspect: boolean }) {
  if (scan.waiting) {
    return (
      <p className="working" role="status">
        {t("finePrintWait")}
      </p>
    );
  }
  if (scan.failed.length === 0) return null;
  return (
    <div className="scan-failed" role="alert">
      <p>
        {t("finePrintFailed")} {!isSuspect && t("readItYourself")}
      </p>
      <p>
        {scan.failed.map((n) => t("page", { n })).join(" · ")}{" "}
        <button type="button" className="link" onClick={scan.onRetry}>
          {t("tryAgain")}
        </button>
      </p>
    </div>
  );
}

/** The scan names what it sees. When that adds up to a warning is decided in code. Some questions are enough without it. */
export function ScamWarning({ t, language, form, finePrint }: ScreenProps & { form: FormDoc; finePrint: FinePrint }) {
  if (!isSuspicious(form, finePrint)) return null;
  return (
    <div className="scam-warning">
      <LookIcon />
      {/* The button stands outside of the alert. A screen reader would say all of it again whenever the button changes. */}
      <div role="alert">
        <strong>{t("scamTitle")}</strong>
        <p>{t("scamText")}</p>
      </div>
      <Listen t={t} language={language} text={`${t("scamTitle")}. ${t("scamText")}`} withLabel />
    </div>
  );
}

/** What the form itself says about papers and dates. Nothing is added from general knowledge. */
export function Reminders({ t, language, formLanguage, finePrint }: ScreenProps & { formLanguage: string; finePrint: FinePrint }) {
  const { deadlines, toBring } = finePrint;
  if (deadlines.length + toBring.length === 0) return null;
  const list = (items: readonly Reminder[], className: string) => (
    <ul className={className}>
      {items.map((item) => (
        <li key={`${item.page} ${item.english}`}>
          <b lang={language} dir="auto">
            {textFor(language, item)}
          </b>
          <span>
            <q lang={formLanguage} dir="auto">
              {item.quote}
            </q>{" "}
            {t("page", { n: item.page })}
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <section className="copy copy--white">
      {deadlines.length > 0 && <h2>{t("byWhen")}</h2>}
      {deadlines.length > 0 && list(deadlines, "reminders")}
      {toBring.length > 0 && <h2>{t("bringThese")}</h2>}
      {toBring.length > 0 && list(toBring, "reminders reminders--tick")}
    </section>
  );
}