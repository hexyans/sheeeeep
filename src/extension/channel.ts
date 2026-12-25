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
    receive(JSON.parse((event as CustomEvent).detail).value);
  }
  document.addEventListener(reply, read, { once: true });
  document.dispatchEvent(
    new CustomEvent(channel, { detail: JSON.stringify({ ...command, path, reply }) }),
  );
  return () => document.removeEventListener(reply, read);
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

export function runAction(page: Window, name: string, value: unknown[]) {
  return new Promise<boolean>((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const remove = dispatch(page, { operation: 'action', name, value }, (v) => {
      clearTimeout(timer);
      resolve(v === true);
    });
    timer = setTimeout(() => {
      remove();
      resolve(false);
    }, 15000);
  });
}
