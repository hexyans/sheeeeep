import { delay } from '../core/async.ts';
import { check, type Task } from '../core/progress.ts';
import { pageWindow } from '../core/runtime.ts';
import { roots, questionVersion, rootSelector, type Layout } from '../questions/read.ts';
import { answerQuestions } from '../questions/run.ts';
import { pageAction, visible, watchPage } from './watch.ts';

function describe(root: HTMLElement, layout: Layout) {
  return {
    root,
    title: questionVersion(root, layout),
  };
}
function capture(layout: Layout) {
  return roots(document, layout).map((root) => describe(root, layout));
}

// Most mutations on a course page are unrelated to its questions. Refresh
// membership only when a container enters/leaves the list. A change inside
// one existing question only needs a fresh description of that question.
function watchList(layout: Layout, signal: AbortSignal) {
  // WisdomTree can change content inside a shadow tree with no outer mutation.
  if (layout === 'zhs') return () => capture(layout);
  const selector = rootSelector(layout);
  const containsQuestion = (node: Node) =>
    node instanceof Element && (node.matches(selector) || !!node.querySelector(selector));
  const dirty = new Set<HTMLElement>();
  const indices = new Map<HTMLElement, number>();
  let previous: ReturnType<typeof capture> | undefined;

  function recordChanges(records: MutationRecord[]) {
    if (!previous) return;
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (!target) continue;
      const { attributeName, oldValue } = record;
      const classChanged =
        attributeName === 'class' &&
        target.matches(selector) !== (oldValue?.split(/\s+/).includes(selector.slice(1)) ?? false);
      const visibilityChanged =
        (attributeName === 'hidden' || attributeName === 'aria-hidden') && containsQuestion(target);
      const listChanged =
        record.type === 'childList' &&
        ([...record.addedNodes].some(containsQuestion) ||
          [...record.removedNodes].some(containsQuestion));
      if (classChanged || visibilityChanged || listChanged) {
        previous = undefined;
        dirty.clear();
        indices.clear();
        return;
      }
      const root = target.closest<HTMLElement>(selector);
      if (root && indices.has(root)) dirty.add(root);
    }
  }

  const observer = new MutationObserver(recordChanges);
  observer.observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: [
      'data-id',
      'id',
      'class',
      'src',
      'data-src',
      'hidden',
      'aria-hidden',
      'type',
      'disabled',
      'aria-disabled',
      'readonly',
      'contenteditable',
    ],
  });
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  return () => {
    // Also detect synchronous changes before the observer callback has run.
    recordChanges(observer.takeRecords());
    if (!previous) {
      previous = capture(layout);
      previous.forEach(({ root }, i) => indices.set(root, i));
    } else if (dirty.size) {
      let copy: typeof previous | undefined;
      for (const root of dirty) {
        const i = indices.get(root)!;
        const old = previous[i]!;
        const next = describe(root, layout);
        if (old.title !== next.title) {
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

function same(left: ReturnType<typeof capture>, right: ReturnType<typeof capture>) {
  if (left === right) return true;
  return (
    left.length === right.length &&
    left.every(({ root, title }, i) => root === right[i]?.root && title === right[i]?.title)
  );
}

function nextButton(zhs: boolean) {
  const selector = zhs ? '.switch-btn-box > button' : '.nextDiv a, .nextDiv button';
  return [...document.querySelectorAll<HTMLElement>(selector)].find((el) => {
    if (!visible(el)) return false;
    const label = (el.textContent || el.getAttribute('aria-label') || '').replace(/\s/g, '');
    if (/提交|交卷|完成|结束|确认|上一/.test(label)) return false;
    return (
      /下一[题步页]|下一个/.test(label) ||
      (!zhs && el.getAttribute('onclick')?.includes('topreview'))
    );
  });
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
    const count = await answerQuestions(document, pageWindow(), layout, child);
    if (page === 'work') {
      progress.log('请核对答案并在作业页面手动提交。');
      return;
    }
    if (!(zhs ? settings.nextZhs : settings.nextExam)) {
      progress.log('自动切题已关闭，请手动切换。');
      return;
    }
    const { filled, total } = count();
    if (filled !== total) {
      progress.log('本页有待核对的题目，已暂停切题。', 'warning');
      return;
    }
    await delay(settings.interval * 1000, signal);
    check(child);
    if (count().filled !== total) return;
    const next = nextButton(zhs);
    if (next) {
      next.click();
    } else if (
      !zhs &&
      ![...document.querySelectorAll<HTMLElement>('.nextDiv a, .nextDiv button')].some(
        (el) => el.getClientRects().length > 0,
      )
    ) {
      await pageAction(pageWindow(), 'getTheNextQuestion', child, 1);
    } else {
      progress.log('未找到可用的下一题，请核对本页。');
    }
  });
}
