import { extractPage } from "@/lib/ai/extract";
import { ndjson, partsOf, readPageImage, refuse } from "@/lib/server/http";
import { limitVisitor } from "@/lib/server/limits";

export const maxDuration = 300;

/** First reader. Takes one page image, streams progress, ends with the fields it found. */
export async function POST(request: Request) {
  try {
    limitVisitor(request);
    const image = await readPageImage(await partsOf(request));
    return ndjson(request, 240_000, async (send, signal) => {
      const result = await extractPage(
        image,
        signal,
        (found) => send({ type: "progress", found }),
        () => send({ type: "busy" }),
      );
      send({ type: "result", ...result });
    });
  } catch (error) {
    return refuse(error);
  }
}
