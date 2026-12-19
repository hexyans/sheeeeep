import { messageOf } from '../core/async.ts';
import { judgement, type Problem } from './answers.ts';
import { plainText, type ReadText } from './font.ts';

const layouts = {
  chapter: {
    root: '.TiMu',
    title: '.fontLabel',
    option: '[class*="before-after"]',
    text: '.fl.after',
  },
  work: { root: '.questionLi', title: 'h3', option: '.answerBg', text: '.answer_p' },
  zhs: {
    root: '.examPaper_subject',
    title: '.subject_describe,.smallStem_describe',
    option: '.label',
    text: '.node_detail',
  },
};
export type Layout = keyof typeof layouts;
export interface Question {
  root: HTMLElement;
  options: HTMLElement[];
  fields: HTMLElement[];
  problem: Problem;
  issue?: string;
  pending?: boolean;
}

export function rootSelector(layout: Layout) {
  return layouts[layout].root;
}

export function roots(doc: Document, layout: Layout) {
  return [...doc.querySelectorAll<HTMLElement>(layouts[layout].root)].filter((root) => {
    if (root.closest('[hidden],[aria-hidden="true"]')) return false;
    if (layout !== 'zhs') return true;
    return root.getClientRects().length > 0;
  });
}

function readContent(node: Node | null, images: string[], read: ReadText, base: string): string {
  if (!node) return '';
  if (node.nodeType === 3) return read(node);
  if (node.nodeType !== 1 && node.nodeType !== 11) return '';
  if (node.nodeType === 1) {
    const element = node as HTMLElement;
    if (element.matches('script,style,noscript,.colorShallow,template,[hidden]')) return '';
    if (element.tagName === 'IMG') {
      const src =
        element.getAttribute('data-src') ||
        (element as HTMLImageElement).currentSrc ||
        element.getAttribute('src');
      if (!src) return element.getAttribute('alt') || '[图片缺失]';
      const url = new URL(src, base).href;
      if (!images.includes(url)) images.push(url);
      return `[图片${images.indexOf(url) + 1}]`;
    }
    if (element.tagName === 'BR') return '\n';
    if (element.shadowRoot) return readContent(element.shadowRoot, images, read, base);
  }
  const content = [...node.childNodes]
    .map((child) => readContent(child, images, read, base))
    .join('');
  switch (node.nodeName) {
    case 'SUP':
      return `^(${content})`;
    case 'SUB':
      return `_(${content})`;
    case 'P':
    case 'DIV':
      return content + '\n';
    default:
      return content;
  }
}

function token(element: HTMLElement, text: string) {
  const value = judgement(text);
  if (value) return value;
  const attrs = ['aria-label', 'data', 'data-value', 'value', 'title'];
  for (const el of [
    element,
    ...element.querySelectorAll('[aria-label],[data],[data-value],[value],[title]'),
  ]) {
    for (const attr of attrs) {
      const answer = judgement(el.getAttribute(attr) || '');
      if (answer) return answer;
    }
  }
  return '';
}

function kindOf(
  root: HTMLElement,
  options: HTMLElement[],
  fields: HTMLElement[],
  tokens: string[],
): Problem['kind'] {
  const hint = [
    root.getAttribute('data-question-type'),
    root.getAttribute('data-type'),
    root.className,
    root
      .querySelector('.colorShallow, .fontLabel, .questionType, .subject_type, h3')
      ?.textContent?.trim()
      .slice(0, 28),
  ].join(' ');
  if (options.length) {
    if (
      /多[项选].*?题|checkbox|multiple/i.test(hint) ||
      root.querySelector(
        'input[type="checkbox"],[role="checkbox"],[class*="checkbox"],[class*="multi"]',
      )
    )
      return 'multiple';
    if (
      /判断题|对错题|judge|true[-_]?false/i.test(hint) ||
      (tokens.length === 2 && tokens.includes('正确') && tokens.includes('错误'))
    )
      return 'judge';
    return 'single';
  }
  if (
    fields.length > 1 ||
    fields[0]?.tagName === 'INPUT' ||
    /填空|blank|___/i.test(hint) ||
    fields[0]?.matches('[class*="blank"],[name*="blank"],[placeholder*="填空"]')
  )
    return 'blank';
  return fields.length ? 'text' : 'unknown';
}

function titleSource(element: Element | null, layout: Layout): Node | null {
  if (!element || layout !== 'zhs') return element;
  if (element.shadowRoot) return element.shadowRoot;
  // Some versions expose their own Vue instance. Never patch framework
  // internals or the page's timers to obtain it.
  type Instance = { _data?: { shadowDom?: Node | string } };
  const inner = element.querySelector('div, p');
  if (inner?.shadowRoot) return inner.shadowRoot;
  const view = (inner ?? element) as Element & { __vue__?: Instance; __Ivue__?: Instance };
  const source = (view.__vue__ ?? view.__Ivue__)?._data?.shadowDom;
  if (typeof source === 'string' && source.trim()) {
    const template = element.ownerDocument.createElement('template');
    template.innerHTML = source;
    return template.content;
  }
  if (source && typeof source === 'object' && source.nodeType) return source;
  return element;
}

function editableFields(root: HTMLElement) {
  return [
    ...root.querySelectorAll<HTMLElement>(
      'input:not([type]), input[type="text"], input[type="number"], input[type="search"], input[type="tel"], input[type="url"], input[type="email"], textarea, [contenteditable="true"]',
    ),
  ].filter((el) => !el.matches(':disabled, [readonly], [hidden], [aria-disabled="true"]'));
}

// Watch the question, not the user's answers. Selection classes and text
// typed into editors must not trigger a fresh request.
export function questionVersion(root: HTMLElement, layout: Layout) {
  const selectors = layouts[layout];
  const title = root.querySelector(selectors.title);
  const source = titleSource(title, layout);
  const options = root.querySelectorAll(selectors.option);
  const labels = [...options].map((el) => (el.querySelector(selectors.text) ?? el).textContent);
  const pictures = [source, ...options].flatMap((node) =>
    node && 'querySelectorAll' in node
      ? [...(node as ParentNode).querySelectorAll('img')].map(
          (img) => img.dataset.src || img.getAttribute('src'),
        )
      : [],
  );
  const fields = options.length ? 0 : editableFields(root).length;
  return [root.id, root.dataset.id, fields, source?.textContent, ...pictures, ...labels].join(
    '\u0000',
  );
}

export function readQuestion(
  root: HTMLElement,
  layout: Layout,
  read: ReadText = plainText,
): Question {
  const selectors = layouts[layout];
  const images: string[] = [];
  const problem: Problem = {
    kind: 'unknown',
    stem: '',
    options: [],
    images,
    origin: root.ownerDocument.location.origin,
    blanks: 0,
  };
  const options = [...root.querySelectorAll<HTMLElement>(selectors.option)];
  const fields = editableFields(root);
  const question = { root, options, fields, problem };
  try {
    const text = (node: Node | null) =>
      readContent(node, images, read, root.baseURI)
        .replace(/[\s\u00a0]+/g, ' ')
        .trim();
    const title = titleSource(root.querySelector(selectors.title), layout);
    problem.stem = text(title)
      .replace(/^\s*\d+[.、．]\s*(?=【|\[)/, '')
      .replace(
        /^[【\[]\s*(?:单选|多选|单项选择|多项选择|判断|填空|选择|简答|问答|论述)题\s*[】\]]/,
        '',
      )
      .replace(/\s*[（(]\d+(?:\.\d+)?分[）)]\s*$/, '')
      .trim();
    const labels = options.map((el) =>
      text(el.querySelector(selectors.text) || el).replace(/^[A-Za-z]\s*[.．、:：\])]\s*/, ''),
    );
    const tokens = options.map((el, i) => token(el, labels[i]!));
    problem.kind = kindOf(root, options, fields, tokens);
    problem.options = problem.kind === 'judge' ? tokens : labels;
    problem.blanks = fields.length;
    let issue: string | undefined;
    if (!problem.stem || problem.stem.includes('[图片缺失]')) issue = '题干未加载完整。';
    else if (problem.kind === 'unknown') issue = '暂不支持此题型。';
    else if (
      ['single', 'multiple', 'judge'].includes(problem.kind) &&
      (options.length < 2 ||
        options.length > 26 ||
        problem.options.some((o) => !o || o.includes('[图片缺失]')))
    )
      issue = '选项未加载完整。';
    else if (problem.kind === 'blank' && !fields.length) issue = '没有找到可填写的输入框。';
    return { ...question, issue, pending: !!issue };
  } catch (error) {
    return { ...question, issue: messageOf(error, '题目内容无法读取，请手动核对。') };
  }
}
