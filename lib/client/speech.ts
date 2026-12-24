import { useSyncExternalStore } from "react";
import type { LanguageCode } from "@/lib/i18n/languages";

/**
 * Reads texts aloud with the voices that the browser brings along. Some of them send the text to
 * a server first. A question can repeat something the person said, so only voices on the device
 * are used. Where there is none for a language, there is no button.
 */

type Voice = Pick<SpeechSynthesisVoice, "lang" | "name" | "localService" | "voiceURI">;

/** What people in the United States are most likely to be used to. */
const FAVOURITES: Partial<Record<LanguageCode, string[]>> = {
  en: ["en-us"],
  es: ["es-us", "es-mx"],
  pt: ["pt-br"],
  zh: ["zh-cn", "cmn-cn"],
};

/** Android writes "es_US", and Tagalog is called "fil" almost everywhere. */
const tagOf = (voice: Voice) => voice.lang.toLowerCase().replace(/_/g, "-").replace(/^fil\b/, "tl").replace(/^cmn\b/, "zh");

function speaks(voice: Voice, language: LanguageCode): boolean {
  const tag = tagOf(voice);
  // A voice for Hong Kong reads Cantonese, which is another language than the one in our texts.
  return tag.split("-")[0] === language && !(language === "zh" && tag.includes("-hk"));
}

export function pickVoice<V extends Voice>(voices: readonly V[], language: LanguageCode): V | null {
  const own = voices.filter((v) => v.localService && speaks(v, language));
  const favourite = (FAVOURITES[language] ?? []).flatMap((tag) => own.filter((v) => tagOf(v) === tag));
  return favourite[0] ?? own[0] ?? null;
}

const synthesis = () => (typeof window === "undefined" ? undefined : window.speechSynthesis);
const voices = () => synthesis()?.getVoices() ?? [];

/** Browsers load their voices in the background. Older versions of Safari never say when they are there. */
function onVoices(changed: () => void): () => void {
  const own = synthesis();
  own?.addEventListener?.("voiceschanged", changed);
  const timers = [300, 1500].map((ms) => setTimeout(changed, ms));
  return () => {
    own?.removeEventListener?.("voiceschanged", changed);
    timers.forEach(clearTimeout);
  };
}

/** The voice to use, or null if this device cannot read the language aloud. */
export function useVoice(language: LanguageCode): string | null {
  return useSyncExternalStore(
    onVoices,
    () => pickVoice(voices(), language)?.voiceURI ?? null,
    () => null,
  );
}

/** Chrome forgets a text that nothing points to, and then never says that it has finished. */
let current: SpeechSynthesisUtterance | null = null;

/** Stops whatever is being read, then reads this. `onEnd` is called once, however it ends. */
export function speak(text: string, voiceURI: string, onEnd: () => void): void {
  const voice = voices().find((v) => v.voiceURI === voiceURI);
  if (!voice) return onEnd();
  synthesis()!.cancel();
  const spoken = new SpeechSynthesisUtterance(text);
  Object.assign(spoken, { voice, lang: voice.lang, rate: 0.9 }); // A little slower than people talk.
  spoken.onend = spoken.onerror = () => {
    if (current === spoken) current = null;
    onEnd();
  };
  current = spoken;
  synthesis()!.speak(spoken);
}

export const hush = () => synthesis()?.cancel();