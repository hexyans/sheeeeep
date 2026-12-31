import { channel, type Command } from './channel.ts';
import { getEditor, readEditorText } from '../core/editor.ts';

const actions = [
  'noSubmit',
  'saveWork',
  'btnBlueSubmit',
  'submitCheckTimes',
  'submitWork',
  'submitForm',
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
  const editor = getEditor(page, name);
  if (operation === 'editor') return typeof editor?.setContent === 'function';
  if (operation === 'read' && editor) return readEditorText(editor);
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
