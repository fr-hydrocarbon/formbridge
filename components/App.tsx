"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ServiceStatus } from "@/app/api/status/route";
import { explain } from "@/lib/client/api";
import type { PageDraft } from "@/lib/client/pages";
import { readForm, type PageProgress } from "@/lib/client/reader";
import type { UsageRecord } from "@/lib/ai/models";
import type { Answers, Explanation, FormDoc, FormField } from "@/lib/form/schema";
import { seedAnswers } from "@/lib/form/state";
import { LANGUAGES, languageOfBrowser, type LanguageCode } from "@/lib/i18n/languages";
import { interfaceLanguage, loadLanguage, translator } from "@/lib/i18n/strings";
import type { Sample } from "@/lib/samples";
import { AddForm } from "./AddForm";
import { Banner, Header } from "./common";
import { Finish } from "./Finish";
import { Interview } from "./Interview";
import { ReadingScreen } from "./ReadingScreen";
import { Review } from "./Review";
import { useInterview } from "./useInterview";
import { Welcome } from "./Welcome";

type Step = "welcome" | "add" | "reading" | "review" | "interview" | "finish";

/** Everything lives in this tab. Closing it, or "Start over", removes the form and the answers. */
export function App({ samples }: { samples: readonly Sample[] }) {
  const [step, setStep] = useState<Step>("welcome");
  const [language, setLanguage] = useState<LanguageCode>("en");
  /** The language that was tapped, while its texts are on the way. */
  const [opening, setOpening] = useState<LanguageCode | null>(null);
  const [pages, setPages] = useState<PageDraft[]>([]);
  const [progress, setProgress] = useState<Record<number, PageProgress>>({});
  const [form, setForm] = useState<FormDoc | null>(null);
  const [missed, setMissed] = useState<FormField[]>([]);
  const [decoys, setDecoys] = useState({ planted: 0, caught: 0 });
  const [explanations, setExplanations] = useState<Record<string, Explanation>>({});
  const [answers, setAnswers] = useState<Answers>({});
  const [usage, setUsage] = useState<UsageRecord[]>([]);
  const [service, setService] = useState<ServiceStatus>({ problem: null, free: true, scripted: false });
  const work = useRef<AbortController | null>(null);
  const hasChosen = useRef(false);

  useEffect(() => {
    fetch("/api/status")
      .then((response) => response.json())
      .then(setService)
      .catch(() => {}); // Only decides on a warning. A real failure shows up where it happens.
  }, []);

  // A phone set to Spanish starts in Spanish. Every other language is still one tap away.
  useEffect(() => {
    const own = languageOfBrowser(navigator.languages);
    void loadLanguage(own).then(() => {
      if (!hasChosen.current) setLanguage(own);
    });
  }, []);

  const t = translator(language);
  const shown = interfaceLanguage(language);
  // Screen readers go by this, and browsers do not offer to translate what is already right.
  useEffect(() => {
    document.documentElement.lang = shown;
  }, [shown]);
  const addUsage = useCallback((more: UsageRecord[]) => setUsage((now) => [...now, ...more]), []);
  const talk = useInterview({ form, language, answers, onAnswers: setAnswers, onUsage: addUsage });

  // A closed tab loses the answers, so ask first. Phones often reload a tab after the camera.
  const hasWork = Object.keys(answers).length > 0;
  useEffect(() => {
    if (!hasWork) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasWork]);

  const goTo = (next: Step) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  const chooseLanguage = async (code: LanguageCode) => {
    hasChosen.current = true;
    setOpening(code);
    await loadLanguage(code);
    setOpening(null);
    setLanguage(code);
    goTo("add");
  };

  const explainAll = async (fields: readonly FormField[], signal: AbortSignal) => {
    try {
      await explain(fields, language, signal, (batch, used) => {
        setExplanations((now) => ({ ...now, ...batch }));
        addUsage(used);
      });
    } catch {
      // Explanations help, but the form can be completed without them. The screen says when one is missing.
    }
  };

  const read = async (drafts: PageDraft[]) => {
    work.current?.abort();
    const controller = new AbortController();
    work.current = controller;
    talk.reset();
    setForm(null);
    setAnswers({});
    setExplanations({});
    setProgress(Object.fromEntries(drafts.map((_, i) => [i + 1, { stage: "waiting", found: 0, error: null }])));
    goTo("reading");
    try {
      const result = await readForm(drafts, controller.signal, (page, change) =>
        setProgress((now) => ({
          ...now,
          [page]: { ...(now[page] ?? { stage: "waiting", found: 0, error: null }), ...change },
        })),
      );
      if (controller.signal.aborted) return;
      setPages(result.pages);
      setForm(result.form);
      setMissed(result.missed);
      setDecoys(result.decoys);
      addUsage(result.usage);
      goTo("review");
      void explainAll([...result.form.fields, ...result.missed], controller.signal);
    } catch {
      // Each page shows its own reason on the reading screen.
    }
  };

  const startOver = () => {
    if ((form || pages.length) && !window.confirm(t("startOverConfirm"))) return;
    work.current?.abort();
    talk.reset();
    pages.forEach((p) => URL.revokeObjectURL(p.url));
    setPages([]);
    setForm(null);
    setMissed([]);
    setExplanations({});
    setAnswers({});
    setUsage([]);
    goTo("welcome");
  };

  const startQuestions = () => {
    if (!form) return;
    // Keeps answers from an earlier round if the person went back to the review.
    setAnswers((now) => ({ ...seedAnswers(form), ...now }));
    goTo("interview");
    talk.begin();
  };

  const back: Partial<Record<Step, () => void>> = {
    add: () => goTo("welcome"),
    review: () => goTo("add"),
    interview: () => goTo("review"),
  };
  const common = { t, language };

  return (
    <div className="app" lang={shown} dir={LANGUAGES[shown].dir}>
      <Header
        {...common}
        onLanguage={step === "add" ? () => goTo("welcome") : null}
        onStartOver={step === "welcome" ? null : startOver}
      />
      <Banner language={language} />
      {service.scripted && (
        <p className="test-mode" lang="en" dir="ltr">
          Test mode: scripted answers, not from an AI
        </p>
      )}

      {back[step] && (
        <p className="back">
          <button type="button" className="link" onClick={back[step]}>
            {t("goBack")}
          </button>
        </p>
      )}

      {step === "welcome" && (
        <Welcome t={t} opening={opening} onChoose={(code) => void chooseLanguage(code)} />
      )}
      {step === "add" && (
        <AddForm
          {...common}
          pages={pages}
          samples={samples}
          problem={service.problem}
          isFree={service.free}
          onPages={setPages}
          onRead={() => void read(pages)}
        />
      )}
      {step === "reading" && (
        <ReadingScreen
          {...common}
          pages={pages}
          progress={progress}
          onRetry={() => void read(pages)}
          onBack={() => goTo("add")}
          onRemovePage={(index) => {
            const rest = pages.filter((_, i) => i !== index);
            setPages(rest);
            void read(rest);
          }}
        />
      )}
      {step === "review" && form && (
        <Review
          {...common}
          form={form}
          pages={pages}
          missed={missed}
          decoys={decoys}
          explanations={explanations}
          onForm={setForm}
          onMissed={setMissed}
          onNext={startQuestions}
        />
      )}
      {step === "interview" && form && (
        <Interview
          {...common}
          form={form}
          pages={pages}
          answers={answers}
          explanations={explanations}
          isFree={service.free}
          talk={talk}
          onFinish={() => goTo("finish")}
        />
      )}
      {step === "finish" && form && (
        <Finish
          {...common}
          form={form}
          pages={pages}
          answers={answers}
          explanations={explanations}
          usage={usage}
          isFree={service.free}
          onEdit={talk.edit}
          onBack={() => {
            goTo("interview");
            talk.goOn();
          }}
        />
      )}
    </div>
  );
}
