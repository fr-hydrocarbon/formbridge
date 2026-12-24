import { AppError } from "@/lib/errors";
import type { Answers, Explanation, FinePrint, FormDoc } from "@/lib/form/schema";
import { LANGUAGES, type LanguageCode } from "@/lib/i18n/languages";
import { ENGLISH_DISCLAIMER, interfaceLanguage, sheetWords } from "@/lib/i18n/strings";
import type { PageDraft } from "./pages";
import { paintInBrowser } from "./painter";

const load = () => Promise.all([import("@/lib/pdf/build"), fetchBytes("/fonts/NotoSans-Regular.ttf"), fetchBytes("/fonts/NotoSans-Bold.ttf")]);
let tools: ReturnType<typeof load> | null = null;

/**
 * Fetches what is needed to make the PDF. The last screen calls this when it opens, so the first
 * screens stay light on a slow phone, and the PDF can still be made if the connection breaks.
 */
export async function prepareDownload(): ReturnType<typeof load> {
  tools ??= load();
  try {
    return await tools;
  } catch (error) {
    tools = null; // So that the next try asks again.
    throw new AppError("offline", null, { cause: error });
  }
}

/** Makes the finished PDF on this device and hands it to the browser as a download. */
export async function downloadFilledForm(options: {
  pages: readonly PageDraft[];
  form: FormDoc;
  answers: Answers;
  explanations: Record<string, Explanation>;
  finePrint: FinePrint;
  scanFailed: boolean;
  language: LanguageCode;
}): Promise<{ notPlaced: string[] }> {
  const { pages, form, answers, explanations, finePrint, scanFailed, language } = options;
  const [{ buildFilledPdf }, regular, bold] = await prepareDownload();
  const { bytes, notPlaced } = await buildFilledPdf({
    pages: pages.map((p) => ({ image: { bytes: p.bytes, type: p.type, width: p.width, height: p.height }, pdf: p.pdf })),
    form,
    answers,
    explanations,
    finePrint,
    scanFailed,
    translated: language !== "en",
    words: sheetWords(language),
    englishDisclaimer: ENGLISH_DISCLAIMER,
    rightToLeft: LANGUAGES[interfaceLanguage(language)].dir === "rtl",
    fonts: { regular, bold },
    paint: paintInBrowser,
  });

  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName(form.title);
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the file a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { notPlaced: [...notPlaced.keys()] };
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function fileName(title: string | null): string {
  const name = (title ?? "form")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 60);
  return `${name || "form"}-filled.pdf`;
}
