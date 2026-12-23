/**
 * Draws every labelled box over its sample form, so a person can check the ground truth
 * by eye: npx tsx scripts/show-labels.ts [form ...]
 *
 * Blue is the answer space, orange is one tick box in a group, red is for someone else.
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { Box } from "@/lib/form/schema";
import type { TruthField } from "./samples/paper";

const root = path.resolve(import.meta.dirname, "../samples");
const out = path.resolve(import.meta.dirname, "../.cache/labels");
mkdirSync(out, { recursive: true });

const labels = JSON.parse(readFileSync(path.join(root, "labels.json"), "utf8")) as Record<
  string,
  { file: string; page_count: number; fields: TruthField[] }
>;
const wanted = process.argv.slice(2);

await Promise.all(
  Object.entries(labels)
    .filter(([id]) => wanted.length === 0 || wanted.includes(id))
    .flatMap(([id, form]) => {
      const pages = [...new Set(form.fields.map((f) => f.page))];
      return pages.map(async (page) => {
        const file = form.file.endsWith(".pdf") ? `${id}-page${page}.png` : form.file;
        const { data, info } = await sharp(path.join(root, "forms", file)).resize({ width: 1000 }).png().toBuffer({ resolveWithObject: true });
        const rect = (box: Box | null, colour: string, name = "") =>
          box
            ? `<rect x="${box.x1 * info.width}" y="${box.y1 * info.height}" width="${(box.x2 - box.x1) * info.width}" height="${(box.y2 - box.y1) * info.height}" fill="${colour}22" stroke="${colour}" stroke-width="1.6"/><text x="${box.x1 * info.width + 3}" y="${box.y2 * info.height - 4}" font-family="Arial" font-size="11" fill="${colour}">${name}</text>`
            : "";
        const shapes = form.fields
          .filter((f) => f.page === page)
          .map((f) => rect(f.box, f.filled_by === "someone_else" ? "#c81e1e" : "#1d4ed8", f.id) + f.option_boxes.map((b) => rect(b, "#e06c00")).join(""));
        await sharp(data)
          .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${info.width}" height="${info.height}">${shapes.join("")}</svg>`) }])
          .jpeg({ quality: 82 })
          .toFile(path.join(out, `${id}-${page}.jpg`));
        console.log(path.join(out, `${id}-${page}.jpg`));
      });
    }),
);
