import { messageOf } from '../core/async.ts';
import { isVisible } from '../core/dom.ts';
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

export function roots(
  doc: Document,
  layout: Layout,
  candidates = [...doc.querySelectorAll<HTMLElement>(layouts[layout].root)],
) {
  return candidates.filter((root) =>
    layout === 'zhs' ? isVisible(root) : !root.closest('[hidden],[aria-hidden="true"]'),
  );
}

// A document observer cannot see inside shadow trees, the first attachShadow()
// call, or a Vue property assignment. Track only sources used by this question.
export interface QuestionSources {
  trees: Set<Node>;
  hosts: Set<Element>;
  images?: Map<HTMLImageElement, string | null>;
  imageBase?: string;
  vueChanged?: () => boolean;
}

function imageSource(image: HTMLImageElement) {
  return image.getAttribute('data-src') || image.currentSrc || image.getAttribute('src');
}

export function sourcesChanged(
  { hosts, images, imageBase, vueChanged }: QuestionSources,
  base: string,
) {
  if ((imageBase !== undefined && imageBase !== base) || vueChanged?.()) return true;
  for (const host of hosts) if (host.shadowRoot) return true;
  if (images) {
    for (const [image, src] of images) if (imageSource(image) !== src) return true;
  }
  return false;
}

function shadowOf(element: Element, sources?: QuestionSources) {
  const tree = element.shadowRoot;
  if (tree) sources?.trees.add(tree);
  else sources?.hosts.add(element);
  return tree;
}

function readContent(
  node: Node | null,
  images: string[],
  read: ReadText,
  root: HTMLElement,
  sources?: QuestionSources,
): string {
  if (!node) return '';
  if (node.nodeType === 3) return read(node);
  if (node.nodeType !== 1 && node.nodeType !== 11) return '';
  if (node.nodeType === 1) {
    const element = node as HTMLElement;
    if (element.matches('script,style,noscript,.colorShallow,template,[hidden]')) return '';
    if (element.tagName === 'IMG') {
      const image = element as HTMLImageElement;
      const src = imageSource(image);
      if (sources) (sources.images ??= new Map()).set(image, src);
      if (!src) return element.getAttribute('alt') || '[图片缺失]';
      const url = new URL(src, root.baseURI).href;
      if (!images.includes(url)) images.push(url);
      return `[图片${images.indexOf(url) + 1}]`;
    }
    if (element.tagName === 'BR') return '\n';
    const shadow = shadowOf(element, sources);
    if (shadow) return readContent(shadow, images, read, root, sources);
  }
  let content = '';
  for (let child = node.firstChild; child; child = child.nextSibling) {
    content += readContent(child, images, read, root, sources);
  }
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

export const judgementAttributes = ['aria-label', 'data', 'data-value', 'value', 'title'];
const judgementSelector = judgementAttributes.map((attr) => `[${attr}]`).join(',');

function token(element: HTMLElement, text: string) {
  const value = judgement(text);
  if (value) return value;
  for (const el of [element, ...element.querySelectorAll(judgementSelector)]) {
    for (const attr of judgementAttributes) {
      const label = el.getAttribute(attr);
      if (!label) continue;
      const answer = judgement(label);
      if (answer) return answer;
    }
  }
  return '';
}

function kindOf(root: HTMLElement, options: HTMLElement[], fields: HTMLElement[]): Problem['kind'] {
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
    if (/判断题|对错题|judge|true[-_]?false/i.test(hint)) return 'judge';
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

function vueContent(element: Element) {
  type Instance = { _data?: { shadowDom?: Node | string } };
  const view = element as Element & { __vue__?: Instance; __Ivue__?: Instance };
  try {
    return (view.__vue__ ?? view.__Ivue__)?._data?.shadowDom;
  } catch {
    // The previous Vue instance may already have been disposed.
    return undefined;
  }
}

function titleSource(
  element: Element | null,
  layout: Layout,
  sources?: QuestionSources,
): Node | null {
  if (!element || layout !== 'zhs') return element;
  const shadow = shadowOf(element, sources);
  if (shadow) return shadow;
  // Some versions expose their own Vue instance. Never patch framework
  // internals or the page's timers to obtain it.
  const inner = element.querySelector('div, p');
  const nested = inner && shadowOf(inner, sources);
  if (nested) return nested;
  const vueSource = () => (inner && vueContent(inner)) ?? vueContent(element);
  const source = vueSource();
  if (sources) sources.vueChanged = () => vueSource() !== source;
  if (typeof source === 'string' && source.trim()) {
    const template = element.ownerDocument.createElement('template');
    template.innerHTML = source;
    return template.content;
  }
  // An embedded renderer can supply a node from a different same-origin window.
  if (
    source &&
    typeof source === 'object' &&
    source instanceof (source.ownerDocument?.defaultView?.Node ?? Node)
  ) {
    sources?.trees.add(source);
    return source;
  }
  return element;
}

function editableFields(root: HTMLElement) {
  return [
    ...root.querySelectorAll<HTMLElement>(
      'input:not([type]), input[type="text"], input[type="number"], input[type="search"], input[type="tel"], input[type="url"], input[type="email"], textarea, [contenteditable="true"]',
    ),
  ].filter((el) => !el.matches(':disabled, [readonly], [hidden], [aria-disabled="true"]'));
}

function normalize(text: string) {
  return text.replace(/[\s\u00a0]+/g, ' ').trim();
}

function optionText(text: string) {
  return normalize(text).replace(/^[A-Za-z]\s*[.．、:：\])]\s*/, '');
}

function readParts(
  root: HTMLElement,
  layout: Layout,
  read: ReadText,
  sources?: QuestionSources,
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
  const fields = options.length ? [] : editableFields(root);
  const question = { root, options, fields, problem };
  try {
    const title = titleSource(root.querySelector(selectors.title), layout, sources);
    // Parsed Vue strings create an inert template document. Only retain the
    // live host and the source string, never the temporary template subtree.
    problem.stem = readContent(
      title,
      images,
      read,
      root,
      sources && title?.ownerDocument?.defaultView ? sources : undefined,
    );
    const labels = options.map((el) =>
      readContent(el.querySelector(selectors.text) || el, images, read, root, sources),
    );
    if (sources && images.length) sources.imageBase = root.baseURI;
    problem.kind = kindOf(root, options, fields);
    problem.options = labels;
    // Only explicit or two-option judgements need a search through nested attributes.
    if (problem.kind === 'judge' || (problem.kind === 'single' && options.length === 2)) {
      const tokens = options.map((el, i) => token(el, optionText(labels[i]!)));
      if (problem.kind === 'judge' || (tokens.includes('正确') && tokens.includes('错误'))) {
        problem.kind = 'judge';
        problem.options = tokens;
      }
    }
    problem.blanks = fields.length;
    return question;
  } catch (error) {
    return { ...question, issue: messageOf(error, '题目内容无法读取，请手动核对。') };
  }
}

// Keep the original numbering as well as the markup and option meanings used by
// the prompt. Selection classes and the user's field values are not part of it.
export function questionVersion(root: HTMLElement, layout: Layout, sources?: QuestionSources) {
  const { problem, issue } = readParts(root, layout, plainText, sources);
  return [
    root.id,
    root.dataset.id,
    problem.kind,
    problem.blanks,
    problem.stem,
    problem.options.length,
    ...problem.options,
    ...problem.images,
    issue,
  ].join('\u0000');
}

export function readQuestion(
  root: HTMLElement,
  layout: Layout,
  read: ReadText = plainText,
): Question {
  const question = readParts(root, layout, read);
  if (question.issue) return question;
  const { problem, options, fields } = question;
  problem.options = problem.options.map(optionText);
  problem.stem = normalize(problem.stem)
    .replace(/^\s*\d+[.、．]\s*(?=【|\[)/, '')
    .replace(
      /^[【\[]\s*(?:单选|多选|单项选择|多项选择|判断|填空|选择|简答|问答|论述)题\s*[】\]]/,
      '',
    )
    .replace(/\s*[（(]\d+(?:\.\d+)?分[）)]\s*$/, '')
    .trim();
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
}
