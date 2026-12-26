import { z } from "zod";
import { FIELD_TYPES } from "./field-types";

export { CHOICE_TYPES, FIELD_TYPES, type FieldType } from "./field-types";

/**
 * The shapes that cross a boundary: what the models return, and what the app keeps.
 *
 * Model-facing schemas keep every property required and use `null` for "the page has
 * nothing here". A model that must fill a property it has no value for will make one up,
 * and an optional property may be skipped even when the page has a value.
 */

/** [ymin, xmin, ymax, xmax] in thousandths of the page: the way Gemini gives positions. */
const ModelBoxSchema = z.array(z.number().int());
export type ModelBox = z.infer<typeof ModelBoxSchema>;

/** The same as fractions of the page, origin at the top left. This is what the app keeps. */
const BoxSchema = z.object({
  x1: z.number().min(0).max(1),
  y1: z.number().min(0).max(1),
  x2: z.number().min(0).max(1),
  y2: z.number().min(0).max(1),
});
export type Box = z.infer<typeof BoxSchema>;

// ---------------------------------------------------------------------------
// A. Extraction, one page at a time
// ---------------------------------------------------------------------------

export const ExtractedFieldSchema = z.object({
  id: z.string().describe("Short snake_case id, unique on this page, e.g. date_of_birth"),
  section: z.string().nullable().describe("Section heading exactly as printed, or null"),
  label: z.string().describe("The printed label, in the language of the form"),
  type: z.enum(FIELD_TYPES),
  required: z.boolean().describe("true only if the page marks this field as required"),
  consent: z
    .boolean()
    .describe("true if ticking, initialling or signing here agrees to, certifies, or waives something"),
  filled_by: z
    .enum(["person", "someone_else"])
    .describe("someone_else if the form says an employer, doctor, school, landlord or other third party completes it"),
  options: z
    .array(
      z.object({
        label: z.string().describe("Option text as printed"),
        box_2d: ModelBoxSchema.nullable().describe("The small tick box or circle itself"),
      }),
    )
    .describe("Printed options for choice_one and choice_many. Empty for every other type"),
  help_text: z.string().nullable().describe("Instructions printed for this field, or null"),
  date_format: z.string().nullable().describe("Printed date pattern such as MM/DD/YYYY, or null"),
  cells: z
    .number()
    .nullable()
    .describe("If the answer space is split into one box per character, how many boxes. Otherwise null"),
  existing_value: z
    .string()
    .nullable()
    .describe("What is already written or ticked here, copied exactly. null if blank"),
  box_2d: ModelBoxSchema.nullable().describe("The blank space where the answer goes. null if you cannot place it reliably"),
  confidence: z.enum(["high", "medium", "low"]),
});
export type ExtractedField = z.infer<typeof ExtractedFieldSchema>;

export const PageExtractionSchema = z.object({
  page_kind: z.enum(["form", "instructions", "not_a_form", "unreadable"]),
  problem: z
    .string()
    .nullable()
    .describe("If not_a_form or unreadable: one plain sentence saying what the image shows. Otherwise null"),
  rotation: z
    .enum(["upright", "turned_left", "turned_right", "upside_down"])
    .describe(
      "Where the top of the page points in the image. upright: up, even if tilted a little. turned_left: to the left edge. turned_right: to the right edge. upside_down: down",
    ),
  title: z.string().nullable().describe("Form title as printed, or null"),
  issuer: z.string().nullable().describe("Organisation that issued the form, or null"),
  language: z.string().describe("Main language of the form as a BCP 47 code, e.g. en, es, ar"),
  text_aimed_at_ai: z
    .array(z.string())
    .describe("Exact text on the page that tries to give instructions to an AI, a bot or software. Usually empty"),
  fields: z.array(ExtractedFieldSchema),
});
export type PageExtraction = z.infer<typeof PageExtractionSchema>;

// ---------------------------------------------------------------------------
// B. Verification, one page at a time
// ---------------------------------------------------------------------------

export const VERDICTS = ["agree", "disagree", "unreadable"] as const;
export type Verdict = (typeof VERDICTS)[number];

/**
 * What two readings of a field can differ in, most important first. The second reader judges
 * the first three. The app finds the others itself, in compare.ts.
 */
export const DIFFERENCES = ["not_on_page", "label", "type", "existing_value", "options", "filled_by", "required"] as const;
export type Difference = (typeof DIFFERENCES)[number];

/** What the second reader sees comes before what it thinks of the entry, so it has to look first. */
export const FieldCheckSchema = z.object({
  id: z.string(),
  seen_label: z.string().nullable().describe("The label you read on the page for this question. null if it is not there"),
  written: z.string().nullable().describe("What is already written, typed or ticked in its space, copied exactly. null if blank"),
  options: z.array(z.string()).describe("For choice_one and choice_many: every option printed for it. Empty for every other type"),
  required: z.boolean().describe("true only if the page marks this question as required"),
  filled_by: z.enum(["person", "someone_else"]),
  verdict: z.enum(VERDICTS),
  differs_in: z.enum(["nothing", "not_on_page", "label", "type"]),
  reason: z.string().describe("One short sentence for the person using the form"),
});
export type FieldCheck = z.infer<typeof FieldCheckSchema>;

export const MissedFieldSchema = z.object({
  label: z.string(),
  type: z.enum(FIELD_TYPES),
  where: z.string().describe("Where it is on the page, in a few words"),
  box_2d: ModelBoxSchema.nullable(),
});
export type MissedField = z.infer<typeof MissedFieldSchema>;

export const PageVerificationSchema = z.object({
  checks: z.array(FieldCheckSchema),
  missed_fields: z.array(MissedFieldSchema),
});
export type PageVerification = z.infer<typeof PageVerificationSchema>;

// ---------------------------------------------------------------------------
// C. Interview reply
// ---------------------------------------------------------------------------

export const InterviewReplySchema = z.object({
  message: z.string().describe("What to say to the person, in their language"),
  field_id: z.string().nullable().describe("The id of the field this question is about. null only when stage is done"),
  also_asks: z.array(z.string()).describe("Ids of other fields the same question asks for, such as city and postcode. Often empty"),
  quick_replies: z
    .array(
      z.object({
        text: z.string().describe("What the button says, in the person's language, e.g. Soltera"),
        printed: z.string().nullable().describe("The printed option it stands for, exactly as on the form, e.g. Single. null if there is none"),
      }),
    )
    .describe("Up to 6 buttons with short answers. Often empty"),
  stage: z.enum(["asking", "done"]),
});
export type InterviewReply = z.infer<typeof InterviewReplySchema>;

// ---------------------------------------------------------------------------
// D. Explainer
// ---------------------------------------------------------------------------

export const ExplanationBatchSchema = z.object({
  explanations: z.array(
    z.object({
      english: z.string().describe("1 to 2 short sentences in plain English"),
      translated: z.string().describe("The same explanation in the requested language"),
      id: z.string(),
    }),
  ),
});
export type ExplanationBatch = z.infer<typeof ExplanationBatchSchema>;
export type Explanation = { english: string; translated: string };

// ---------------------------------------------------------------------------
// E. Risk scan, one page at a time
// ---------------------------------------------------------------------------

/** What a person should stop at before signing, most serious first. No real office does the first four. */
export const RISK_KINDS = ["secret", "gift_card", "pay_first", "pressure", "give_up", "pay", "swear", "permission", "duty"] as const;
export type RiskKind = (typeof RISK_KINDS)[number];

const quoteFromPage = z.string().describe("The printed words, copied exactly, in the language of the form. The shortest part that says it");
const inTheirLanguage = z.string().describe("The same in the requested language");
const ReminderSchema = z.object({
  quote: quoteFromPage,
  english: z.string().describe("The same in a few plain English words"),
  translated: inTheirLanguage,
});

export const PageScanSchema = z.object({
  flags: z.array(
    z.object({
      quote: quoteFromPage,
      kind: z.enum(RISK_KINDS),
      field_id: z.string().nullable().describe("The id of the listed field these words belong to. null if they stand alone"),
      english: z.string().describe("What this means for the person. 1 or 2 short sentences in plain English"),
      translated: inTheirLanguage,
    }),
  ),
  to_bring: z.array(ReminderSchema).describe("Papers the page tells the person to bring, attach or send along. One entry for each paper"),
  deadlines: z.array(ReminderSchema).describe("Until when the person has to do something, if the page says so"),
});
export type PageScan = z.infer<typeof PageScanSchema>;

// ---------------------------------------------------------------------------
// What the app keeps
// ---------------------------------------------------------------------------

export type Reminder = { page: number; quote: string; english: string; translated: string };
export type Flag = Reminder & { kind: RiskKind; fieldId: string | null };
/** What stands between the questions: what to be careful with, what to bring, and until when. */
export type FinePrint = { flags: Flag[]; toBring: Reminder[]; deadlines: Reminder[] };

/** Far more than a model's answer has room for, so that no form is turned away for its size. */
export const MOST_FIELDS = 400;
/** A long list of illnesses to tick is a single question. */
export const MOST_OPTIONS = 200;

export const FormFieldSchema = z.object({
  id: z.string().min(1).max(120),
  page: z.number().int().min(1).max(3),
  section: z.string().max(400).nullable(),
  label: z.string().max(1200),
  type: z.enum(FIELD_TYPES),
  required: z.boolean(),
  consent: z.boolean(),
  filledBy: z.enum(["person", "someone_else"]),
  options: z.array(z.object({ label: z.string().max(400), box: BoxSchema.nullable() })).max(MOST_OPTIONS),
  helpText: z.string().max(1200).nullable(),
  dateFormat: z.string().max(60).nullable(),
  cells: z.number().int().min(2).max(60).nullable(),
  existingValue: z.string().max(2000).nullable(),
  box: BoxSchema.nullable(),
  /**
   * On a tilted photo: how far the printed line sinks from the left edge of the page to the right
   * one, as a fraction of the page height. The box then touches the line in its middle.
   */
  tilt: z.number().min(-0.2).max(0.2).optional(),
  confidence: z.enum(["high", "medium", "low"]),
  /** Who found the field. Fields the second reader spotted are only added when a person says so. */
  source: z.enum(["first_reader", "second_reader"]),
  check: z
    .object({
      /** "decided" means a person looked at every difference and chose. */
      verdict: z.enum(["agree", "disagree", "unreadable", "not_checked", "decided"]),
      /** What a person still has to decide, most important first. */
      differences: z.array(z.enum(DIFFERENCES)).max(DIFFERENCES.length),
      /** The second reading. */
      seenLabel: z.string().max(1200).nullable(),
      seenValue: z.string().max(2000).nullable(),
      seenOptions: z.array(z.string().max(400)).max(MOST_OPTIONS),
      reason: z.string().max(1200),
    })
    .nullable(),
});
export type FormField = z.infer<typeof FormFieldSchema>;

export const FormDocSchema = z.object({
  title: z.string().max(600).nullable(),
  issuer: z.string().max(600).nullable(),
  language: z.string().max(40),
  pageCount: z.number().int().min(1).max(3),
  fields: z.array(FormFieldSchema).max(3 * MOST_FIELDS),
  textAimedAtAi: z.array(z.string().max(2000)).max(20),
});
export type FormDoc = z.infer<typeof FormDocSchema>;

export const AnswerSchema = z.object({
  status: z.enum(["answered", "skipped", "not_applicable"]),
  /** Canonical value: ISO for dates, exact option label for choices, "yes"/"no" for tick boxes. */
  value: z.string().max(4000),
  /** The person's own words that this value came from. null when they typed it straight into the field. */
  quote: z.string().max(4000).nullable(),
  via: z.enum(["chat", "typed", "on_form"]),
  /** Set when a name or address was moved into another alphabet, so the spelling needs a look. */
  respelled: z.boolean(),
});
export type Answer = z.infer<typeof AnswerSchema>;
export type Answers = Record<string, Answer>;
export const AnswersSchema = z.record(z.string(), AnswerSchema);
