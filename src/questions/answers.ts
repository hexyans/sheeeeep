import { UserError } from '../core/async.ts';

export const typeNames = {
  single: '单选题',
  multiple: '多选题',
  judge: '判断题',
  blank: '填空题',
  text: '简答题',
  unknown: '未识别题型',
};

export interface Problem {
  kind: keyof typeof typeNames;
  stem: string;
  options: string[];
  images: string[];
  origin: string;
  blanks: number;
}

export interface Answer {
  values: string[];
  indices: number[];
}

export const label = (index: number) => String.fromCharCode(65 + index);

export function judgement(value: string) {
  const token = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^\s*(?:答案|回答|answer)\s*:?\s*/i, '')
    .replace(/^\s*[ab]\s*[.、:)]\s*/i, '')
    .replace(/[\s.。!()【】"'“”]/g, '')
    .replace(/选择$/, '');
  if (/^(正确|对的?|是|√|✓|✔|true|right|yes|t|y)$/.test(token)) return '正确';
  if (/^(错误|错的?|不正确|不对|不是|否|×|✗|✘|false|wrong|no|f|n|x)$/.test(token)) return '错误';
  return '';
}

// Preserve symbols, punctuation and case on the exact path. For example,
// "3.14" and "314" or "m" and "M" can be distinct answers.
function comparable(text: string) {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ');
}

export function similarity(left: string, right: string) {
  if (!left || !right) return 0;
  if (left === right) return 100;
  // Avoid quadratic work on large passages or an unexpected model response.
  if (left.length > 1024 || right.length > 1024) return 0;
  const a = Array.from(left);
  const b = Array.from(right);
  const row = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 0; j < b.length; j++) {
    let previous = row[0]!;
    row[0] = j + 1;
    for (let i = 0; i < a.length; i++) {
      const above = row[i + 1]!;
      row[i + 1] = a[i] === b[j] ? previous : Math.min(previous, row[i]!, above) + 1;
      previous = above;
    }
  }
  return (1 - row[a.length]! / Math.max(a.length, b.length)) * 100;
}

export function messageText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (!Array.isArray(raw)) return '';
  return raw
    .map((part) => (part?.type === 'text' && typeof part.text === 'string' ? part.text : ''))
    .join('');
}

export class AnswerFormatError extends UserError {}

function readValues(raw: unknown) {
  const text = messageText(raw).trim();
  let response;
  try {
    // Match the closing fence directly to avoid rescanning long runs of whitespace.
    response = JSON.parse(
      text
        .replace(/^```(?:json)?/i, '')
        .replace(/```$/, '')
        .trim(),
    );
  } catch {
    throw new AnswerFormatError('模型未返回有效的 JSON 答案。');
  }
  const data: unknown = Array.isArray(response) ? response : response?.answers;
  if (!Array.isArray(data)) throw new AnswerFormatError('模型回复中没有有效的答案数组。');
  if (!data.length) throw new UserError('模型未给出确定答案。');
  if (!data.every((item) => typeof item === 'string' && item.trim())) {
    throw new AnswerFormatError('答案中含有空白或非文本内容。');
  }
  return data.map((value: string) => value.trim());
}

function matchChoice(value: string, options: string[], threshold: number): number[] {
  const text = comparable(value);
  const exact = options.flatMap((option, i) => (option === text ? [i] : []));
  const letters = text
    .normalize('NFKC')
    .replace(/^(?:答案|选项|选择|answer|ans)\s*:?\s*/i, '')
    .replace(/[.。]$/, '')
    .trim();
  // Compact groups use uppercase so ordinary words such as "bad" cannot
  // turn into three choices. Explicitly separated letters allow either case.
  const group = /^[A-Z]{2,}$/.test(letters) || /^[a-z](?:[\s、,，.\/|和及]+[a-z])+$/i.test(letters);
  if (/^[a-z]$/i.test(letters) || (!exact.length && group)) {
    const indices = [...letters.toUpperCase().replace(/[^A-Z]/g, '')].map(
      (letter) => letter.charCodeAt(0) - 65,
    );
    if (indices.every((i) => i < options.length)) return indices;
    if (!exact.length) throw new UserError('答案字母超出选项范围。');
  }
  if (exact.length === 1) return exact;
  if (exact.length > 1) throw new UserError('多个选项文本相同，请核对。');
  if (threshold < 100) {
    const scores = options.map((option) => similarity(text, option));
    const best = Math.max(...scores);
    if (best > 0 && best >= threshold && scores.indexOf(best) === scores.lastIndexOf(best)) {
      return [scores.indexOf(best)];
    }
  }
  throw new UserError('未能唯一匹配选项，请核对。');
}

export function parseAnswer(raw: unknown, problem: Problem, threshold: number): Answer {
  const values = readValues(raw);
  const { kind, options, blanks } = problem;
  switch (kind) {
    case 'single':
    case 'multiple': {
      const normalized = options.map(comparable);
      const indices = [
        ...new Set(values.flatMap((item) => matchChoice(item, normalized, threshold))),
      ].sort((a, b) => a - b);
      if (!indices.length || (kind === 'single' && indices.length !== 1)) {
        throw new UserError('答案数量与题型不符，请核对。');
      }
      return { indices, values: indices.map((i) => `${label(i)}. ${options[i]}`) };
    }
    case 'judge': {
      const answer = judgement(values[0]!);
      const matches = options.flatMap((option, i) => (judgement(option) === answer ? [i] : []));
      if (values.length !== 1 || !answer || matches.length !== 1) {
        throw new UserError('判断题答案不明确，请核对。');
      }
      return { values: [answer], indices: matches };
    }
    case 'text':
    case 'blank':
      if (values.length !== blanks || (kind === 'text' && values.length !== 1)) {
        throw new UserError(`需要 ${blanks} 个答案，模型返回了 ${values.length} 个。`);
      }
      return { values, indices: [] };
    default:
      throw new UserError('暂不支持此题型。');
  }
}
