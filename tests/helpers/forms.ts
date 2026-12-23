import type { ExtractedField, FormDoc, FormField, PageExtraction } from "@/lib/form/schema";

/** Small builders, so each test shows only the part it is about. */

export function field(overrides: Partial<FormField> & Pick<FormField, "id">): FormField {
  return {
    page: 1,
    section: null,
    label: overrides.id,
    type: "text",
    required: false,
    consent: false,
    filledBy: "person",
    options: [],
    helpText: null,
    dateFormat: null,
    cells: null,
    existingValue: null,
    box: { x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.13 },
    confidence: "high",
    source: "first_reader",
    check: { verdict: "agree", seenLabel: null, seenValue: null, reason: "Matches the page.", differsIn: "nothing" },
    ...overrides,
  };
}

export function form(fields: FormField[], overrides: Partial<FormDoc> = {}): FormDoc {
  return {
    title: "Patient registration",
    issuer: "Riverside Community Clinic",
    language: "en",
    pageCount: Math.max(1, ...fields.map((f) => f.page)),
    textAimedAtAi: [],
    fields,
    ...overrides,
  };
}

export function extracted(overrides: Partial<ExtractedField> & Pick<ExtractedField, "id">): ExtractedField {
  return {
    section: null,
    label: overrides.id,
    type: "text",
    required: false,
    consent: false,
    filled_by: "person",
    options: [],
    help_text: null,
    date_format: null,
    cells: null,
    existing_value: null,
    box: { x1: 100, y1: 100, x2: 500, y2: 140 },
    confidence: "high",
    ...overrides,
  };
}

export function page(fields: ExtractedField[], overrides: Partial<PageExtraction> = {}): PageExtraction {
  return {
    page_kind: "form",
    problem: null,
    rotation: "upright",
    title: "Patient registration",
    issuer: null,
    language: "en",
    text_aimed_at_ai: [],
    fields,
    ...overrides,
  };
}

/** A clinic form with one of everything that matters to the interview. */
export const clinicForm = () =>
  form([
    field({ id: "full_name", label: "Full name", required: true }),
    field({ id: "dob", label: "Date of birth", type: "date", required: true, dateFormat: "MM/DD/YYYY" }),
    field({
      id: "marital",
      label: "Marital status",
      type: "choice_one",
      options: ["Single", "Married", "Widowed"].map((label) => ({ label, box: null })),
    }),
    field({ id: "phone", label: "Phone", type: "phone", required: true }),
    field({ id: "ssn", label: "Social Security number", type: "id_number", cells: 9 }),
    field({ id: "agree", label: "I agree to the financial policy", type: "checkbox", consent: true }),
    field({ id: "pin", label: "Bank card PIN", type: "text" }),
    field({ id: "sign", label: "Patient signature", type: "signature", consent: true }),
  ]);
