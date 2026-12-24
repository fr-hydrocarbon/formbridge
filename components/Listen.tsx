"use client";

import { useEffect, useRef, useState } from "react";
import { hush, speak, useVoice } from "@/lib/client/speech";
import type { ScreenProps } from "./common";
import { SpeakerIcon, StopIcon } from "./icons";

/** Reads a text aloud. Only there if the device has a voice for the language. */
export function Listen({
  t,
  language,
  text,
  withLabel = false,
}: ScreenProps & { text: string; withLabel?: boolean }) {
  const voice = useVoice(language);
  const [playing, setPlaying] = useState<string | null>(null);
  const isPlaying = playing === text;
  const latest = useRef(false);

  useEffect(() => {
    latest.current = isPlaying;
  }, [isPlaying]);
  // The text is gone from the screen, so nobody should go on hearing it.
  useEffect(() => () => void (latest.current && hush()), [text]);

  if (!voice) return null;
  const name = t(isPlaying ? "stopListening" : "listen");
  return (
    <button
      type="button"
      className={`listen${withLabel ? " listen--label" : ""}`}
      aria-label={withLabel ? undefined : name}
      title={withLabel ? undefined : name}
      onClick={(event) => {
        event.stopPropagation();
        if (isPlaying) return hush();
        setPlaying(text);
        speak(text, voice, () => setPlaying((now) => (now === text ? null : now)));
      }}
    >
      {isPlaying ? <StopIcon /> : <SpeakerIcon />}
      {withLabel && name}
    </button>
  );
}