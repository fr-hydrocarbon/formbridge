import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ErrorCode } from "@/lib/errors";
import { RISK_KINDS } from "@/lib/form/schema";
import { inOrder, LANGUAGE_CODES, LANGUAGES, languagesOfBrowser, type LanguageCode } from "@/lib/i18n/languages";
import { LOST_CONNECTION } from "@/lib/i18n/offline";
import { errorText, interfaceLanguage, loadLanguage, sheetWords, translator, type StringKey } from "@/lib/i18n/strings";
import { errors, strings } from "@/lib/i18n/text/en";

/** Every text of a language with its name, and with the {placeholders} still in it. */
function textsOf(code: LanguageCode): Map<string, string> {
  const keep = { n: "{n}", done: "{done}", total: "{total}", price: "{price}" };
  const t = translator(code);
  return new Map([
    ...(Object.keys(strings) as StringKey[]).map((key) => [key, t(key, keep).replace(/[\u2068\u2069]/g, "")] as const),
    ...(Object.keys(errors) as ErrorCode[]).flatMap((key) => {
      const { title, help } = errorText(code, key);
      return [[`${key}, title`, title] as const, [`${key}, help`, help] as const];
    }),
  ]);
}

const TRANSLATED = LANGUAGE_CODES.filter((code) => code !== "en");
const SCRIPTS: Partial<Record<LanguageCode, RegExp>> = {
  ar: /\p{Script=Arabic}/u,
  ur: /\p{Script=Arabic}/u,
  zh: /\p{Script=Han}/u,
  hi: /\p{Script=Devanagari}/u,
  bn: /\p{Script=Bengali}/u,
  ko: /\p{Script=Hangul}/u,
  ru: /\p{Script=Cyrillic}/u,
  th: /\p{Script=Thai}/u,
};
/** Letters that look right but belong to the other language written in the same script. */
const FOREIGN: Partial<Record<LanguageCode, RegExp>> = { ar: /[یکہےگچپ]/u, ur: /[يكهةى]/u, ru: /[іїєґ]/iu };
const NAMES = ["FormBridge", "Gemini", "Google", "PDF", "JPEG", "HEIC", "Apple", "iPhone", "API"];
/** Apple writes its own name this way in Chinese. */
const named = (text: string, name: string) => text.includes(name) || (name === "Apple" && text.includes("苹果"));
const matches = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).sort();

beforeAll(async () => {
  await Promise.all(LANGUAGE_CODES.map(loadLanguage));
});

describe.each(TRANSLATED)("the texts in %s", (code) => {
  const compare = (problem: (own: string, english: string, key: string) => unknown) => {
    const english = textsOf("en");
    return [...textsOf(code)].filter(([key, own]) => problem(own, english.get(key)!, key)).map(([key, own]) => `${key}: ${own}`);
  };

  it("say something, without stray spaces", () => {
    expect(compare((own) => own.length === 0 || own !== own.trim() || / {2}| \n|\n /.test(own))).toEqual([]);
  });

  it("are not left in English", () => {
    const same = compare((own, english, key) => own === english && !["page", "no"].includes(key));
    expect(same).toEqual([]);
  });

  it("keep every placeholder, number and name", () => {
    expect(compare((own, english) => `${matches(own, /\{\w+\}/g)}` !== `${matches(english, /\{\w+\}/g)}`)).toEqual([]);
    expect(compare((own, english) => matches(english, /\d+/g).some((number) => !own.includes(number)))).toEqual([]);
    expect(compare((own, english) => NAMES.some((name) => english.includes(name) && !named(own, name)))).toEqual([]);
  });

  it("are in the right script", () => {
    const script = SCRIPTS[code];
    const foreign = FOREIGN[code];
    if (script) expect(compare((own) => !script.test(own))).toEqual([]);
    if (foreign) expect(compare((own) => foreign.test(own))).toEqual([]);
    const others = Object.values(SCRIPTS).filter((other) => other.source !== script?.source);
    expect(compare((own) => others.some((other) => other.test(own)))).toEqual([]);
  });

  it("fill the answer sheet", () => {
    const { page, risk, ...words } = sheetWords(code);
    expect(page(2)).toContain("2");
    expect(new Set(RISK_KINDS.map(risk)).size).toBe(RISK_KINDS.length);
    expect(Object.values(words).every((text) => text.length > 0 && !text.includes("{"))).toBe(true);
  });
});

describe("a price in the middle of a sentence", () => {
  it("stays in one piece when the sentence runs from right to left", () => {
    expect(translator("ar")("costFree", { price: "US$ 1.20" })).toContain("\u2068US$ 1.20\u2069");
    expect(translator("en")("costFree", { price: "US$ 1.20" })).toContain("about US$ 1.20.");
  });
});

describe("the languages of the first screen", () => {
  it("begin with those of the browser that the app speaks", () => {
    expect(languagesOfBrowser(["es-MX", "en"])).toEqual(["es", "en"]);
    expect(languagesOfBrowser(["de-DE", "fr-CA", "fr", "en"])).toEqual(["fr", "en"]);
    expect(languagesOfBrowser(["fil-PH"])).toEqual(["tl"]);
    expect(languagesOfBrowser(["zh-Hans-CN"])).toEqual(["zh"]);
    expect(languagesOfBrowser(["en-US", "es"])).toEqual(["en", "es"]);
    expect(languagesOfBrowser(["de", "constructor"])).toEqual([]);
    expect(languagesOfBrowser([])).toEqual([]);
  });

  it("stand in the list once, the language of the page first", () => {
    for (const page of LANGUAGE_CODES)
      for (const named of [[], ["ko", "en"], LANGUAGE_CODES] as const) {
        const list = inOrder(page, named);
        expect([...list].sort()).toEqual([...LANGUAGE_CODES].sort());
        expect(list[0]).toBe(page);
      }
    expect(inOrder("en", ["en", "ko"]).slice(0, 3)).toEqual(["en", "ko", "es"]);
    expect(inOrder("fr", ["ko", "en"]).slice(0, 4)).toEqual(["fr", "ko", "en", "es"]);
  });

  it("have an order that people can see: Latin letters from A to Z, then one script after the other", () => {
    const names = inOrder("en", []).map((code) => LANGUAGES[code].native);
    const latin = names.filter((name) => /^\p{Script=Latin}/u.test(name));
    expect(names.slice(0, latin.length)).toEqual([...latin].sort());
    const scripts = inOrder("en", []).slice(latin.length).map((code) => String(SCRIPTS[code]));
    const changes = scripts.filter((script, i) => script !== scripts[i - 1]);
    expect(changes).toHaveLength(new Set(scripts).size);
  });
});

describe("a language that cannot be downloaded", () => {
  it("is reported after three tries, and the buttons stay in English", async () => {
    vi.resetModules();
    vi.doMock("@/lib/i18n/text/ko", () => {
      throw new Error("offline");
    });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fresh = await import("@/lib/i18n/strings");
    expect(await fresh.loadLanguage("ko")).toBe(false);
    expect(fresh.translator("ko")("send")).toBe("Send");
    expect(fresh.interfaceLanguage("ko")).toBe("en");
    expect(warned).toHaveBeenCalledOnce();
    warned.mockRestore();
    vi.doUnmock("@/lib/i18n/text/ko");
  });

  it("arrives after all when the connection is back a moment later", async () => {
    vi.resetModules();
    let tries = 0;
    vi.doMock("@/lib/i18n/text/ko", async (original) => {
      if (++tries === 1) throw new Error("offline");
      return original();
    });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fresh = await import("@/lib/i18n/strings");
    expect(await fresh.loadLanguage("ko")).toBe(true);
    expect(tries).toBe(2);
    expect(fresh.interfaceLanguage("ko")).toBe("ko");
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
    vi.doUnmock("@/lib/i18n/text/ko");
  });

  it("can still say so, in the words of its own texts", () => {
    const own = LANGUAGE_CODES.map((code) => [code, errorText(code, "offline").title]);
    expect(LOST_CONNECTION).toEqual(Object.fromEntries(own));
  });

  it("is not confused with one that is there", async () => {
    expect(interfaceLanguage("ko")).toBe("ko");
    expect(await loadLanguage("ko")).toBe(true);
    expect(await loadLanguage("en")).toBe(true);
  });
});
