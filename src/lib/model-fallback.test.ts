import { ApiError } from "@google/genai";
import { describe, expect, it } from "vitest";

import { isOverloadedOrTimedOut, isUsageLimit, quotaSummary, shouldTryBackup } from "./model-fallback";

function apiError(status: number, message = `status ${status}`) {
  return new ApiError({ message, status });
}

// What the SDK's fetch rejects with when its own timeout aborts the request.
function sdkTimeoutError() {
  const controller = new AbortController();
  controller.abort();
  return controller.signal.reason;
}

describe("shouldTryBackup (whether to try the backup model)", () => {
  it("falls back on 503 (overloaded)", () => {
    expect(shouldTryBackup(apiError(503))).toBe(true);
  });

  it("falls back on 504 (gateway timeout)", () => {
    expect(shouldTryBackup(apiError(504))).toBe(true);
  });

  it("falls back when the call times out", () => {
    expect(shouldTryBackup(sdkTimeoutError())).toBe(true);
    expect(shouldTryBackup(new DOMException("timed out", "TimeoutError"))).toBe(true);
  });

  it("falls back on 429 (usage limit), since the docs don't say whether models share a limit", () => {
    expect(shouldTryBackup(apiError(429))).toBe(true);
  });

  it("does not fall back on 400 or other 4xx (the same request would fail again)", () => {
    expect(shouldTryBackup(apiError(400))).toBe(false);
    expect(shouldTryBackup(apiError(403))).toBe(false);
    expect(shouldTryBackup(apiError(404))).toBe(false);
  });

  it("does not fall back on success (no error) or on other errors", () => {
    expect(shouldTryBackup(undefined)).toBe(false);
    expect(shouldTryBackup(new Error("Gemini returned an empty response."))).toBe(false);
  });
});

// The route picks the clerk's message from the backup's error with these two.
describe("classifying the final error for the clerk's message", () => {
  it("treats only 429 as a usage limit", () => {
    expect(isUsageLimit(apiError(429))).toBe(true);
    expect(isUsageLimit(apiError(503))).toBe(false);
    expect(isUsageLimit(sdkTimeoutError())).toBe(false);
  });

  it("does not count 429 as overloaded", () => {
    expect(isOverloadedOrTimedOut(apiError(429))).toBe(false);
    expect(isOverloadedOrTimedOut(apiError(503))).toBe(true);
  });
});

// Shape of Google's 429 body as the SDK passes it on (JSON in the message).
function quota429(details: unknown[]) {
  return apiError(429, JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded", details } }));
}

describe("quotaSummary (the server log line for a 429)", () => {
  it("names the quota, its dimensions and limit, and the retry delay", () => {
    const err = quota429([
      {
        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
        violations: [
          {
            quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests",
            quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier",
            quotaDimensions: { location: "global", model: "gemini-3.6-flash" },
            quotaValue: "10",
          },
        ],
      },
      { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "33s" },
    ]);
    expect(quotaSummary(err)).toBe(
      "quota: generativelanguage.googleapis.com/generate_content_free_tier_requests " +
        "(GenerateRequestsPerMinutePerProjectPerModel-FreeTier, location=global, model=gemini-3.6-flash, limit 10); " +
        "retry after 33s",
    );
  });

  it("copes with the SDK's 'got status' prefix before the JSON", () => {
    const body = JSON.stringify({ error: { details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "5s" }] } });
    expect(quotaSummary(apiError(429, `got status: RESOURCE_EXHAUSTED. ${body}`))).toBe(
      "no quota details; retry after 5s",
    );
  });

  it("says so when Google sends no details or the message isn't JSON", () => {
    expect(quotaSummary(apiError(429, "Too many requests"))).toBe("no quota details; no retry delay given");
    expect(quotaSummary(quota429([]))).toBe("no quota details; no retry delay given");
  });

  it("never copies the raw message into the log line", () => {
    const err = apiError(429, JSON.stringify({ error: { message: "secret request text", details: [] } }));
    expect(quotaSummary(err)).not.toContain("secret");
  });
});
