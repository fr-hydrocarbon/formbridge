"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type Step = "welcome" | "add" | "reading" | "review" | "interview" | "finish";
/** One screen in the browser's history, and how many of our screens lie before it. */
type Stop = { step: Step; depth: number };

const KEY = "formbridge";
const START: Stop = { step: "welcome", depth: 0 };
const here = (): Stop => (window.history.state as { [KEY]?: Stop } | null)?.[KEY] ?? START;

/**
 * Makes each screen a stop in the browser's history. Without this, "back" on a phone leaves
 * the app, and since nothing is stored, every answer would be gone.
 *
 * Only our own buttons lead forward, because they prepare the next screen. The browser's
 * "forward" is therefore undone.
 */
export function useSteps(onBack: (from: Step, to: Step) => void) {
  const [step, setStep] = useState<Step>(START.step);
  const now = useRef<Stop>(START);
  const hasBegun = useRef(false);
  const wentBackAt = useRef(-Infinity);
  const beforeBack = useRef(onBack);
  useEffect(() => {
    beforeBack.current = onBack;
  });

  const show = useCallback((stop: Stop) => {
    now.current = stop;
    wentBackAt.current = -Infinity; // It has arrived.
    setStep(stop.step);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    window.history.scrollRestoration = "manual"; // Every screen starts at its top.
    const { depth } = here();
    // After a reload the app starts again, and so does its history. Only once: in development React runs this twice.
    if (depth > 0 && !hasBegun.current) window.history.go(-depth);
    hasBegun.current = true;
    const onPopState = () => {
      const stop = here();
      const ahead = stop.depth - now.current.depth;
      if (ahead > 0) window.history.go(-ahead);
      if (ahead >= 0) return;
      beforeBack.current(now.current.step, stop.step);
      show(stop);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [show]);

  const enter = useCallback(
    (step: Step, how: "pushState" | "replaceState") => {
      const stop = { step, depth: now.current.depth + (how === "pushState" ? 1 : 0) };
      window.history[how]({ [KEY]: stop }, "");
      show(stop);
    },
    [show],
  );
  const goTo = useCallback((next: Step) => enter(next, "pushState"), [enter]);
  /** For a screen that nobody should come back to, such as the one that shows the reading. */
  const swapTo = useCallback((next: Step) => enter(next, "replaceState"), [enter]);
  /** The browser takes a moment to go back. A second tap in that moment could lead right out of the app. */
  const goBack = useCallback(() => {
    if (performance.now() - wentBackAt.current < 500) return;
    wentBackAt.current = performance.now();
    window.history.back();
  }, []);
  const startAgain = useCallback(() => {
    const { depth } = now.current;
    show(START);
    if (depth > 0) window.history.go(-depth);
  }, [show]);

  return { step, goTo, swapTo, goBack, startAgain };
}
