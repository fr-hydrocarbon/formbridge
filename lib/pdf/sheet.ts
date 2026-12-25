import { isSuspicious, sortFlags } from "@/lib/form/fine-print";
import { namesOf } from "@/lib/form/names";
import type { Answers, Explanation, FinePrint, Flag, FormDoc, FormField, Reminder, RiskKind } from "@/lib/form/schema";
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
  /** "You may have to pay" */
  risk: (kind: RiskKind) => string;
  finePrintFailed: string;
  readItYourself: string;
  scamTitle: string;
  scamText: string;
  bringThese: string;
  byWhen: string;
  someoneElse: string;
  someoneElseIntro: string;
  stillBlank: string;
  checkSpelling: string;
  alreadyOnForm: string;
  writeByHand: string;
  alreadyTaken: string;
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
  finePrint: FinePrint;
  /** The small print of a page could not be read, or not yet, so the lists may lack something. */
  scanFailed: boolean;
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
  const inTheirWords = (item: Explanation) => (options.translated ? item.translated : item.english);
  const explained = ({ id }: FormField): Block[] => {
    const explanation = options.explanations[id];
    return explanation ? [[inTheirWords(explanation), { width: labelWidth, size: 8.5, color: SOFT, align }]] : [];
  };
  const reasons = (flags: readonly Flag[]): Block[] =>
    flags.flatMap((flag): Block[] => [
      [words.risk(flag.kind), { width: labelWidth, size: 9, bold: true, color: PINK, align }],
      [inTheirWords(flag), { width: labelWidth, size: 8.5, color: SOFT, align }],
    ]);
  const row = async (what: { title: string; help: Block[]; page: number }, answer: string, note: string | null, color: string) => {
    const label: Block[] = [
      [what.title, { width: labelWidth, size: 9.5, bold: true, color: INK, align }],
      ...what.help,
      [words.page(what.page), { width: labelWidth, size: 7.5, color: SOFT, align }],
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

  /** Something to bring gets a box to tick off with a pen. */
  const remind = async (item: Reminder, withBox: boolean) => {
    const indent = withBox ? 20 : 0;
    const width = full - indent;
    const lines: Block[] = [
      [inTheirWords(item), { width, size: 10.5, bold: true, color: INK, align }],
      [`“${item.quote}”`, { width, size: 8.5, color: SOFT, align }],
      [words.page(item.page), { width, size: 7.5, color: SOFT, align }],
    ];
    await room((await heightOf(lines)) + 8);
    if (withBox) {
      const [left, right] = rightToLeft ? [MARGIN + full - 10, MARGIN + full] : [MARGIN, MARGIN + 10];
      const [high, low] = [top + 2, top + 12];
      for (const [x1, y1, x2, y2] of [[left, high, right, high], [right, high, right, low], [right, low, left, low], [left, low, left, high]] as const) {
        pen.line(x1, y1, x2, y2, 1, INK);
      }
    }
    top = (await draw(lines, rightToLeft ? MARGIN : MARGIN + indent)) + 8;
  };

  const isSuspect = isSuspicious(form, options.finePrint);
  if (isSuspect) {
    await heading(words.scamTitle, PINK);
    top += 5 + (await pen.paragraph(words.scamText, MARGIN, top, { width: full, size: 11, bold: true, color: INK, align }));
  }

  const numbers = new Map(form.fields.map((f, i) => [f.id, i + 1]));
  const nameOf = namesOf(form.fields);
  const titled = (field: FormField, help = explained(field)) => ({ title: `${numbers.get(field.id)}. ${nameOf(field)}`, help, page: field.page });
  const report = validateForm(form, answers);
  const { byField, loose } = sortFlags(form, options.finePrint);

  if (report.forThePerson.length || loose.length || options.scanFailed) {
    await heading(words.onlyYou, PINK);
    if (!isSuspect) {
      top += 3 + (await pen.paragraph(words.onlyYouIntro, MARGIN, top, { width: full, size: 9.5, color: INK, align }));
    }
    if (options.scanFailed) {
      top += 5 + (await pen.paragraph(isSuspect ? words.finePrintFailed : `${words.finePrintFailed} ${words.readItYourself}`, MARGIN, top + 2, { width: full, size: 9.5, bold: true, color: PINK, align }));
    }
    for (const field of report.forThePerson) {
      const what = { signature: isSuspect ? "" : words.signHere, consent: words.agreeHere, secret: words.secretHere, someone_else: "" }[
        handsOff(field)!
      ];
      const flags = byField.get(field.id);
      // The explanation of a signature says that the office can explain it. On a scam form that would be the wrong advice.
      const isAdvice = isSuspect && handsOff(field) !== "secret";
      await row(titled(field, flags ? reasons(flags) : isAdvice ? [] : undefined), what, null, PINK);
    }
    for (const flag of loose) await row({ title: `“${flag.quote}”`, help: reasons([flag]), page: flag.page }, "", null, PINK);
  }
  for (const [title, items] of [[words.byWhen, options.finePrint.deadlines], [words.bringThese, options.finePrint.toBring]] as const) {
    if (items.length) await heading(title);
    for (const item of items) await remind(item, title === words.bringThese);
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
      await row(titled(field), "", words.stillBlank, INK);
      continue;
    }
    const problem = options.notPlaced.get(field.id);
    const note = problem
      ? words[problem === "taken" ? "alreadyTaken" : "writeByHand"]
      : answer.respelled
        ? words.checkSpelling
        : answer.via === "on_form"
          ? words.alreadyOnForm
          : null;
    await row(titled(field), textForPaper(field, answer.value, form.language), note, INK);
  }
  return pages;
}
