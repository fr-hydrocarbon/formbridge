"use client";

import type { Flag, Reminder } from "@/lib/form/schema";
import type { LanguageCode } from "@/lib/i18n/languages";
import { RISK_TITLES } from "@/lib/i18n/strings";
import type { ScreenProps } from "./common";
import { HandIcon } from "./icons";

/** How the scan is doing. A page that failed has to be named, or silence would look like "nothing to worry about". */
export type ScanState = { waiting: boolean; failed: number[]; onRetry: () => void };

const textFor = (language: LanguageCode, item: Reminder) => (language === "en" ? item.english : item.translated);

/** Why to stop here: what kind of thing it is, and what it means for the person. */
export const Reasons = ({ t, language, flags }: ScreenProps & { flags: readonly Flag[] }) =>
  flags.map((flag) => (
    <p key={`${flag.kind} ${flag.quote}`} className="reason" lang={language} dir="auto">
      <b>{t(RISK_TITLES[flag.kind])}</b>
      {textFor(language, flag)}
    </p>
  ));

/** Sentences on the page that belong to no question of their own. */
export function LooseFlags({
  t,
  language,
  formLanguage,
  flags,
  scan,
}: ScreenProps & { formLanguage: string; flags: readonly Flag[]; scan: ScanState }) {
  if (flags.length === 0 && !scan.waiting && scan.failed.length === 0) return null;
  return (
    <section>
      <h2 className="group group--you">
        <HandIcon />
        {t("finePrint")} {flags.length > 0 && `(${flags.length})`}
      </h2>
      {scan.waiting && (
        <p className="working" role="status">
          {t("finePrintWait")}
        </p>
      )}
      <ScanFailed t={t} scan={scan} />
      <ul className="fields">
        {flags.map((flag) => (
          <li key={`${flag.page} ${flag.kind} ${flag.quote}`} className="field field--quote">
            <div className="field-body">
              <q lang={formLanguage} dir="auto">
                {flag.quote}
              </q>
              <Reasons t={t} language={language} flags={[flag]} />
              <p className="field-facts">{t("page", { n: flag.page })}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ScanFailed({ t, scan }: Pick<ScreenProps, "t"> & { scan: ScanState }) {
  if (scan.failed.length === 0) return null;
  return (
    <div className="scan-failed" role="alert">
      <p>{t("finePrintFailed")}</p>
      <p>
        {scan.failed.map((n) => t("page", { n })).join(" · ")}{" "}
        <button type="button" className="link" onClick={scan.onRetry}>
          {t("tryAgain")}
        </button>
      </p>
    </div>
  );
}