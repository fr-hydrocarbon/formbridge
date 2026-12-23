import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { AppError } from "@/lib/errors";

let client: Anthropic | null = null;

/** The key is read here, on the server, and nowhere else. */
export function getClient(): Anthropic {
  client ??= new Anthropic({ maxRetries: 2 });
  return client;
}

const OUT_OF_MONEY = /reached your specified (workspace )?API usage limits|credit balance is too low/i;

/** Turns SDK errors into something the screen has a specific sentence for. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const as = (code: AppError["code"]) => new AppError(code, null, { cause: error });

  if (error instanceof Anthropic.APIUserAbortError) return as("model_timeout");
  if (error instanceof Anthropic.APIConnectionTimeoutError) return as("model_timeout");
  if (error instanceof Anthropic.APIConnectionError) return as("offline");
  if (error instanceof Anthropic.AuthenticationError) return as("no_api_key");
  if (error instanceof Anthropic.PermissionDeniedError) return as("no_api_key");
  if (error instanceof Anthropic.EnforcedSpendLimitReachedError) return as("daily_limit");
  if (error instanceof Anthropic.RateLimitError) return as("busy");
  if (error instanceof Anthropic.GatewayTimeoutError) return as("model_timeout");
  if (error instanceof Anthropic.InternalServerError) return as("busy");
  // A spend limit set in the Console, or an empty balance, arrives as an ordinary 400.
  if (error instanceof Anthropic.BadRequestError && OUT_OF_MONEY.test(error.message)) return as("daily_limit");
  if (error instanceof Anthropic.APIError) {
    // An error event inside a stream has no useful status, so go by its type.
    if (error.type === "billing_error") return as("daily_limit");
    if (error.type === "overloaded_error" || error.type === "rate_limit_error") return as("busy");
    if (error.type === "timeout_error") return as("model_timeout");
    return as("unexpected");
  }
  // Thrown before anything is sent, when there is no key and no sign-in.
  if (error instanceof Anthropic.AnthropicError) return as("no_api_key");
  if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return as("model_timeout");
  }
  return as("unexpected");
}
