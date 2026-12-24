import { describe, expect, it } from "vitest";
import { pickVoice } from "@/lib/client/speech";
import type { LanguageCode } from "@/lib/i18n/languages";

const voice = (lang: string, name: string, localService = true) => ({ lang, name, localService, voiceURI: name });
const spain = voice("es-ES", "Helena");
const mexico = voice("es_MX", "Paulina");
const online = voice("es-MX", "Microsoft Dalia Online (Natural)", false);
const pick = (voices: ReturnType<typeof voice>[], language: LanguageCode = "es") => pickVoice(voices, language)?.name ?? null;

describe("the voice that reads aloud", () => {
  it("lives on the device, because a question can repeat what the person said", () => {
    expect(pick([online])).toBeNull();
    expect(pick([online, spain])).toBe("Helena");
  });

  it("sounds like the people around, if there is a choice", () => {
    expect(pick([spain, mexico])).toBe("Paulina");
  });

  it("speaks the language of the text, whatever the browser calls it", () => {
    expect(pick([voice("en-US", "Samantha")])).toBeNull();
    expect(pick([voice("fil-PH", "Angelo")], "tl")).toBe("Angelo");
    expect(pick([voice("zh-HK", "Sinji"), voice("zh-TW", "Meijia")], "zh")).toBe("Meijia"); // Cantonese is another language.
    expect(pick([voice("en-GB", "Hazel"), voice("en-US", "Samantha")], "en")).toBe("Samantha");
    expect(pick([], "ht")).toBeNull();
  });
});