import { delay } from '../core/async.ts';
import { check, type Task } from '../core/progress.ts';
import { pageWindow } from '../core/gm.ts';
import { roots, type Layout } from '../questions/read.ts';
import { answerQuestions } from '../questions/run.ts';
import { pageAction, visible, watchPage } from './watch.ts';

function capture(layout: Layout) {
  return roots(document, layout).map((root) => {
    const title = root.querySelector(
      layout === 'zhs' ? '.subject_describe,.smallStem_describe' : 'h3',
    );
    const shadow = title?.querySelector('div,p')?.shadowRoot ?? title?.shadowRoot;
    return {
      root,
      title: shadow?.textContent || title?.textContent || '',
      id: root.id || root.getAttribute('data-id'),
    };
  });
}

function same(left: ReturnType<typeof capture>, right: ReturnType<typeof capture>) {
  return (
    left.length === right.length &&
    left.every(
      ({ root, title, id }, i) =>
        root === right[i]?.root && title === right[i]?.title && id === right[i]?.id,
    )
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
  watchPage(
    task,
    () => capture(layout),
    same,
    async (items, child) => {
      const { progress, settings, signal } = child;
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
        progress.log('本页有待核对的题目，已暂停切题。', 'warning', 'answers');
        return;
      }
      await delay(settings.interval * 1000, signal);
      check(child);
      if (count().filled !== total) return;
      const next = nextButton(zhs);
      if (next) {
        next.click();
      } else if (!zhs && !document.querySelector('.nextDiv a, .nextDiv button')) {
        await pageAction(pageWindow(), 'getTheNextQuestion', child, 1);
      } else {
        progress.log('未找到可用的下一题，请核对本页。');
      }
    },
  );
}
