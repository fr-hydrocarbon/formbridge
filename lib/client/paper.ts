import type { PageCheck, PageRead } from "@/lib/form/merge";
import { grayOf } from "./gray";
import type { PageDraft } from "./pages";
import type { FromWorker, ToWorker } from "./paper.worker";

type Reading = { read: PageRead; check: PageCheck | undefined };

/**
 * Looks for the printed lines and tick boxes of a page in the background. On a cheap phone that
 * takes seconds. So it starts while the second reader is still at work, and it never freezes the screen.
 */
export function openPaper({ bytes, type }: PageDraft) {
  const worker = new Worker(new URL("./paper.worker.ts", import.meta.url), { type: "module" });
  const send = (message: ToWorker) => worker.postMessage(message);
  const answer = new Promise<Reading>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => ("failed" in data ? reject(new Error(data.failed)) : resolve(data));
    worker.onerror = (event) => reject(new Error(event.message));
  });
  answer.catch(() => {}); // It can fail before anybody waits for it.
  send({ picture: { bytes, type } });

  return {
    /** The models know roughly where things are, the picture knows exactly. If it cannot be looked at, their word has to do. */
    async place(reading: Reading): Promise<Reading> {
      send(reading);
      try {
        return await answer;
      } catch (error) {
        console.warn("The line finder could not run in the background:", error);
        return placeHere(reading).catch(() => reading);
      }
    },
    close: () => worker.terminate(),
  };

  /** Some older browsers cannot open pictures in a worker. */
  async function placeHere({ read, check }: Reading): Promise<Reading> {
    const { placeOnPaper, studyPaper } = await import("@/lib/image/snap");
    return placeOnPaper(read, check, studyPaper(await grayOf({ bytes, type })));
  }
}