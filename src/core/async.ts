// Only this error type may be displayed directly. Raw network and page errors
// can contain the API key, a question, or HTML controlled by the site.
export class UserError extends Error {}

export function messageOf(error: unknown, fallback: string) {
  return error instanceof UserError ? error.message : fallback;
}

// The parent stops all its children. Finishing one child detaches its link
// without cancelling its parent or siblings.
export function childController(parent: AbortSignal) {
  const child = new AbortController();
  const cancel = () => child.abort(parent.reason);
  if (parent.aborted) cancel();
  else parent.addEventListener('abort', cancel, { once: true, signal: child.signal });
  return child;
}

type Cleanup = (cancelled: boolean) => void;

// A transport may call back before registration returns. Remember the first
// outcome so a late cancellation never aborts an already completed handle.
// Use cancel for a timeout that must also stop the underlying operation.
export function abortable<T>(
  signal: AbortSignal,
  start: (
    resolve: (value: T) => void,
    reject: (reason: unknown) => void,
    cancel: (reason: unknown) => void,
  ) => Cleanup | void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    let cleanup: Cleanup | void = undefined;
    let outcome: 'done' | 'cancelled' | undefined;
    const cancel = (reason: unknown) => finish(() => reject(reason), 'cancelled');
    const onAbort = () => cancel(signal.reason);
    function finish(done: () => void, result: 'done' | 'cancelled' = 'done') {
      if (outcome) return;
      outcome = result;
      signal.removeEventListener('abort', onAbort);
      done();
      cleanup?.(result === 'cancelled');
    }
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      cleanup = start(
        (value) => finish(() => resolve(value)),
        (error) => finish(() => reject(error)),
        cancel,
      );
    } catch (error) {
      finish(() => reject(error));
    }
    if (outcome) cleanup?.(outcome === 'cancelled');
  });
}

export function delay(ms: number, signal: AbortSignal): Promise<void> {
  return abortable(signal, (resolve) => {
    const id = setTimeout(resolve, ms);
    return () => clearTimeout(id);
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
