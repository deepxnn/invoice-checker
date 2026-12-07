import { ApiError } from "@google/genai";

/**
 * True when Google's side was overloaded or too slow, which another model may not be.
 * The route also uses it to pick the "overloaded" message when the backup failed this way too.
 */
export function isOverloadedOrTimedOut(err: unknown): boolean {
  if (err instanceof ApiError) return err.status === 503 || err.status === 504;
  // The SDK enforces httpOptions.timeout by aborting its own request, which surfaces as AbortError.
  // We never abort calls ourselves, so an AbortError here always means the timeout ran out.
  return err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
}

export function isUsageLimit(err: unknown): boolean {
  return err instanceof ApiError && err.status === 429;
}

/**
 * Whether one call to the backup model is worth making.
 * 429 is included because Google's rate-limit docs say limits are per project and vary by model,
 * but not whether models share a limit. If they do, the backup returns 429 too, at the cost of one quick call.
 * Other 4xx errors are excluded: the same request would fail again.
 */
export function shouldTryBackup(err: unknown): boolean {
  return isOverloadedOrTimedOut(err) || isUsageLimit(err);
}

type QuotaViolation = {
  quotaMetric?: unknown;
  quotaId?: unknown;
  quotaDimensions?: unknown;
  quotaValue?: unknown;
};

type ErrorDetail = {
  "@type"?: unknown;
  violations?: QuotaViolation[];
  retryDelay?: unknown;
};

// The SDK puts Google's JSON error body in the message, sometimes after a short "got status: …" prefix.
function errorDetails(message: string): ErrorDetail[] {
  const start = message.indexOf("{");
  if (start === -1) return [];
  try {
    const details = JSON.parse(message.slice(start))?.error?.details;
    return Array.isArray(details) ? details : [];
  } catch {
    return [];
  }
}

function str(value: unknown): string | null {
  return typeof value === "string" || typeof value === "number" ? String(value) : null;
}

/**
 * A one-line summary of which quota a 429 hit and when to retry, for the server log.
 * Built only from Google's quota fields, never the raw message, so no request data can leak into the log.
 */
export function quotaSummary(err: unknown): string {
  if (!(err instanceof ApiError)) return "no quota details";
  const details = errorDetails(err.message);

  const quotas = details
    .filter((d) => typeof d["@type"] === "string" && d["@type"].endsWith("QuotaFailure"))
    .flatMap((d) => (Array.isArray(d.violations) ? d.violations : []))
    .map((v) => {
      const dims = v.quotaDimensions && typeof v.quotaDimensions === "object"
        ? Object.entries(v.quotaDimensions).map(([k, val]) => `${k}=${str(val)}`)
        : [];
      const extras = [str(v.quotaId), ...dims, str(v.quotaValue) && `limit ${str(v.quotaValue)}`].filter(Boolean);
      return `${str(v.quotaMetric) ?? "unknown metric"}${extras.length ? ` (${extras.join(", ")})` : ""}`;
    });

  const retry = details
    .filter((d) => typeof d["@type"] === "string" && d["@type"].endsWith("RetryInfo"))
    .map((d) => str(d.retryDelay))
    .find(Boolean);

  const parts = [
    quotas.length ? `quota: ${quotas.join("; ")}` : "no quota details",
    retry ? `retry after ${retry}` : "no retry delay given",
  ];
  return parts.join("; ");
}
