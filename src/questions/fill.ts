import { UserError, waitFor } from '../core/async.ts';
import type { Answer } from './answers.ts';
import type { Question } from './read.ts';

const selectedSelector = [
  'input:checked',
  '[aria-checked="true"]',
  '[aria-selected="true"]',
  '.check_answer',
  '.check_answer_dx',
  '.active',
  '.checked',
  '.selected',
  '.is-checked',
].join(',');

function selected(option: HTMLElement) {
  return option.matches(selectedSelector) || !!option.querySelector(selectedSelector);
}

interface Editor {
  setContent(value: string): void;
  getContentTxt?(): string;
  getPlainTxt?(): string;
}

interface Field {
  read(): string;
  write(value: string): void;
}

function editorField(el: HTMLElement, page: Window): Field | undefined {
  const name = el.getAttribute('name');
  if (!name || el.tagName !== 'TEXTAREA') return;
  const ue = (page as Window & { UE?: { getEditor?(name: string): Editor } }).UE;
  let editor: Editor | undefined;
  try {
    editor = ue?.getEditor?.(name);
  } catch {
    return;
  }
  if (!editor?.setContent) return;
  const instance = editor;
  return {
    read: () =>
      instance.getContentTxt?.() ?? instance.getPlainTxt?.() ?? (el as HTMLTextAreaElement).value,
    write: (value) => {
      // UEditor expects HTML. Encode text first, including model-supplied markup.
      const safe = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      instance.setContent(safe.replace(/\r?\n/g, '<br>'));
    },
  };
}

function fieldFor(el: HTMLElement, page: Window): Field {
  const editor = editorField(el, page);
  if (editor) return editor;
  const native = el.tagName === 'TEXTAREA' || el.tagName === 'INPUT';
  const input = el as HTMLInputElement | HTMLTextAreaElement;
  const EventConstructor = el.ownerDocument.defaultView?.Event ?? Event;
  return {
    read: () => (native ? input.value : (el.textContent ?? '')),
    write: (value) => {
      if (native) input.value = value;
      else el.textContent = value;
      el.dispatchEvent(new EventConstructor('input', { bubbles: true }));
      el.dispatchEvent(new EventConstructor('change', { bubbles: true }));
    },
  };
}

export function planFill(question: Question, answer: Answer, page: Window) {
  const { options, fields, root } = question;
  const attached = (element: HTMLElement) => root.isConnected && root.contains(element);
  const choices = new Set(answer.indices);
  if (choices.size) {
    const targets = answer.indices.map((i) => options[i]);
    if (
      targets.some((el) => !el || !attached(el) || el.matches(':disabled,[aria-disabled="true"]'))
    ) {
      throw new UserError('选项已变化或不可操作。');
    }
    if (options.some((el, i) => !choices.has(i) && selected(el))) {
      throw new UserError('页面已选其他答案，保留原选择。');
    }
    return {
      apply(check: () => void) {
        for (const el of targets) {
          check();
          if (!el || !attached(el)) throw new UserError('题目已更新，请核对。');
          if (selected(el)) continue;
          const toggle =
            el.querySelector<HTMLElement>('span[data="true"],span[data="false"]') ?? el;
          toggle.click();
        }
      },
      verified: () => options.every((el, i) => attached(el) && selected(el) === choices.has(i)),
    };
  }
  if (fields.length !== answer.values.length || fields.length === 0) {
    throw new UserError('输入框数量与答案不一致。');
  }
  const inputs = fields.map((el) => fieldFor(el, page));
  const normalize = (s: string) => s.replace(/\r\n/g, '\n').trim();
  const conflict = (i: number) => {
    const value = normalize(inputs[i]!.read());
    return value && value !== normalize(answer.values[i]!);
  };
  if (inputs.some((_, i) => conflict(i))) throw new UserError('已有手动填写的内容，已保留。');
  return {
    apply(check: () => void) {
      inputs.forEach((field, i) => {
        check();
        if (!attached(fields[i]!) || conflict(i)) throw new UserError('输入内容已变化，请核对。');
        if (!normalize(field.read())) field.write(answer.values[i]!);
      });
    },
    verified: () =>
      inputs.every(
        (field, i) =>
          attached(fields[i]!) && normalize(field.read()) === normalize(answer.values[i]!),
      ),
  };
}

export async function fillQuestion(
  question: Question,
  answer: Answer,
  page: Window,
  signal: AbortSignal,
  check: () => void,
) {
  const plan = planFill(question, answer, page);
  plan.apply(check);
  const verified = await waitFor(plan.verified, signal, 800, 60);
  check();
  if (!verified) throw new UserError('未能确认页面已填入，请手动核对。');
  return plan.verified;
}
