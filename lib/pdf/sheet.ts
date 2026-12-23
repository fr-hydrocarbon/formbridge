import type { Answers, Explanation, FormDoc, FormField } from "@/lib/form/schema";
import { handsOff, validateForm } from "@/lib/form/state";
import { textForPaper } from "@/lib/form/values";
import type { NotPlaced } from "./fill";
import type { ParagraphStyle, Pen } from "./pen";

/**
 * The answer sheet: the person's own copy, in their language, to read, to check, and to
 * copy from by hand if the office wants the original paper.
 */
export type SheetWords = {
  title: string;
  /** "This page is for you. Do not hand it in." */
  forYou: string;
  /** "Page 2" */
  page: (number: number) => string;
  yourAnswers: string;
  onlyYou: string;
  onlyYouIntro: string;
  signHere: string;
  agreeHere: string;
  secretHere: string;
  someoneElse: string;
  someoneElseIntro: string;
  stillBlank: string;
  checkSpelling: string;
  alreadyOnForm: string;
  writeByHand: string;
  disclaimer: string;
};

const INK = "#16233f";
const SOFT = "#5b6478";
const PINK = "#a3245a";
const RULE = "#c9ced9";

const MARGIN = 46;
const GAP = 14;
const FOOTER = 58;

type NewPage = () => Pen;

export async function writeSheet(options: {
  newPage: NewPage;
  form: FormDoc;
  answers: Answers;
  explanations: Record<string, Explanation>;
  /** Show the translated explanation under each label. False when the person chose English. */
  translated: boolean;
  notPlaced: ReadonlyMap<string, NotPlaced>;
  words: SheetWords;
  /** Always printed in English too, because the office may see this page. */
  englishDisclaimer: string;
  rightToLeft: boolean;
}): Promise<number> {
  const { newPage, form, answers, words, rightToLeft } = options;
  const align = rightToLeft ? "right" : "left";
  let pages = 0;
  let pen!: Pen;
  let top = 0;

  const startPage = async () => {
    pen = newPage();
    pages += 1;
    top = MARGIN;
    const width = pen.width - MARGIN * 2;
    const footerTop = pen.height - FOOTER;
    pen.line(MARGIN, footerTop, pen.width - MARGIN, footerTop, 0.6, RULE);
    const own = { width, size: 7.5, color: SOFT, align } as const;
    let y = footerTop + 6;
    y += await pen.paragraph(words.disclaimer, MARGIN, y, own);
    if (options.englishDisclaimer !== words.disclaimer) {
      await pen.paragraph(options.englishDisclaimer, MARGIN, y + 1, { ...own, align: "left" });
    }
  };
  const room = async (needed: number) => {
    if (top + needed > pen.height - FOOTER - 8) await startPage();
  };
  const heading = async (text: string, color = INK) => {
    await room(46);
    top += 10;
    top += await pen.paragraph(text, MARGIN, top, { width: pen.width - MARGIN * 2, size: 12.5, bold: true, color, align });
    top += 3;
    pen.line(MARGIN, top, pen.width - MARGIN, top, 1.1, color);
    top += 6;
  };

  await startPage();
  const full = pen.width - MARGIN * 2;
  top += await pen.paragraph(words.title, MARGIN, top, { width: full, size: 19, bold: true, color: INK, align });
  if (form.title) {
    top += 2 + (await pen.paragraph(form.title, MARGIN, top + 2, { width: full, size: 11, color: INK, align }));
  }
  top += 4 + (await pen.paragraph(words.forYou, MARGIN, top + 4, { width: full, size: 10, color: PINK, bold: true, align }));

  const labelWidth = full * 0.52;
  const answerWidth = full - labelWidth - GAP;
  const labelLeft = rightToLeft ? MARGIN + answerWidth + GAP : MARGIN;
  const answerLeft = rightToLeft ? MARGIN : MARGIN + labelWidth + GAP;

  type Block = [text: string | null, style: ParagraphStyle];
  const heightOf = async (blocks: Block[]) => {
    let height = 0;
    for (const [text, style] of blocks) if (text) height += await pen.heightOf(text, style);
    return height;
  };
  const draw = async (blocks: Block[], x: number) => {
    let y = top;
    for (const [text, style] of blocks) if (text) y += await pen.paragraph(text, x, y, style);
    return y;
  };
  const row = async (field: FormField, number: number, answer: string, note: string | null, color: string) => {
    const explanation = options.explanations[field.id];
    const help = explanation ? (options.translated ? explanation.translated : explanation.english) : null;
    const label: Block[] = [
      [`${number}. ${field.label}`, { width: labelWidth, size: 9.5, bold: true, color: INK, align }],
      [help, { width: labelWidth, size: 8.5, color: SOFT, align }],
      [words.page(field.page), { width: labelWidth, size: 7.5, color: SOFT, align }],
    ];
    const reply: Block[] = [
      [answer, { width: answerWidth, size: 11, color, align }],
      [note, { width: answerWidth, size: 8.5, color: PINK, align }],
    ];
    // A row never breaks across two pages, so its height has to be known first.
    await room(Math.max(await heightOf(label), await heightOf(reply)) + 10);
    const [left, right] = [await draw(label, labelLeft), await draw(reply, answerLeft)];
    top = Math.max(left, right) + 4;
    pen.line(MARGIN, top, pen.width - MARGIN, top, 0.4, RULE);
    top += 5;
  };

  const numbered = new Map(form.fields.map((f, i) => [f.id, i + 1]));
  const report = validateForm(form, answers);

  if (report.forThePerson.length) {
    await heading(words.onlyYou, PINK);
    top += 3 + (await pen.paragraph(words.onlyYouIntro, MARGIN, top, { width: full, size: 9.5, color: INK, align }));
    for (const field of report.forThePerson) {
      const what = { signature: words.signHere, consent: words.agreeHere, secret: words.secretHere, someone_else: "" }[
        handsOff(field)!
      ];
      await row(field, numbered.get(field.id)!, what, null, PINK);
    }
  }
  if (report.forSomeoneElse.length) {
    await heading(words.someoneElse);
    top += 3 + (await pen.paragraph(words.someoneElseIntro, MARGIN, top, { width: full, size: 9.5, color: INK, align }));
    // Only the sections. The person has nothing to do in them, so a full list would just be noise.
    const parts = new Set(report.forSomeoneElse.map((f) => `${f.section ?? f.label} (${words.page(f.page)})`));
    for (const part of parts) {
      await room(18);
      top += 3 + (await pen.paragraph(part, MARGIN, top, { width: full, size: 9.5, bold: true, color: INK, align }));
    }
  }

  await heading(words.yourAnswers);
  for (const field of form.fields) {
    if (handsOff(field)) continue;
    const answer = answers[field.id];
    if (!answer || answer.status !== "answered") {
      if (answer?.status === "not_applicable") continue;
      await row(field, numbered.get(field.id)!, "", words.stillBlank, INK);
      continue;
    }
    const note = options.notPlaced.has(field.id)
      ? words.writeByHand
      : answer.respelled
        ? words.checkSpelling
        : answer.via === "on_form"
          ? words.alreadyOnForm
          : null;
    await row(field, numbered.get(field.id)!, textForPaper(field, answer.value, form.language), note, INK);
  }
  return pages;
}
