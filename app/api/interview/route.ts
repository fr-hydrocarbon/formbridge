import { z } from "zod";
import { applyEdits, interviewTurn, startSession } from "@/lib/ai/interview";
import { AppError } from "@/lib/errors";
import { FormDocSchema, MOST_FIELDS } from "@/lib/form/schema";
import { LANGUAGE_CODES } from "@/lib/i18n/languages";
import { ndjson, refuse } from "@/lib/server/http";
import { limitVisitor } from "@/lib/server/limits";
import { openSession, sealSession } from "@/lib/server/session";

export const maxDuration = 120;

const Edits = z.array(z.object({ fieldId: z.string().max(120), value: z.string().max(4000).nullable() })).max(3 * MOST_FIELDS);
const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("start"), form: FormDocSchema, language: z.enum(LANGUAGE_CODES), edits: Edits }),
  z.object({
    kind: z.literal("turn"),
    session: z.string().max(4_000_000),
    says: z.string().trim().min(1).max(2000).nullable(),
    language: z.enum(LANGUAGE_CODES),
    edits: Edits,
  }),
]);

/** One turn of the interview. The session comes in with the request and goes back out, signed. */
export async function POST(request: Request) {
  try {
    limitVisitor(request);
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new AppError("bad_request");
    const { data } = body;
    const opened = data.kind === "start" ? startSession(data.form) : openSession(data.session);
    const { session, applied, refused } = applyEdits(opened, data.edits);

    return ndjson(request, 100_000, async (send, signal) => {
      const turn = await interviewTurn(
        session,
        { language: data.language, says: data.kind === "turn" ? data.says : null, editedFields: applied },
        signal,
        (event) => send(event),
        () => send({ type: "busy" }),
      );
      send({
        type: "result",
        reply: turn.reply,
        answers: turn.session.answers,
        session: sealSession(turn.session),
        usage: turn.usage,
        refused,
      });
    });
  } catch (error) {
    return refuse(error);
  }
}
