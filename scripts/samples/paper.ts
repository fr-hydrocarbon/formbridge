import type { Box, FieldType } from "@/lib/form/schema";

/**
 * A small kit for drawing test forms. Each question is written once, and that one line
 * makes both the printed form and its ground truth. Box positions are not typed in: they
 * are measured from the finished page.
 */
export type TruthField = {
  id: string;
  page: number;
  section: string | null;
  label: string;
  type: FieldType;
  /** Other types that are just as right, e.g. a postcode read as text or as a number. */
  also: FieldType[];
  required: boolean;
  consent: boolean;
  filled_by: "person" | "someone_else";
  options: string[];
  /** What is already written there, exactly. null for a blank space. */
  value: string | null;
  /** Number of one-character boxes the answer space is split into, or null. */
  cells: number | null;
  box: Box | null;
  /** The ends of the printed line to write on. Only on tilted pages, where the box cannot tell: elsewhere it is the bottom of the box. */
  line?: Line | null;
  option_boxes: (Box | null)[];
  /** Only on photos taken at an angle: the true four corners of the space, then of each option. The straight box around a slanted space is larger. */
  outline?: Corner[];
  option_outlines?: Corner[][];
};
/** From (x1, y1) to (x2, y2), in fractions of the page. */
export type Line = { x1: number; y1: number; x2: number; y2: number };
export type Corner = { x: number; y: number };

type Extra = Partial<Pick<TruthField, "type" | "also" | "required" | "consent" | "filled_by">> & {
  value?: string | null;
  /** Share of the row. */
  w?: number;
  /** Height of the writing space in CSS pixels. */
  h?: number;
  cells?: number;
  hint?: string;
};

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export class Paper {
  readonly fields: TruthField[] = [];
  page = 1;
  private current: string | null = null;
  private wobble = 7;

  /** `star` marks required fields the way this form prints it. */
  constructor(private readonly star = " *") {}

  section(title: string, note = ""): string {
    this.current = title;
    return `<h2>${escape(title)}</h2>${note ? `<p class="note">${escape(note)}</p>` : ""}`;
  }

  row = (...cells: string[]): string => `<div class="row">${cells.join("")}</div>`;

  write(id: string, label: string, extra: Extra = {}): string {
    this.add(id, label, extra.type ?? "text", [], extra);
    const cells = extra.cells
      ? `<span class="cells">${Array.from({ length: extra.cells }, () => "<i></i>").join("")}</span>`
      : "";
    const style = extra.h ? ` style="height:${extra.h}px"` : "";
    return `<div class="cell" style="flex:${extra.w ?? 1}"><label>${escape(label)}${this.mark(extra)}</label>${
      extra.hint ? `<small>${escape(extra.hint)}</small>` : ""
    }<div class="space ${extra.cells ? "space--cells" : ""}" data-field="${id}"${style}>${cells}${this.hand(extra.value)}</div></div>`;
  }

  choose(id: string, label: string, options: string[], extra: Extra & { many?: boolean } = {}): string {
    this.add(id, label, extra.many ? "choice_many" : "choice_one", options, extra);
    const ticked = (extra.value ?? "").split(" | ");
    return `<div class="cell" style="flex:${extra.w ?? 1}"><label>${escape(label)}${this.mark(extra)}</label><div class="options" data-field="${id}">${options
      .map(
        (option, i) =>
          `<span><b class="tick" data-option="${id}:${i}">${ticked.includes(option) ? '<em class="cross">✗</em>' : ""}</b>${escape(option)}</span>`,
      )
      .join("")}</div></div>`;
  }

  tick(id: string, text: string, extra: Extra = {}): string {
    this.add(id, text, "checkbox", [], extra);
    return `<p class="statement"><b class="tick" data-field="${id}">${extra.value === "yes" ? '<em class="cross">✗</em>' : ""}</b><span>${escape(text)}${this.mark(extra)}</span></p>`;
  }

  table(
    prefix: string,
    rowName: string,
    columns: { key: string; label: string; type?: FieldType; also?: FieldType[]; w?: number }[],
    rows: number,
  ): string {
    const head = columns.map((c) => `<th style="width:${(c.w ?? 1) * 10}%">${escape(c.label)}</th>`).join("");
    const body = Array.from({ length: rows }, (_, r) => {
      const cells = columns.map((c) => {
        const id = `${prefix}_${r + 1}_${c.key}`;
        this.add(id, `${rowName} ${r + 1}: ${c.label}`, c.type ?? "text", [], { also: c.also });
        return `<td data-field="${id}"></td>`;
      });
      return `<tr><th scope="row">${r + 1}</th>${cells.join("")}</tr>`;
    });
    return `<table><thead><tr><th></th>${head}</tr></thead><tbody>${body.join("")}</tbody></table>`;
  }

  private mark = (extra: Extra) => (extra.required ? `<sup>${escape(this.star.trim())}</sup>` : "");

  private hand(value: string | null | undefined): string {
    if (!value) return "";
    // A little tilt and drift, so that no two lines of writing look the same.
    this.wobble = (this.wobble * 31 + 11) % 97;
    const tilt = ((this.wobble % 13) - 6) / 5;
    return `<span class="hand" style="transform:rotate(${tilt}deg) translate(${this.wobble % 9}px,${(this.wobble % 5) - 2}px)">${escape(value)}</span>`;
  }

  private add(id: string, label: string, type: FieldType, options: string[], extra: Extra): void {
    if (this.fields.some((f) => f.id === id)) throw new Error(`Two fields share the id ${id}`);
    this.fields.push({
      id,
      page: this.page,
      section: this.current,
      label,
      type,
      also: extra.also ?? [],
      required: extra.required ?? false,
      consent: extra.consent ?? false,
      filled_by: extra.filled_by ?? "person",
      options,
      value: extra.value ?? null,
      cells: extra.cells ?? null,
      box: null,
      option_boxes: options.map(() => null),
    });
  }
}

export type MadeForm = {
  id: string;
  language: string;
  title: string;
  /** One HTML string for each page. */
  pages: string[];
  fields: TruthField[];
  css: string;
};

export const BASE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
.page{position:relative;width:844px;height:1092px;padding:44px 50px 40px;background:#fff;color:#111;font:13px/1.35 Arial,sans-serif;overflow:hidden}
h1{font-size:23px;line-height:1.15}
h2{margin:15px 0 7px;font-size:14px}
.note{margin-bottom:6px;font-size:11.5px}
.row{display:flex;gap:16px;margin-bottom:9px}
.cell{min-width:0}
label{display:block;font-size:11.5px}
small{display:block;font-size:10px;color:#444}
sup{margin-inline-start:3px;font-size:12px;line-height:0;vertical-align:baseline;color:#a00}
.space{position:relative;height:25px;border-bottom:1.3px solid #111}
.space--cells{border:0}
.cells{position:absolute;inset:0;display:flex}
.cells i{flex:1;border:1px solid #111;margin-left:-1px}
.options{display:flex;flex-wrap:wrap;gap:5px 18px;padding-top:5px}
.options span{display:inline-flex;align-items:center;gap:6px}
.tick{position:relative;display:inline-block;flex:none;width:14px;height:14px;border:1.4px solid #111;background:#fff}
.cross{position:absolute;left:0;top:-8px;font:700 23px/1 "Segoe Print";color:#1d2c86}
.statement{display:flex;gap:9px;margin:7px 0}
table{width:100%;border-collapse:collapse;font-size:11.5px}
th,td{border:1.2px solid #111;height:27px;padding:2px 6px;text-align:start;font-weight:400}
thead th{background:#e9e9e9;font-weight:700}
tbody th{width:24px;text-align:center}
.hand{position:absolute;left:5px;bottom:1px;white-space:nowrap;font:20px/1 "Ink Free";font-weight:700;color:#1d2c86;transform-origin:left bottom}
.foot{position:absolute;left:50px;right:50px;bottom:17px;font-size:9px;color:#666;text-align:center}
.office{margin-top:14px;padding:8px 10px;border:1.3px solid #111;background:#ececec;font-size:11px}
`;

export const FOOT = `<p class="foot">Sample form made to test FormBridge. The office named here does not exist.</p>`;
