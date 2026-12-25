import { pageMethod } from '../core/runtime.ts';
import { delay, messageOf } from '../core/async.ts';
import { cancelled, check, type Task } from '../core/progress.ts';

// One child controller per distinct page. Polling also observes changes to
// iframe.contentDocument and SPA routes that produce no top-level DOM mutation.
export function watchPage<T>(
  task: Task,
  read: () => T,
  equal: (left: T, right: T) => boolean,
  run: (page: T, child: Task) => Promise<void>,
) {
  let active: { page: T; controller: AbortController } | undefined;
  const stop = () => {
    clearInterval(timer);
    active?.controller.abort();
  };
  const refresh = () => {
    if (task.signal.aborted) return stop();
    // A SPA may leave and restore the URL between two route checks.
    // Cancel stale work immediately, but keep watching until unmounted.
    if (!task.current()) {
      active?.controller.abort();
      active = undefined;
      task.progress.stopPending();
      return;
    }
    const page = read();
    if (active && equal(active.page, page)) return;
    active?.controller.abort();
    task.progress.stopPending();
    task.progress.setStage(null);
    const controller = new AbortController();
    active = { page, controller };
    const child = {
      ...task,
      signal: controller.signal,
      current: () => !controller.signal.aborted && task.current() && equal(page, read()),
    };
    void (async () => {
      try {
        await delay(350, child.signal);
        check(child);
        await run(page, child);
      } catch (error) {
        if (!cancelled(error) && child.current()) {
          child.progress.stopPending();
          child.progress.setStage({ label: '待核对', hint: '请查看下方提醒', warning: true });
          child.progress.log(messageOf(error, '任务未完成，请检查页面后重试。'), 'error');
        }
      }
    })();
  };
  check(task);
  const timer = setInterval(refresh, 500);
  task.signal.addEventListener('abort', stop, { once: true });
  refresh();
}

export function visible(el: HTMLElement) {
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return (
    !el.matches(':disabled,[aria-disabled=true],.disabled,.is-disabled,[hidden]') &&
    style?.visibility !== 'hidden' &&
    style?.opacity !== '0' &&
    el.getClientRects().length > 0
  );
}

export async function pageAction(page: Window, name: string, task: Task, ...args: unknown[]) {
  check(task);
  try {
    const fn = pageMethod(page, name);
    if (typeof fn !== 'function') {
      task.progress.log(`页面未提供 ${name}()，请手动操作。`, 'warning');
      return false;
    }
    // A page method may return a promise that never resolves. Stop waiting
    // on navigation or pause without claiming the remote action succeeded.
    const timer = new AbortController();
    const cancel = () => timer.abort();
    task.signal.addEventListener('abort', cancel, { once: true });
    try {
      const result = await Promise.race([
        fn.apply(page, args),
        delay(15000, timer.signal).then(() => false),
      ]);
      check(task);
      if (result !== false) return true;
    } finally {
      task.signal.removeEventListener('abort', cancel);
      timer.abort();
    }
  } catch (error) {
    check(task);
    if (cancelled(error)) throw error;
  }
  task.progress.log(`页面未能执行 ${name}()，请手动操作。`, 'error');
  return false;
}
