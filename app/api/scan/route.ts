import { z } from "zod";
import { scanPage } from "@/lib/ai/scan";
import { AppError } from "@/lib/errors";
import { FormFieldSchema, MOST_FIELDS } from "@/lib/form/schema";
import { LANGUAGE_CODES } from "@/lib/i18n/languages";
import { jsonPart, ndjson, partsOf, readPageImage, refuse } from "@/lib/server/http";
import { limitVisitor } from "@/lib/server/limits";

export const maxDuration = 120;

/** A page of instructions has no fields, but it can say what to bring. */
const Listed = z.object({ language: z.enum(LANGUAGE_CODES), fields: z.array(FormFieldSchema).max(MOST_FIELDS) });

/** Reads the fine print of one page: what the person agrees to, what to bring, and until when. */
export async function POST(request: Request) {
  try {
    limitVisitor(request);
    const data = await partsOf(request);
    const image = await readPageImage(data);
    const listed = Listed.safeParse(jsonPart(data, "list"));
    if (!listed.success || listed.data.fields.some((f) => f.page !== image.page)) throw new AppError("bad_request");
    return ndjson(request, 100_000, async (send, signal) => {
      const { fields, language } = listed.data;
      send({ type: "result", ...(await scanPage(image, fields, language, signal)) });
    });
  } catch (error) {
    return refuse(error);
  }
}