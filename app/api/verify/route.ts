import { z } from "zod";
import { verifyPage } from "@/lib/claude/verify";
import { AppError } from "@/lib/errors";
import { FormFieldSchema } from "@/lib/form/schema";
import { ndjson, readPageImage, refuse } from "@/lib/server/http";
import { limitVisitor } from "@/lib/server/limits";

export const maxDuration = 300;

const Listed = z.object({ language: z.string().max(40), fields: z.array(FormFieldSchema).min(1).max(150) });

/** Second reader. Gets the page and the first reader's list, and checks every line of it. */
export async function POST(request: Request) {
  try {
    limitVisitor(request);
    const data = await request.formData();
    const image = await readPageImage(data);
    const listed = Listed.safeParse(parseJson(data.get("list")));
    if (!listed.success || listed.data.fields.some((f) => f.page !== image.page)) throw new AppError("bad_request");
    return ndjson(request, 240_000, async (send, signal) => {
      const result = await verifyPage(image, listed.data.fields, listed.data.language, signal);
      send({ type: "result", ...result });
    });
  } catch (error) {
    return refuse(error);
  }
}

function parseJson(value: FormDataEntryValue | null): unknown {
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
