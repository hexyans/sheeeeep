import { abortable } from '../core/async.ts';

// Only page operations cross worlds. Never expose extension messaging or storage here.
export const channel = 'sheeeeep:page';
export interface Command {
  path: number[];
  reply: string;
  operation: 'has' | 'end' | 'editor' | 'read' | 'write' | 'action';
  name: string;
  value?: string | unknown[];
}

let sequence = 0;
function dispatch(
  page: Window,
  command: Omit<Command, 'path' | 'reply'>,
  receive: (value: unknown) => void,
) {
  const path: number[] = [];
  while (page !== window) {
    const parent = page.parent;
    const index = Array.prototype.indexOf.call(parent.frames, page);
    if (index < 0 || parent === page) throw new Error('Detached frame');
    path.unshift(index);
    page = parent;
  }
  const reply = channel + ':' + ++sequence;
  function read(event: Event) {
    let value: unknown;
    try {
      value = JSON.parse((event as CustomEvent).detail).value;
    } catch {
      // A malformed page reply cannot confirm an action.
    }
    receive(value);
  }
  const detail = JSON.stringify({ ...command, path, reply });
  const remove = () => document.removeEventListener(reply, read);
  document.addEventListener(reply, read, { once: true });
  try {
    document.dispatchEvent(new CustomEvent(channel, { detail }));
    return remove;
  } catch (error) {
    remove();
    throw error;
  }
}

export function callPage(
  page: Window,
  operation: Exclude<Command['operation'], 'action'>,
  name = '',
  value?: string,
) {
  let result: unknown;
  const remove = dispatch(page, { operation, name, value }, (v) => {
    result = v;
  });
  remove();
  return result;
}

export async function runAction(page: Window, name: string, value: unknown[], signal: AbortSignal) {
  signal.throwIfAborted();
  try {
    return await abortable<boolean>(signal, (resolve) =>
      dispatch(page, { operation: 'action', name, value }, (v) => resolve(v === true)),
    );
  } catch (error) {
    if (signal.aborted) return false;
    throw error;
  }
}
