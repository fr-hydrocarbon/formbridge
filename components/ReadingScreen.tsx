"use client";

import type { PageDraft } from "@/lib/client/pages";
import type { PageProgress } from "@/lib/client/reader";
import { ErrorNote, type ScreenProps } from "./common";
import { CheckIcon, LookIcon } from "./icons";

type LaneState = "waiting" | "working" | "done" | "failed";

/** Two lanes for each page, because two readers really are working on it. */
export function ReadingScreen({
  t,
  language,
  pages,
  progress,
  onRetry,
  onBack,
  onRemovePage,
}: ScreenProps & {
  pages: PageDraft[];
  progress: Record<number, PageProgress>;
  onRetry: () => void;
  onBack: () => void;
  onRemovePage: (index: number) => void;
}) {
  const failed = pages.map((_, i) => progress[i + 1]).some((p) => p?.stage === "failed");
  const running = pages.some((_, i) => !["done", "unchecked", "failed"].includes(progress[i + 1]?.stage ?? "waiting"));

  return (
    <main className="screen reading">
      <h1>{t("readingTitle")}</h1>
      <p className="lead">{t("readingHelp")}</p>
      <ol className={`reading-pages ${pages.length === 1 ? "reading-pages--one" : ""}`}>
        {pages.map((page, i) => {
          const now = progress[i + 1] ?? { stage: "waiting", found: 0, error: null };
          const first: LaneState =
            now.stage === "waiting" ? "waiting" : now.stage === "failed" ? "failed" : now.stage === "finding" || now.stage === "turning" ? "working" : "done";
          const second: LaneState =
            now.stage === "checking" ? "working" : now.stage === "done" ? "done" : now.stage === "unchecked" ? "failed" : "waiting";
          const count = now.found > 0 ? t("foundCount", { n: now.found }) : null;
          return (
            <li key={page.id} className="reading-page">
              <div className={`reading-paper ${first === "working" ? "is-read-first" : second === "working" ? "is-read-second" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob */}
                <img src={page.url} alt="" />
              </div>
              <div className="lanes">
                <h2>{t("page", { n: i + 1 })}</h2>
                <Lane
                  name={t("firstReader")}
                  state={first}
                  text={
                    count ??
                    (first === "waiting" ? t("waiting") : now.busy ? t("busyNow") : now.stage === "turning" ? t("turning") : t("finding"))
                  }
                />
                <Lane
                  name={t("secondReader")}
                  state={second}
                  text={
                    second === "working"
                      ? t(now.busy ? "busyNow" : "checking")
                      : t(second === "done" ? "checkedAll" : second === "failed" ? "checkFailed" : "waiting")
                  }
                />
                {now.stage === "failed" && now.error && (
                  <ErrorNote error={now.error} language={language}>
                    {!running && pages.length > 1 && (
                      <button type="button" className="button button--small" onClick={() => onRemovePage(i)}>
                        {t("removePage")}
                      </button>
                    )}
                  </ErrorNote>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {failed && !running && (
        <div className="row">
          <button type="button" className="button button--main" onClick={onRetry}>
            {t("tryAgain")}
          </button>
          <button type="button" className="button" onClick={onBack}>
            {t("goBack")}
          </button>
        </div>
      )}
    </main>
  );
}

const Lane = ({ name, state, text }: { name: string; state: LaneState; text: string }) => (
  <p className={`lane lane--${state}`} role="status">
    <i aria-hidden="true">{state === "done" ? <CheckIcon /> : state === "failed" ? <LookIcon /> : null}</i>
    <strong>{name}</strong>
    <span>{text}</span>
  </p>
);
