/** How long to wait after the Registry's rate limit (a minute's window) refused a request. */
export const RATE_LIMITED_WAIT_MS = 15_000;

/** Tries in all: the waits between them outlast the limit's window. */
const ATTEMPTS = 6;

/** Waits `ms`, or until `signal` aborts. */
function waitFor(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

/**
 * `send`, again each time the per-minute limit refuses it, so that a batch of many small folders carries on. Only that
 * refusal is worth another try here: it came before the request did anything, while a lost answer may have started a
 * draft already, and the daily quota (`draft-quota`) will not pass in a minute.
 */
export async function sendWithinLimit<T>(send: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      const limited = error instanceof Error && 'code' in error && error.code === 'rate-limited';
      if (!limited || attempt >= ATTEMPTS || signal.aborted) throw error;
      await waitFor(RATE_LIMITED_WAIT_MS, signal);
      if (signal.aborted) throw error;
    }
  }
}
