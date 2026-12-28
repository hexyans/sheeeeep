import { delay } from '../core/async.ts';
import { canClick } from '../core/dom.ts';
import type { Task } from '../core/progress.ts';
import { pageWindow } from '../core/runtime.ts';
import {
  judgementAttributes,
  roots,
  questionVersion,
  rootSelector,
  sourcesChanged,
  type Layout,
  type QuestionSources,
} from '../questions/read.ts';
import { answerQuestions } from '../questions/run.ts';
import { pageAction, watchPage } from './watch.ts';

interface Item {
  root: HTMLElement;
  title: string;
}

const questionAttributes = [
  'data-id',
  'data-type',
  'data-question-type',
  'role',
  ...judgementAttributes,
  'id',
  'class',
  'src',
  'data-src',
  'alt',
  'hidden',
  'aria-hidden',
  'type',
  'name',
  'placeholder',
  'disabled',
  'aria-disabled',
  'readonly',
  'contenteditable',
];

// Only changes to membership require a document query. A reordering or a
// visibility change can reuse the descriptions of unchanged questions.
function watchList(layout: Layout, signal: AbortSignal) {
  const zhs = layout === 'zhs';
  const selector = rootSelector(layout);
  const containsQuestion = (node: Node) =>
    node instanceof Element && (node.matches(selector) || !!node.querySelector(selector));
  const dirty = new Set<HTMLElement>();
  const indices = new Map<HTMLElement, number>();
  const sources = new Map<HTMLElement, QuestionSources>();
  const trees = new Map<HTMLElement, MutationObserver>();
  let previous: Item[] = [];
  let candidates: HTMLElement[] | undefined;
  let visibilityChanged = true;
  const options: MutationObserverInit = {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: zhs ? [...questionAttributes, 'style'] : questionAttributes,
  };

  function entered(root: HTMLElement) {
    candidates = undefined;
    // A moved question could have changed while outside the observer's subtree.
    if (indices.has(root)) dirty.add(root);
  }

  function recordChanges(records: MutationRecord[]) {
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (!target) continue;
      const { attributeName, oldValue } = record;
      const classChanged =
        attributeName === 'class' &&
        target.matches(selector) !== (oldValue?.split(/\s+/).includes(selector.slice(1)) ?? false);
      if (classChanged) candidates = undefined;
      if (record.type === 'childList') {
        if ([...record.removedNodes].some(containsQuestion)) candidates = undefined;
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(selector)) entered(node as HTMLElement);
          if (node.firstElementChild) node.querySelectorAll<HTMLElement>(selector).forEach(entered);
        }
      }
      if (
        (attributeName === 'hidden' ||
          attributeName === 'aria-hidden' ||
          (zhs && (attributeName === 'style' || attributeName === 'class'))) &&
        containsQuestion(target)
      )
        visibilityChanged = true;
      if (attributeName === 'style' || attributeName === 'aria-hidden') continue;
      const root = target.closest<HTMLElement>(selector);
      if (root && indices.has(root)) dirty.add(root);
    }
  }

  function forget(root: HTMLElement) {
    trees.get(root)?.disconnect();
    trees.delete(root);
    sources.delete(root);
  }

  function describe(root: HTMLElement): Item {
    dirty.delete(root);
    if (!zhs) return { root, title: questionVersion(root, layout) };
    forget(root);
    const inputs: QuestionSources = { trees: new Set(), hosts: new Set() };
    const title = questionVersion(root, layout, inputs);
    if (inputs.trees.size) {
      const observer = new MutationObserver(() => dirty.add(root));
      for (const tree of inputs.trees) observer.observe(tree, options);
      trees.set(root, observer);
    }
    sources.set(root, inputs);
    return { root, title };
  }

  const observer = new MutationObserver(recordChanges);
  observer.observe(document, options);
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      for (const observer of trees.values()) observer.disconnect();
      trees.clear();
      sources.clear();
      dirty.clear();
      indices.clear();
      candidates = undefined;
      previous = [];
    },
    { once: true },
  );

  // CSSOM and viewport changes have no synchronous mutation records. Probe
  // visibility and external sources once per turn, sharing consecutive checks.
  let probed = false;
  function invalidate() {
    probed = false;
  }
  if (zhs) {
    // A click or input handler may switch questions between two synchronous writes.
    for (const event of ['click', 'input', 'change']) {
      document.addEventListener(event, invalidate, { capture: true, signal });
    }
  }
  return () => {
    recordChanges(observer.takeRecords());
    for (const [root, observer] of trees) {
      if (observer.takeRecords().length) dirty.add(root);
    }
    const probe = zhs && (!probed || visibilityChanged || !candidates);
    if (probe) {
      if (!probed) queueMicrotask(invalidate);
      probed = true;
      const base = document.baseURI;
      for (const [root, input] of sources) {
        if (!dirty.has(root) && sourcesChanged(input, base)) dirty.add(root);
      }
    }

    if (!candidates || visibilityChanged || probe) {
      candidates ??= [...document.querySelectorAll<HTMLElement>(selector)];
      const visible = roots(document, layout, candidates);
      if (
        visible.length !== previous.length ||
        visible.some((root, i) => root !== previous[i]?.root)
      ) {
        previous = visible.map((root) => {
          const i = indices.get(root);
          return i === undefined ? describe(root) : previous[i]!;
        });
        indices.clear();
        previous.forEach(({ root }, i) => indices.set(root, i));
        for (const root of sources.keys()) if (!indices.has(root)) forget(root);
      }
      visibilityChanged = false;
    }
    if (dirty.size) {
      let copy: Item[] | undefined;
      for (const root of dirty) {
        const i = indices.get(root);
        if (i === undefined) continue;
        const next = describe(root);
        if (previous[i]!.title !== next.title) {
          copy ??= previous.slice();
          copy[i] = next;
        }
      }
      previous = copy ?? previous;
      dirty.clear();
    }
    return previous;
  };
}

function same(left: Item[], right: Item[]) {
  if (left === right) return true;
  return (
    left.length === right.length &&
    left.every(({ root, title }, i) => root === right[i]?.root && title === right[i]?.title)
  );
}

function navigation(zhs: boolean) {
  const selector = zhs ? '.switch-btn-box > button' : '.nextDiv a, .nextDiv button';
  const controls = [...document.querySelectorAll<HTMLElement>(selector)];
  const next = controls.find((el) => {
    if (!canClick(el)) return false;
    // A button inside a form submits it by default, even without a type attribute.
    if (el instanceof HTMLButtonElement && el.form && el.type !== 'button') return false;
    const label = [el.textContent, el.getAttribute('aria-label')].join(' ').replace(/\s/g, '');
    if (/提交|交卷|完成|结束|确认|上一/.test(label + el.title.replace(/\s/g, ''))) return false;
    return (
      /下一[题步页]|下一个/.test(label) ||
      (!zhs && el.getAttribute('onclick')?.includes('topreview'))
    );
  });
  return { controls, next };
}

export function watchQuestions(page: 'work' | 'exam' | 'zhs', task: Task) {
  const zhs = page === 'zhs';
  const layout = zhs ? 'zhs' : 'work';
  watchPage(task, watchList(layout, task.signal), same, async (items, child) => {
    const { progress, settings, signal } = child;
    if (page === 'work') progress.clearRows();
    if (!items.length) {
      progress.log('等待题目加载，进入答题页面后会自动识别。');
      return;
    }
    const { count, report } = await answerQuestions(document, pageWindow(), layout, child);
    const { filled, total } = report();
    if (page === 'work') {
      progress.log('请核对答案并在作业页面手动提交。');
      return;
    }
    if (!(zhs ? settings.nextZhs : settings.nextExam)) {
      progress.log('自动切题已关闭，请手动切换。');
      return;
    }
    if (filled !== total) {
      progress.log('本页有待核对的题目，已暂停切题。', 'warning');
      return;
    }
    await delay(settings.interval * 1000, signal);
    if (count().filled !== total) return;
    const { next, controls } = navigation(zhs);
    if (next) {
      next.click();
    } else if (!zhs && !controls.some((el) => el.getClientRects().length > 0)) {
      await pageAction(pageWindow(), 'getTheNextQuestion', child, 1);
    } else {
      progress.log('未找到可用的下一题，请核对本页。');
    }
  });
}
