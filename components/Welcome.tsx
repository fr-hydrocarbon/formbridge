"use client";

import { useEffect, useState } from "react";
import { LANGUAGES, LANGUAGE_CODES, type LanguageCode } from "@/lib/i18n/languages";
import type { Translate } from "@/lib/i18n/strings";

/** "Choose your language", for people who cannot read it in English. */
const CHOOSE = ["Elija su idioma", "اختر لغتك", "选择您的语言", "Chọn ngôn ngữ", "अपनी भाषा चुनें", "আপনার ভাষা বেছে নিন"];
const CHOOSE_CODES: LanguageCode[] = ["es", "ar", "zh", "vi", "hi", "bn"];

/** One question from a paper form, asked the way FormBridge asks it. */
const ASKED: { code: LanguageCode; question: string; said: string }[] = [
  { code: "es", question: "¿En qué fecha nació?", said: "el 3 de mayo de 1988" },
  { code: "ar", question: "ما هو تاريخ ميلادك؟", said: "٣ مايو ١٩٨٨" },
  { code: "zh", question: "您的出生日期是哪天？", said: "1988年5月3日" },
  { code: "bn", question: "আপনার জন্ম তারিখ কত?", said: "৩ মে ১৯৮৮" },
];

export function Welcome({
  t,
  opening,
  onChoose,
}: {
  t: Translate;
  opening: LanguageCode | null;
  onChoose: (code: LanguageCode) => void;
}) {
  return (
    <main className="welcome">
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
          <p className="lead">{t("intro")}</p>
          <h2 className="choose">{t("chooseLanguage")}</h2>
          <p className="choose-all">
            {CHOOSE.map((text, i) => (
              <span key={text} lang={CHOOSE_CODES[i]}>
                {text}
              </span>
            ))}
          </p>
          <div className="languages">
            {LANGUAGE_CODES.map((code) => (
              <button
                key={code}
                type="button"
                lang={code}
                className="language"
                disabled={opening !== null}
                aria-busy={opening === code}
                onClick={() => onChoose(code)}
              >
                {LANGUAGES[code].native}
              </button>
            ))}
          </div>
        </div>
        <Crossing />
      </section>

      <section className="triplicate" aria-label="FormBridge">
        <article className="copy copy--white">
          <h3>{t("whiteTitle")}</h3>
          <p>{t("whiteText")}</p>
        </article>
        <article className="copy copy--canary">
          <h3>{t("canaryTitle")}</h3>
          <p>{t("canaryText")}</p>
        </article>
        <article className="copy copy--pink">
          <h3>{t("pinkTitle")}</h3>
          <p>{t("pinkText")}</p>
        </article>
      </section>
    </main>
  );
}

/** The idea in one picture: people answer in their own words, and it lands in the right box. */
function Crossing() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setTurn((n) => (n + 1) % ASKED.length), 4200);
    return () => clearInterval(timer);
  }, []);
  const asked = ASKED[turn]!;

  return (
    <div className="crossing" aria-hidden="true">
      <div className="crossing-stack">
        <div className="crossing-form" lang="en" dir="ltr">
          <strong>PATIENT REGISTRATION</strong>
          <span className="blank">
            <i>Last name, first name</i>
            <b>López, María</b>
          </span>
          <span className="blank blank--now">
            <i>Date of birth (MM/DD/YYYY)</i>
            <b key={turn} className="writes">
              05/03/1988
            </b>
          </span>
          <span className="blank">
            <i>Do you need an interpreter?</i>
            <span className="ticks">
              <s className="is-ticked" /> Yes <s /> No
            </span>
          </span>
          <span className="blank">
            <i>Insurance member ID</i>
            <b />
          </span>
          <span className="blank blank--sign">
            <i>Patient signature</i>
            <b />
          </span>
        </div>
      </div>
      <div key={turn} className="crossing-slip" lang={asked.code} dir={LANGUAGES[asked.code].dir}>
        <span>{asked.question}</span>
        <em>{asked.said}</em>
        <svg className="crossing-arrow" viewBox="0 0 150 74">
          <path className="draws" d="M138 4C140 44 90 66 14 52" pathLength={1} />
          <path className="appears" d="M30 38L12 52l20 13" />
        </svg>
      </div>
    </div>
  );
}
