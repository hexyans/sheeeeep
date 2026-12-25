import { channel, type Command } from './channel.ts';
import type { Editor } from '../core/runtime.ts';

const actions = [
  'noSubmit',
  'btnBlueSubmit',
  'submitCheckTimes',
  'onchangepage',
  'getTheNextQuestion',
];
function execute({ path, operation, name, value }: Command) {
  let page: Window = window;
  for (const index of path) page = page.frames[index]!;
  if (operation === 'has')
    return (
      (actions.includes(name) || name === 'getFrameAttr') &&
      typeof Reflect.get(page, name) === 'function'
    );
  if (operation === 'end') return Reflect.get(page, 'getFrameAttr').call(page, 'end');
  if (operation === 'action' && actions.includes(name) && Array.isArray(value))
    return Promise.resolve(Reflect.get(page, name).apply(page, value)).then(
      (result) => result !== false,
    );
  if (!['editor', 'read', 'write'].includes(operation)) return;
  const editor = (page as Window & { UE?: { getEditor?(name: string): Editor } }).UE?.getEditor?.(
    name,
  );
  if (operation === 'editor') return typeof editor?.setContent === 'function';
  if (operation === 'read') return editor?.getContentTxt?.() ?? editor?.getPlainTxt?.();
  if (operation === 'write' && editor && typeof value === 'string') {
    editor.setContent(value);
    return true;
  }
}

document.addEventListener(channel, (event) => {
  const detail = (event as CustomEvent).detail;
  if (typeof detail !== 'string') return;
  let command: Command;
  try {
    command = JSON.parse(detail);
  } catch {
    return;
  }
  if (typeof command?.reply !== 'string' || !command.reply.startsWith(channel + ':')) return;
  const reply = (value: unknown) =>
    document.dispatchEvent(new CustomEvent(command.reply, { detail: JSON.stringify({ value }) }));
  try {
    const result = execute(command);
    if (result instanceof Promise) result.then(reply, () => reply(false));
    else reply(result);
  } catch {
    reply(undefined);
  }
});
