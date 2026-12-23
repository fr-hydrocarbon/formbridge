/** Kept apart from the schemas so that the browser does not have to load a validator for two lists. */
export const FIELD_TYPES = [
  "text",
  "long_text",
  "number",
  "money",
  "date",
  "phone",
  "email",
  "address",
  "id_number",
  "checkbox",
  "choice_one",
  "choice_many",
  "signature",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const CHOICE_TYPES: ReadonlySet<FieldType> = new Set(["choice_one", "choice_many"]);
