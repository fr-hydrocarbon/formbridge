"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ServiceStatus } from "@/app/api/status/route";
import { explain, scan } from "@/lib/client/api";
import type { PageDraft } from "@/lib/client/pages";
import { readForm, type PageProgress } from "@/lib/client/reader";
import type { UsageRecord } from "@/lib/ai/models";
import { joinFinePrint } from "@/lib/form/fine-print";
import type { Answers, Explanation, FinePrint, FormDoc, FormField } from "@/lib/form/schema";
import { reopen, type Reading } from "@/lib/form/review";
import { seedAnswers } from "@/lib/form/state";
import { isLanguage, LANGUAGES, languagesOfBrowser, type LanguageCode } from "@/lib/i18n/languages";
import { interfaceLanguage, loadLanguage, translator } from "@/lib/i18n/strings";
import type { Sample } from "@/lib/samples";
import { AddForm } from "./AddForm";
import { Banner, goOnFrom, Header } from "./common";
import type { ScanState } from "./FinePrint";
import { Finish } from "./Finish";
import { Interview } from "./Interview";
import { ReadingScreen } from "./ReadingScreen";
import { Review } from "./Review";
import { useInterview } from "./useInterview";
import { useSteps, type Step } from "./useSteps";
import { Welcome } from "./Welcome";

/**
 * The language that was chosen in this tab. Phones often load a tab again after the camera, and then
 * nobody should have to find their language a second time. Some browsers forbid to keep anything.
 */
const CHOSEN = "formbridge-language";
const remember = (code: LanguageCode) => {
  try {
    sessionStorage.setItem(CHOSEN, code);
  } catch {}
};
const remembered = (): LanguageCode | null => {
  try {
    const code = sessionStorage.getItem(CHOSEN) ?? "";
    return isLanguage(code) ? code : null;
  } catch {
    return null;
  }
};

/** Everything lives in this tab. Closing it, or "Start over", removes the form and the answers. */
export function App({ samples }: { samples: readonly Sample[] }) {
  const [language, setLanguage] = useState<LanguageCode>("en");
  /** The languages that the browser names. They stand at the top of the list. */
  const [named, setNamed] = useState<readonly LanguageCode[]>([]);
  /** The language that was tapped, while its texts are on the way. */
  const [opening, setOpening] = useState<LanguageCode | null>(null);
  /** The language that was tapped, if its texts did not arrive. */
  const [missing, setMissing] = useState<LanguageCode | null>(null);
  const [pages, setPages] = useState<PageDraft[]>([]);
  const [progress, setProgress] = useState<Record<number, PageProgress>>({});
  const [form, setForm] = useState<FormDoc | null>(null);
  const [missed, setMissed] = useState<FormField[]>([]);
  /** Before the person decided anything, so that every decision can be taken back. */
  const [firstReading, setFirstReading] = useState<Reading | null>(null);
  /** The pages it was read from, and the language of the words around it. */
  const [source, setSource] = useState<{ pages: readonly PageDraft[]; language: LanguageCode } | null>(null);
  const isRead = form !== null && source !== null && pages.length === source.pages.length && pages.every((page, i) => page === source.pages[i]);
  const [decoys, setDecoys] = useState({ planted: 0, caught: 0 });
  const [explanations, setExplanations] = useState<Record<string, Explanation>>({});
  /** The request for them is over. What is missing now does not come any more. */
  const [isExplained, setIsExplained] = useState(false);
  /** The fine print of each page, once it has been read. */
  const [scans, setScans] = useState<Record<number, FinePrint | "failed">>({});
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
    const asked = languagesOfBrowser(navigator.languages);
    const own = remembered() ?? asked[0] ?? "en";
    void loadLanguage(own).then((arrived) => {
      if (hasChosen.current) return;
      setNamed(asked); // In the same moment as the language, so that the list moves only once.
      if (arrived) setLanguage(own);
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

  const { step, goTo, swapTo, goBack, startAgain } = useSteps((from, to) => {
    if (from === "reading") work.current?.abort();
    if (to === "interview") talk.goOn(); // Answers may have been changed on the last screen.
  });

  /** The part of the page to go on from after the next change, if it is not the heading of a new screen. */
  const landing = useRef<string | null>(null);
  /** Not only a state: while the page loads, one tap can be heard twice before anything is drawn again. */
  const onItsWay = useRef<LanguageCode | null>(null);
  const chooseLanguage = async (code: LanguageCode, place: string | null = null) => {
    if (code === onItsWay.current) return;
    hasChosen.current = true;
    onItsWay.current = code;
    setMissing(null);
    setOpening(code);
    const arrived = await loadLanguage(code);
    if (onItsWay.current !== code) return; // Another language was tapped in the meantime.
    onItsWay.current = null;
    setOpening(null);
    // Going on in English would only lose the people who cannot read it. They stay here and hear why.
    if (!arrived) return setMissing(code);
    remember(code);
    setLanguage(code);
    // Under "Change language" only the language changes. Where people had to find theirs first, it leads on.
    // So does English, because its page has no main button.
    const isOnlyChange = language !== "en" && code !== "en" && code !== language;
    landing.current = isOnlyChange ? "main h1" : place;
    if (!isOnlyChange) goTo("add");
  };
  // On a slow line, people tap a language before the app is there. The page has kept that tap
  // (app/page.tsx), so the button is tapped once more. From now on the app hears every tap itself.
  useEffect(() => {
    const page = window as Window & { earlyTap?: string | null };
    const early = page.earlyTap;
    page.earlyTap = null;
    if (early) document.querySelector<HTMLElement>(`.language[lang="${early}"]`)?.click();
  }, []);

  const explainAll = async (about: FormDoc, fields: readonly FormField[], signal: AbortSignal) => {
    try {
      await explain(about, fields, language, signal, (batch, used) => {
        setExplanations((now) => ({ ...now, ...batch }));
        addUsage(used);
      });
    } catch {
      // Explanations help, but the form can be completed without them. The screen says when one is missing.
    }
  };

  /** Reads the fine print. A page of instructions counts too: it may say what to bring. */
  const scanPages = (all: readonly PageDraft[], numbers: readonly number[], fields: readonly FormField[], signal: AbortSignal) => {
    setScans((now) => Object.fromEntries(Object.entries(now).filter(([n]) => !numbers.includes(Number(n)))));
    for (const number of numbers) {
      const own = fields.filter((f) => f.page === number);
      const finish = (result: FinePrint | "failed") => signal.aborted || setScans((now) => ({ ...now, [number]: result }));
      void scan(all[number - 1]!, number, all.length, own, language, signal).then(
        ({ finePrint, usage: used }) => {
          addUsage(used);
          finish(finePrint);
        },
        () => finish("failed"),
      );
    }
  };

  /** Everything that is said about the form, in the person's language. The form itself stays as it was read. */
  const tellAbout = ({ form: about, missed: also }: Reading, all: readonly PageDraft[], signal: AbortSignal) => {
    setExplanations({});
    setIsExplained(false);
    void explainAll(about, [...about.fields, ...also], signal).then(() => signal.aborted || setIsExplained(true));
    scanPages(all, all.map((_, i) => i + 1), about.fields, signal);
  };

  /**
   * The same pages are not read twice. Whoever went back, perhaps by accident, finds the reading and every
   * decision again. If they went back for another language, only the words around the form change.
   */
  const showAgain = () => {
    goTo("review");
    if (!source || !firstReading || source.language === language) return;
    work.current?.abort();
    const controller = new AbortController();
    work.current = controller;
    setSource({ ...source, language });
    tellAbout(firstReading, pages, controller.signal);
  };

  const read = async (drafts: PageDraft[]) => {
    work.current?.abort();
    const controller = new AbortController();
    work.current = controller;
    talk.reset();
    setForm(null);
    setAnswers({});
    setExplanations({});
    setScans({});
    setProgress(Object.fromEntries(drafts.map((_, i) => [i + 1, { stage: "waiting", found: 0, error: null }])));
    if (step === "reading") swapTo("reading");
    else goTo("reading");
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
      setFirstReading({ form: result.form, missed: result.missed });
      setSource({ pages: result.pages, language });
      setDecoys(result.decoys);
      addUsage(result.usage);
      swapTo("review");
      tellAbout(result, result.pages, controller.signal);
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
    setFirstReading(null);
    setSource(null);
    setMissed([]);
    setExplanations({});
    setScans({});
    setAnswers({});
    setUsage([]);
    startAgain();
  };

  /** Takes a decision back. What came onto the form because of it goes as well. */
  const reopenDecision = (ids: readonly string[]) => {
    if (!form || !firstReading) return;
    const now = reopen(firstReading, { form, missed }, ids);
    setForm(now.form);
    setMissed([...now.missed]);
    setAnswers((all) => Object.fromEntries(Object.entries(all).filter(([id]) => !ids.includes(id))));
  };

  const startQuestions = () => {
    if (!form) return;
    // Keeps answers from an earlier round if the person went back to the review.
    setAnswers((now) => ({ ...seedAnswers(form), ...now }));
    goTo("interview");
    talk.begin();
  };

  const failedScans = pages.flatMap((_, i) => (scans[i + 1] === "failed" ? [i + 1] : []));
  const small = {
    finePrint: joinFinePrint(Object.values(scans).filter((s) => s !== "failed")),
    scan: {
      waiting: pages.some((_, i) => !scans[i + 1]),
      failed: failedScans,
      onRetry: () => form && work.current && scanPages(pages, failedScans, form.fields, work.current.signal),
    } satisfies ScanState,
  };

  // The browser does nothing by itself when only the content changes. So the tab gets the name of the
  // new screen, and the keyboard and screen readers go on from its heading, not from the top.
  const lastStep = useRef(step);
  const heading = { welcome: null, add: t("addTitle"), reading: t("readingTitle"), review: t("reviewTitle"), interview: t("yourAnswers"), finish: t("download") }[step];
  const line = shown === "en" ? "paper forms, in your language" : t("tagline").replace("\n", " ");
  const title = heading ? `${heading} · FormBridge` : `FormBridge: ${line}`;
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => {
    const wanted = landing.current;
    if (lastStep.current === step && !wanted) return;
    landing.current = null;
    lastStep.current = step;
    const find = (selector: string) => document.querySelector<HTMLElement>(selector);
    const place = (wanted && find(wanted)) || find("main h1") || find("main");
    if (wanted) place?.scrollIntoView({ block: "start" });
    // A text box that has the cursor already is an even better place.
    if (place && (wanted || !document.activeElement?.closest("main"))) goOnFrom(place);
  }, [step, language]);

  const canGoBack: readonly Step[] = ["add", "review", "interview"];
  const common = { t, language };

  return (
    <div className="app" lang={shown} dir={LANGUAGES[shown].dir}>
      <Header
        {...common}
        step={step}
        onBack={canGoBack.includes(step) ? goBack : null}
        onLanguage={
          step === "add"
            ? () => {
                landing.current = ".choose";
                goBack();
              }
            : null
        }
        onStartOver={step === "welcome" || step === "add" ? null : startOver}
      />
      <Banner language={language} />
      {service.scripted && (
        <p className="test-mode" lang="en" dir="ltr">
          Test mode: scripted answers, not from an AI
        </p>
      )}

      {step === "welcome" && (
        <Welcome
          {...common}
          named={named}
          opening={opening}
          missing={missing}
          isFree={service.free}
          onChoose={(code) => void chooseLanguage(code)}
          onSample={() => void chooseLanguage(language, ".samples h2")}
        />
      )}
      {step === "add" && (
        <AddForm
          {...common}
          pages={pages}
          samples={samples}
          problem={service.problem}
          isFree={service.free}
          isRead={isRead}
          onPages={setPages}
          onRead={() => (isRead ? showAgain() : void read(pages))}
        />
      )}
      {step === "reading" && (
        <ReadingScreen
          {...common}
          pages={pages}
          progress={progress}
          onRetry={() => void read(pages)}
          onBack={goBack}
          onRemovePage={(index) => {
            const rest = pages.filter((_, i) => i !== index);
            setPages(rest);
            void read(rest);
          }}
        />
      )}
      {step === "review" && form && firstReading && (
        <Review
          {...common}
          read={firstReading}
          form={form}
          pages={pages}
          missed={missed}
          decoys={decoys}
          explanations={explanations}
          isExplained={isExplained}
          {...small}
          onForm={setForm}
          onMissed={setMissed}
          onReopen={reopenDecision}
          onStartOver={startOver}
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
          finePrint={small.finePrint}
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
          {...small}
          usage={usage}
          isFree={service.free}
          onEdit={talk.edit}
          onBack={goBack}
        />
      )}
    </div>
  );
}
