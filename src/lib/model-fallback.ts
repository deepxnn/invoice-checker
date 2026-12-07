import { ApiError } from "@google/genai";

/**
 * True when Google's side was overloaded or too slow, which another model may not be.
 * Not for 429 (our quota is shared across models) or 4xx (the same request would fail again).
 */
export function isOverloadedOrTimedOut(err: unknown): boolean {
  if (err instanceof ApiError) return err.status === 503 || err.status === 504;
  // The SDK enforces httpOptions.timeout by aborting its own request, which surfaces as AbortError.
  // We never abort calls ourselves, so an AbortError here always means the timeout ran out.
  return err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
}
