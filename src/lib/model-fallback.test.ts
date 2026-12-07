import { ApiError } from "@google/genai";
import { describe, expect, it } from "vitest";

import { isOverloadedOrTimedOut } from "./model-fallback";

function apiError(status: number) {
  return new ApiError({ message: `status ${status}`, status });
}

// What the SDK's fetch rejects with when its own timeout aborts the request.
function sdkTimeoutError() {
  const controller = new AbortController();
  controller.abort();
  return controller.signal.reason;
}

describe("isOverloadedOrTimedOut (whether to try the backup model)", () => {
  it("falls back on 503 (overloaded)", () => {
    expect(isOverloadedOrTimedOut(apiError(503))).toBe(true);
  });

  it("falls back on 504 (gateway timeout)", () => {
    expect(isOverloadedOrTimedOut(apiError(504))).toBe(true);
  });

  it("falls back when the call times out", () => {
    expect(isOverloadedOrTimedOut(sdkTimeoutError())).toBe(true);
    expect(isOverloadedOrTimedOut(new DOMException("timed out", "TimeoutError"))).toBe(true);
  });

  it("does not fall back on 429 (our quota)", () => {
    expect(isOverloadedOrTimedOut(apiError(429))).toBe(false);
  });

  it("does not fall back on 400 (bad request)", () => {
    expect(isOverloadedOrTimedOut(apiError(400))).toBe(false);
  });

  it("does not fall back on success (no error) or on other errors", () => {
    expect(isOverloadedOrTimedOut(undefined)).toBe(false);
    expect(isOverloadedOrTimedOut(new Error("Gemini returned an empty response."))).toBe(false);
  });
});
