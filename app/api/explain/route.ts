import { z } from "zod";
import { explainFields } from "@/lib/ai/explain";
import { AppError } from "@/lib/errors";
import { FormDocSchema, FormFieldSchema, MOST_FIELDS } from "@/lib/form/schema";
import { LANGUAGE_CODES } from "@/lib/i18n/languages";
import { ndjson, refuse } from "@/lib/server/http";
import { limitVisitor } from "@/lib/server/limits";

export const maxDuration = 120;

const Body = z.object({
  about: FormDocSchema.pick({ title: true, issuer: true }),
  language: z.enum(LANGUAGE_CODES),
  fields: z.array(FormFieldSchema).min(1).max(3 * MOST_FIELDS),
});

/** Explains every field in English and in the chosen language, in small parallel groups. */
export async function POST(request: Request) {
  try {
    limitVisitor(request);
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new AppError("bad_request");
    return ndjson(request, 100_000, async (send, signal) => {
      const { failed, firstError } = await explainFields(
        body.data.about,
        body.data.fields,
        body.data.language,
        signal,
        (explanations, usage) => send({ type: "batch", explanations, usage }),
      );
      if (failed.length === body.data.fields.length) throw firstError;
      send({ type: "result", failed });
    });
  } catch (error) {
    return refuse(error);
  }
}
