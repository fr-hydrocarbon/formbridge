/** Every way a request can fail that the person should hear about in plain words. */
export const ERROR_CODES = [
  "unsupported_file",
  "heic_photo",
  "file_too_big",
  "too_many_pages",
  "locked_pdf",
  "broken_file",
  "not_a_form",
  "unreadable",
  "sideways",
  "model_timeout",
  "malformed_output",
  "declined",
  "busy",
  "no_api_key",
  "region",
  "daily_limit",
  "session_expired",
  "bad_request",
  "offline",
  "unexpected",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    /** Safe to show on screen, for example what the model saw instead of a form. */
    readonly detail: string | null = null,
    options?: ErrorOptions,
  ) {
    super(detail ? `${code}: ${detail}` : code, options);
    this.name = "AppError";
  }
}

export const HTTP_STATUS: Partial<Record<ErrorCode, number>> = {
  bad_request: 400,
  unsupported_file: 415,
  heic_photo: 415,
  file_too_big: 413,
  session_expired: 409,
  daily_limit: 429,
  busy: 503,
  no_api_key: 503,
  region: 451,
};
