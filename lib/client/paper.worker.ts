import type { PageCheck, PageRead } from "@/lib/form/merge";
import { placeOnPaper, studyPaper, type Paper } from "@/lib/image/snap";
import { grayOf, type PagePicture } from "./gray";

/** First comes the picture of a page, then the readings of it. See paper.ts. */
export type ToWorker = { picture: PagePicture } | { read: PageRead; check: PageCheck | undefined };
export type FromWorker = { read: PageRead; check: PageCheck | undefined } | { failed: string };

let paper: Promise<Paper> | null = null;

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  const answer = (message: FromWorker) => self.postMessage(message);
  try {
    if ("picture" in data) {
      paper = grayOf(data.picture).then(studyPaper);
      await paper;
    } else answer(placeOnPaper(data.read, data.check, await paper!));
  } catch (error) {
    answer({ failed: String(error) });
  }
};