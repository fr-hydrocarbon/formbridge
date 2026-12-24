import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { Box, RiskKind } from "@/lib/form/schema";
import { probeImage } from "@/lib/image/probe";
import type { Corner, Line, TruthField } from "../samples/paper";
import { fileToPages, type NodePage } from "./node-pages";

/** Ground truth for the sample forms, and the exact page pictures the app would send. */
export type Label = {
  id: string;
  file: string;
  kind: "clean_scan" | "phone_photo" | "pdf" | "pdf_table" | "handwritten" | "scam";
  origin: "real" | "made";
  source: string | null;
  language: string;
  title: string;
  page_count: number;
  fields: TruthField[];
};

export const SAMPLES_DIR = path.resolve(import.meta.dirname, "../../samples");
const forms = path.join(SAMPLES_DIR, "forms");

export function loadLabels(): Label[] {
  const file = JSON.parse(readFileSync(path.join(SAMPLES_DIR, "labels.json"), "utf8")) as Record<string, Omit<Label, "id">>;
  return Object.entries(file).map(([id, label]) => ({ id, ...label }));
}

/** What a person should stop at before signing, what to bring, and until when. Also labelled by hand. */
export type FinePrintLabel = {
  flags: { page: number; kind: RiskKind; quote: string; fields: string[] }[];
  to_bring: { page: number; quote: string }[];
  deadlines: { page: number; quote: string }[];
};

export const loadFinePrint = () =>
  JSON.parse(readFileSync(path.join(SAMPLES_DIR, "fine-print.json"), "utf8")) as Record<string, FinePrintLabel>;

/** The instructions of the risk scan were improved by watching it on these forms. The others count as new to it. */
export const SCAN_TUNED_ON: readonly string[] = ["clinic-intake", "rent-help", "prize-scam"];

const read = (file: string) => new Uint8Array(readFileSync(path.join(forms, file)));

/** A PDF sample uses the page pictures that ship with the app. A photo is used as it is. */
export async function pagesOf(label: Label): Promise<NodePage[]> {
  if (!label.file.endsWith(".pdf")) return fileToPages(read(label.file));
  return Array.from({ length: label.page_count }, (_, i) => {
    const bytes = read(`${label.id}-page${i + 1}.png`);
    const probe = probeImage(bytes)!;
    return { bytes, type: "image/png" as const, width: probe.width, height: probe.height };
  });
}

type Degrees = 90 | 180 | 270;

/** Where a box ends up when its page is turned clockwise. Boxes are fractions of the page. */
export function turnBox(box: Box, degrees: Degrees): Box {
  const { x1, y1, x2, y2 } = box;
  if (degrees === 90) return { x1: 1 - y2, y1: x1, x2: 1 - y1, y2: x2 };
  if (degrees === 180) return { x1: 1 - x2, y1: 1 - y2, x2: 1 - x1, y2: 1 - y1 };
  return { x1: y1, y1: 1 - x2, x2: y2, y2: 1 - x1 };
}

function turnLine({ x1, y1, x2, y2 }: Line, degrees: Degrees): Line {
  if (degrees === 90) return { x1: 1 - y1, y1: x1, x2: 1 - y2, y2: x2 };
  if (degrees === 180) return { x1: 1 - x1, y1: 1 - y1, x2: 1 - x2, y2: 1 - y2 };
  return { x1: y1, y1: 1 - x1, x2: y2, y2: 1 - x2 };
}

function turnCorner({ x, y }: Corner, degrees: Degrees): Corner {
  if (degrees === 90) return { x: 1 - y, y: x };
  if (degrees === 180) return { x: 1 - x, y: 1 - y };
  return { x: y, y: 1 - x };
}

export const turnFields = (fields: readonly TruthField[], degrees: Degrees): TruthField[] =>
  fields.map((f) => ({
    ...f,
    box: f.box && turnBox(f.box, degrees),
    line: f.line && turnLine(f.line, degrees),
    option_boxes: f.option_boxes.map((b) => b && turnBox(b, degrees)),
    outline: f.outline?.map((c) => turnCorner(c, degrees)),
    option_outlines: f.option_outlines?.map((o) => o.map((c) => turnCorner(c, degrees))),
  }));

export async function turnPicture(page: NodePage, degrees: Degrees): Promise<NodePage> {
  const { data, info } = await sharp(page.bytes).rotate(degrees).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
  return { bytes: new Uint8Array(data), type: "image/jpeg", width: info.width, height: info.height };
}
