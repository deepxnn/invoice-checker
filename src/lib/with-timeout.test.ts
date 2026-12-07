import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError, withTimeout } from "./with-timeout";

describe("withTimeout", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("returns the result when it arrives in time", async () => {
    const result = withTimeout(new Promise((resolve) => setTimeout(() => resolve("rows"), 4_999)), 5_000);
    await vi.advanceTimersByTimeAsync(4_999);
    await expect(result).resolves.toBe("rows");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects with TimeoutError when it takes too long", async () => {
    const result = withTimeout(new Promise(() => {}), 5_000);
    const assertion = expect(result).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(5_000);
    await assertion;
  });

  it("passes the original error through when it fails in time", async () => {
    const result = withTimeout(Promise.reject(new Error("connection refused")), 5_000);
    await expect(result).rejects.toThrow("connection refused");
  });
});
