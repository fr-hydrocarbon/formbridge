"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { PageDraft } from "@/lib/client/pages";
import { displayValue } from "@/lib/form/mask";
import type { Answers, Box, FormDoc, FormField } from "@/lib/form/schema";
import { handsOff, isTaken } from "@/lib/form/state";
import { chosenOptions, textForPaper } from "@/lib/form/values";
import { directionOf } from "@/lib/i18n/languages";
import { fitText, MAX_SIZE, MIN_SIZE, paperFor, type Measure } from "@/lib/pdf/layout";

export type Marker = { id: string; number: number; tone: "agree" | "look" | "you" | "other" };

/** `sinks` is how steep the printed line is on a tilted photo, as height for each step to the right. */
const place = (box: Box, sinks = 0): CSSProperties => ({
  left: `${box.x1 * 100}%`,
  top: `${box.y1 * 100}%`,
  width: `${(box.x2 - box.x1) * 100}%`,
  height: `${(box.y2 - box.y1) * 100}%`,
  ...(sinks ? { transform: `rotate(${Math.atan(sinks)}rad)`, transformOrigin: "50% 100%" } : {}),
});

/**
 * Where the choices of a question end, words and all, as a part of the page. The words begin behind the
 * box, or before it on a form that is read from right to left. The number of the question goes behind them.
 */
function endOfChoices({ box, options }: FormField, isRightToLeft: boolean): number {
  const letter = 0.0095;
  return Math.max(box!.x2, ...options.map((o) => (o.box ? o.box.x2 + (isRightToLeft ? 0 : letter * (o.label.length + 1)) : 0)));
}

/** How far beside a question a tap can land and still mean it, in pixels. */
const REACH = 20;

/**
 * On a phone the marks are smaller than a finger, and some lie close together. So a tap on the page means the question
 * that is nearest. Its number can stand outside of its line. A number that is hit counts more than a line that is hit.
 */
function nearestMark(page: HTMLElement, x: number, y: number): string | undefined {
  let nearest: HTMLElement | null = null;
  let least = REACH;
  for (const mark of page.querySelectorAll<HTMLElement>(".paper-marker")) {
    for (const part of [mark, mark.firstElementChild!]) {
      const { left, right, top, bottom } = part.getBoundingClientRect();
      const away = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom)) - (part === mark ? 0 : 1);
      if (away <= least) [nearest, least] = [mark, away];
    }
  }
  return nearest?.dataset.id;
}

/**
 * The person's own paper, with their answers appearing on it in blue ink. It can show the
 * whole page, or follow one question and zoom in on where it is. A close-up is for a small
 * frame, in which somebody wants to read what is written there.
 */
export function PagePaper({
  page,
  form,
  number,
  answers = {},
  markers = [],
  focusId = null,
  follow = false,
  isCloseUp = false,
  onPick,
  label,
}: {
  page: PageDraft;
  form: FormDoc;
  number: number;
  answers?: Answers;
  markers?: Marker[];
  focusId?: string | null;
  follow?: boolean;
  isCloseUp?: boolean;
  onPick?: (id: string) => void;
  label: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const focus = form.fields.find((f) => f.id === focusId && f.page === number) ?? null;
  const pageHeight = size.width * (page.height / page.width);
  const view = follow ? zoomOn(focus?.box ?? null, size, pageHeight, isCloseUp) : { scale: 1, x: 0, y: 0 };
  const fields = form.fields.filter((f) => f.page === number);
  const isRightToLeft = directionOf(form.language) === "rtl";
  const steepness = (field: FormField) => ((field.tilt ?? 0) * page.height) / page.width;

  return (
    <div ref={frame} className={`paper-frame ${follow ? "paper-frame--follow" : ""}`} role="group" aria-label={label}>
      <div
        className={isRightToLeft ? "paper-page is-rtl" : "paper-page"}
        dir="ltr"
        style={{
          aspectRatio: `${page.width} / ${page.height}`,
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
        }}
        // With marks, the page is a picture to look at and to tap on. The list beside it says the same in words.
        aria-hidden={onPick ? true : undefined}
        onClick={
          onPick &&
          ((event) => {
            const id = nearestMark(event.currentTarget, event.clientX, event.clientY);
            if (id) onPick(id);
          })
        }
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a local blob, there is nothing to optimise */}
        <img src={page.url} alt="" draggable={false} />
        {focus?.box && <span className="paper-focus" style={place(focus.box, steepness(focus))} />}
        {fields.map((field) => (
          <Ink key={field.id} field={field} form={form} answers={answers} page={page} width={size.width} sinks={steepness(field)} />
        ))}
        {markers.map((marker) => {
          const field = fields.find((f) => f.id === marker.id);
          const box = field?.box;
          if (!box) return null;
          const wide = box.x2 - box.x1;
          const isTick = wide < 0.04;
          const end = !isTick && field.options.length > 0 ? endOfChoices(field, isRightToLeft) : 1;
          return (
            <span
              key={marker.id}
              data-id={marker.id}
              className={[
                "paper-marker",
                `paper-marker--${marker.tone}`,
                isTick ? "paper-marker--tick" : end < 0.95 && "paper-marker--choices",
                marker.id === focusId && "is-focus",
              ]
                .filter(Boolean)
                .join(" ")}
              style={place(box, steepness(field))}
            >
              <span style={end < 0.95 ? { left: `calc(${((end - box.x1) / wide) * 100}% + 0.25em)` } : undefined}>{marker.number}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Zooms so the question's space fills most of the view, but never past the page edges. */
function zoomOn(box: Box | null, frame: { width: number; height: number }, pageHeight: number, isCloseUp: boolean) {
  if (!frame.width || !pageHeight) return { scale: 1, x: 0, y: 0 };
  if (!box) {
    const scale = Math.min(1, frame.height / pageHeight);
    return { scale, x: (frame.width * (1 - scale)) / 2, y: 0 };
  }
  const wide = box.x2 - box.x1;
  // In a close-up, the page is at least 640 pixels wide, on a phone too. Handwriting can be read then.
  const scale = isCloseUp ? Math.min(1 / (wide * 1.1), Math.max(2, 640 / frame.width)) : Math.min(2.4, 1 / Math.max(0.5, Math.min(1, wide * 1.5)));
  const clamp = (offset: number, view: number, content: number) => Math.min(0, Math.max(view - content, offset));
  const centreX = ((box.x1 + box.x2) / 2) * frame.width * scale;
  const centreY = ((box.y1 + box.y2) / 2) * pageHeight * scale;
  return {
    scale,
    x: clamp(frame.width / 2 - centreX, frame.width, frame.width * scale),
    y: clamp(frame.height * (isCloseUp ? 0.5 : 0.46) - centreY, frame.height, pageHeight * scale),
  };
}

/** Roughly how wide the letters are. Good enough to choose a size at which the answer fits. */
const measure: Measure = (text, size) => text.length * size * 0.56;

/** One answer. It gets the size that it will have on the printed page, so nothing looks cut off here that fits there. */
function Ink({
  field,
  form,
  answers,
  page,
  width,
  sinks,
}: {
  field: FormField;
  form: FormDoc;
  answers: Answers;
  page: PageDraft;
  /** Of the page on the screen, in pixels. */
  width: number;
  sinks: number;
}) {
  const answer = answers[field.id];
  if (!answer || answer.status !== "answered" || answer.via === "on_form" || handsOff(field) || isTaken(field)) return null;

  if (field.type === "checkbox") return answer.value === "yes" && field.box ? <Cross box={field.box} /> : null;
  const chosen = chosenOptions(field, answer.value);
  if (chosen.length) {
    return chosen.map((label) => {
      const box = field.options.find((o) => o.label === label)?.box;
      return box ? <Cross key={label} box={box} /> : null;
    });
  }
  if (!field.box) return null;

  const text = displayValue(field, textForPaper(field, answer.value, form.language));
  const { frame } = paperFor(page);
  const space = { width: (field.box.x2 - field.box.x1) * frame.width, height: (field.box.y2 - field.box.y1) * frame.height };
  const onScreen = (points: number) => (points * width) / frame.width;
  const characters = [...text.replace(/[\s\-/.()]/g, "")];
  if (field.cells && characters.length <= field.cells) {
    return (
      <span
        className="ink ink--cells"
        style={{ ...place(field.box, sinks), fontSize: onScreen(Math.min(MAX_SIZE, space.height * 0.8, (space.width / field.cells) * 1.3)) }}
      >
        {Array.from({ length: field.cells }, (_, i) => (
          <span key={i}>{characters[i] ?? ""}</span>
        ))}
      </span>
    );
  }
  const fitted = fitText(text, space.width - 4, space.height, measure) ?? { size: MIN_SIZE, lines: [text] };
  const alignItems = space.height > fitted.size * 3 ? "flex-start" : undefined; // In a tall space, writing starts at the top.
  return (
    <span className="ink" dir={directionOf(form.language)} style={{ ...place(field.box, sinks), fontSize: onScreen(fitted.size), alignItems }}>
      {fitted.lines.join("\n")}
    </span>
  );
}

const Cross = ({ box }: { box: Box }) => (
  <svg className="ink-cross" style={place(box)} viewBox="0 0 20 20" aria-hidden="true">
    <path d="M3 3l14 14M17 3 3 17" />
  </svg>
);
