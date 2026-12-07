export class TimeoutError extends Error {
  name = "TimeoutError";
}

// Rejects with TimeoutError if `promise` hasn't settled within `ms`. The original work isn't cancelled.
export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(`Took longer than ${ms} ms.`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    // Otherwise a finished lookup still leaves a pending timer behind.
    clearTimeout(timer);
  }
}
