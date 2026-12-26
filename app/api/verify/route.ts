import { z } from "zod";
import { verifyPage } from "@/lib/ai/verify";
import { AppError } from "@/lib/errors";
import { FormFieldSchema, MOST_FIELDS } from "@/lib/form/schema";
import { jsonPart, ndjson, partsOf, readPageImage, refuse } from "@/lib/server/http";
import { limitVisitor } from "@/lib/server/limits";

export const maxDuration = 300;

const Listed = z.object({ language: z.string().max(40), fields: z.array(FormFieldSchema).min(1).max(MOST_FIELDS) });

/** Second reader. Gets the page and the first reader's list, and checks every line of it. */
export async function POST(request: Request) {
  try {
    limitVisitor(request);
    const data = await partsOf(request);
    const image = await readPageImage(data);
    const listed = Listed.safeParse(jsonPart(data, "list"));
    if (!listed.success || listed.data.fields.some((f) => f.page !== image.page)) throw new AppError("bad_request");
    return ndjson(request, 240_000, async (send, signal) => {
      const { fields, language } = listed.data;
      const result = await verifyPage(image, fields, language, signal, () => send({ type: "busy" }));
      send({ type: "result", ...result });
    });
  } catch (error) {
    return refuse(error);
  }
}
