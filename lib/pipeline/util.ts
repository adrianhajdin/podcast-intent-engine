/**
 * Small pipeline helpers: per-call timeouts and bounded parallelism.
 *
 * ADR 0003 requires every vendor call to be wrapped in a timeout and the
 * transcript stage to run bounded-parallel (not sequential, not unbounded).
 * These are the two primitives that enforce that; keeping them here means each
 * stage reads as "what it does", not "how it races a clock".
 */

/** Raised when a wrapped call exceeds its timeout budget; names the stage. */
export class TimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} timed out after ${ms}ms`);
    this.name = "TimeoutError";
  }
}

/**
 * Reject with a TimeoutError if `promise` has not settled within `ms`.
 *
 * The underlying work is not cancelled by this alone (that is what an
 * AbortSignal is for); pass `timeoutSignal(ms)` to a fetch so the socket is
 * actually torn down, and use this to bound work an AbortSignal cannot reach
 * (for example consuming a vendor SDK's streamed response).
 */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(label, ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  }) as Promise<T>;
}

/** An AbortSignal that fires after `ms`, so a fetch tears its socket down. */
export function timeoutSignal(ms: number): AbortSignal {
  return AbortSignal.timeout(ms);
}

/**
 * Map `fn` over `items` with at most `concurrency` calls in flight at once,
 * preserving input order in the result. A worker-pool over a shared cursor:
 * no batch barriers, so a fast item never waits on a slow one in another lane.
 * `fn` is expected to resolve (degrade internally); a rejection rejects the
 * whole map, so callers that want per-item drop should catch inside `fn`.
 */
export async function boundedMap<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const worker = async (): Promise<void> => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await fn(items[index], index);
    }
  };
  const lanes = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: lanes }, () => worker()));
  return results;
}
