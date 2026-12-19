// Only this error type may be displayed directly. Raw network and page errors
// can contain the API key, a question, or HTML controlled by the site.
export class UserError extends Error {}

export function messageOf(error: unknown, fallback: string) {
  return error instanceof UserError ? error.message : fallback;
}

export function delay(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(id);
      reject(signal.reason);
    }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

export async function waitFor<T>(
  read: () => T | null | undefined | false,
  signal: AbortSignal,
  timeout: number,
  interval = 100,
): Promise<T | null> {
  const deadline = Date.now() + timeout;
  for (;;) {
    signal.throwIfAborted();
    const value = read();
    if (value) return value;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    await delay(Math.min(interval, remaining), signal);
  }
}
