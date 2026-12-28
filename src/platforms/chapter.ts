import { delay, messageOf, UserError, waitFor } from '../core/async.ts';
import { canClick } from '../core/dom.ts';
import { pageMethod, pageWindow } from '../core/runtime.ts';
import { check, cancelled, type Task } from '../core/progress.ts';
import { answerQuestions, canSubmit } from '../questions/run.ts';
import {
  chapterPage,
  isFinished,
  runInFrame,
  sameChapter,
  scanFrames,
  taskPresent,
  type Frame,
} from './frames.ts';
import { playMedia } from './media.ts';
import { pageAction, watchPage } from './watch.ts';

const submissions = new WeakSet<Document>();

function completed(frame: Frame) {
  if (isFinished(frame.element)) return true;
  const status = frame.doc.querySelector(
    '.workStatus,.work-status,.status,.mark_info',
  )?.textContent;
  if (status && /已完成|待批阅|已提交/.test(status)) return true;
  return (
    !frame.doc.querySelector('.TiMu') &&
    /已完成|待批阅|已提交/.test(frame.doc.body?.innerText ?? '')
  );
}

async function work(frame: Frame, task: Task) {
  const { doc, page } = frame;
  const { signal, settings, progress } = task;
  progress.setStage({ label: '读取作业', hint: '等待题目加载' });
  progress.log('检测到章节作业。');
  const loaded = await waitFor(
    () => completed(frame) || doc.querySelector('.TiMu') !== null,
    signal,
    10000,
    200,
  );
  check(task);
  if (!loaded) throw new UserError('章节作业加载超时，请检查后重试。');
  if (completed(frame)) return true;
  if (submissions.has(doc)) {
    progress.log('本页已请求提交，请核对平台状态。', 'warning');
    return false;
  }
  progress.setStage(null);
  const { count, report } = await answerQuestions(doc, page, 'chapter', task);
  const coverage = report();
  const keepDraft = async (filled: number, reason: string) => {
    progress.log(reason, 'warning');
    if (filled && (await pageAction(page, 'noSubmit', task))) progress.log('已请求平台暂存作业。');
    return false;
  };
  if (coverage.blocker === 'request')
    return keepDraft(
      coverage.filled,
      '本轮出现图片或模型请求异常，已停止自动提交。请核对后重新检查。',
    );
  if (!coverage.filled) {
    progress.log('没有确认填入的题目，本次不会提交。', 'warning');
    return false;
  }
  if (coverage.blocker === 'review')
    return keepDraft(coverage.filled, '有填写结果未能确认，已停止自动提交。请手动核对。');
  if (!settings.autoSubmit || !canSubmit(coverage, settings.submitThreshold)) {
    return keepDraft(
      coverage.filled,
      settings.autoSubmit
        ? `填入率未达 ${settings.submitThreshold}%，保留作业供核对。`
        : '自动提交已关闭，请手动提交。',
    );
  }
  progress.setStage({ label: '准备提交' });
  progress.log(`填入率已达 ${settings.submitThreshold}%，准备提交章节作业。`);
  await delay(settings.interval * 1000, signal);
  check(task);
  if (completed(frame)) return true;
  const beforeSubmit = count();
  if (!canSubmit(beforeSubmit, settings.submitThreshold))
    return keepDraft(beforeSubmit.filled, '填写结果已变化，已取消本次提交。');
  if (typeof pageMethod(page, 'submitCheckTimes', signal) !== 'function') {
    progress.log('未找到确认提交功能，请手动提交。', 'warning');
    return false;
  }
  if (!(await pageAction(page, 'btnBlueSubmit', task))) return false;
  await delay(settings.interval * 500, signal);
  check(task);
  if (completed(frame)) return true;
  if (!canSubmit(count(), settings.submitThreshold)) {
    progress.log('确认前填写结果已变化，请手动核对。', 'warning');
    return false;
  }
  submissions.add(doc);
  if (!(await pageAction(page, 'submitCheckTimes', task))) return false;
  progress.setStage({ label: '等待确认' });
  progress.log('已请求提交，等待平台确认。');
  const confirmed = await waitFor(() => completed(frame), signal, 8000, 300);
  if (!confirmed) {
    progress.log('尚未收到平台确认，已暂停自动跳转。', 'warning');
    return false;
  }
  progress.log('平台已确认作业状态。', 'success');
  return true;
}

async function readDocument(frame: Frame, task: Task) {
  const scroll = () => {
    check(task);
    const viewer = frame.doc.querySelector<HTMLIFrameElement>('#panView');
    const doc = viewer ? viewer.contentDocument : frame.doc;
    if (!doc?.body || !doc.defaultView) throw new UserError('无法访问文档内容，请手动阅读。');
    const top = Math.max(
      doc.body.scrollHeight,
      doc.documentElement.scrollHeight,
      doc.scrollingElement?.scrollHeight ?? 0,
    );
    doc.defaultView.scrollTo({ top, behavior: 'smooth' });
  };
  scroll();
  await delay(Math.max(5, task.settings.interval) * 1000, task.signal);
  scroll();
  task.progress.log('文档已滚动至末页。', 'success');
  return true;
}

async function processFrame(frame: Frame, task: Task) {
  const { kind, doc, element } = frame;
  if (isFinished(element)) return true;
  if (kind === 'work') {
    if (task.settings.autoAnswer) return work(frame, task);
    task.progress.log('自动答题已关闭，跳过章节作业。');
    return true;
  }
  if (kind === 'video' || kind === 'audio') {
    await playMedia(doc, kind, task, () => isFinished(element));
    return true;
  }
  if (kind === 'document') {
    task.progress.setStage({ label: '查看文档', hint: '正在检查文档末页' });
    return readDocument(frame, task);
  }
  task.progress.setStage({ label: '查看电子书', hint: '正在检查电子书末页' });
  const getAttr = pageMethod(frame.page, 'getFrameAttr', task.signal);
  const end = typeof getAttr === 'function' ? getAttr.call(frame.page, 'end') : null;
  if (end == null) throw new UserError('未获取到电子书末页，请手动阅读。');
  if (!(await pageAction(pageWindow(), 'onchangepage', task, end))) return false;
  task.progress.log('已请求显示电子书末页。');
  return true;
}

async function runChapter(page: ReturnType<typeof chapterPage>, task: Task) {
  const { progress, signal, settings } = task;
  progress.clearRows();
  progress.log('正在检查章节任务。');
  const processed = new WeakSet<Document>();
  let canAdvance = true;
  let lastChange = Date.now();
  let warnedUnknown = false;
  // A queued task can disappear while a sibling is running or during the
  // final delay. Never infer completion from a shorter list of tasks.
  let previous = new Set<HTMLIFrameElement>();
  const inspect = () => {
    const scan = scanFrames(page);
    if (canAdvance && [...previous].some((frame) => !taskPresent(frame, scan.tasks))) {
      canAdvance = false;
      progress.log('章节任务框已消失，无法确认完成状态。', 'warning');
    }
    previous = scan.tasks;
    return scan;
  };
  for (;;) {
    check(task);
    const { jobs, loading, blocked, unknown, tasks } = inspect();
    const next = jobs.find((job) => !processed.has(job.doc));
    if (next) {
      try {
        const success = await runInFrame(next, task, (child) => processFrame(next, child));
        if (!success) canAdvance = false;
      } catch (error) {
        check(task);
        if (!isFinished(next.element)) {
          canAdvance = false;
          progress.log(
            cancelled(error)
              ? '任务页面已更换，无法确认完成状态。'
              : messageOf(error, '任务未完成，请手动检查。'),
            'error',
          );
        }
        progress.stopPending();
      }
      progress.setStage(
        canAdvance
          ? { label: '检查中', hint: '正在核对章节任务' }
          : { label: '待核对', hint: '请查看下方提醒', warning: true },
      );
      processed.add(next.doc);
      lastChange = Date.now();
      continue;
    }
    const elapsed = Date.now() - lastChange;
    if (unknown && !warnedUnknown) {
      progress.log('存在未识别的章节任务，等待平台标记完成。', 'warning');
      warnedUnknown = true;
    }
    if (loading || blocked || unknown || (canAdvance && !tasks.size)) {
      if (elapsed >= 15000) {
        progress.setStage({ label: '待核对', hint: '请检查章节任务后重试', warning: true });
        progress.log(
          blocked
            ? '有无法访问的跨域任务，请手动检查。'
            : unknown
              ? '本章还有未识别的任务，请手动完成后重新检查。'
              : '未找到已加载的章节任务，可在页面加载后重新检查。',
          'warning',
        );
        return;
      }
      await delay(400, signal);
      continue;
    }
    if (elapsed < 1200) {
      await delay(300, signal);
      continue;
    }
    if (!canAdvance) {
      progress.setStage({ label: '待核对', hint: '请查看下方提醒', warning: true });
      progress.log('本章仍有待核对的任务，已停止自动跳转。', 'warning');
      return;
    }
    if (!settings.nextChapter) {
      progress.setStage({ label: '检查结束', hint: '自动下一章已关闭' });
      progress.log('本页任务已处理，自动下一章已关闭。', 'success');
      return;
    }
    progress.setStage({ label: '准备切换', hint: '正在检查下一章' });
    await delay(settings.interval * 1000, signal);
    check(task);
    const latest = inspect();
    if (
      !canAdvance ||
      latest.loading ||
      latest.blocked ||
      latest.unknown ||
      latest.jobs.some((job) => !processed.has(job.doc))
    )
      continue;
    const control = document.querySelector<HTMLElement>('#prevNextFocusNext');
    const button =
      document.querySelector<HTMLElement>('.jb_btn.nextChapter, .nextChapter') ?? control;
    if (!button || !canClick(button) || (control && control !== button && !canClick(control))) {
      progress.setStage({ label: '检查结束', hint: '没有可用的下一章' });
      progress.log('没有可用的下一章。');
      return;
    }
    progress.setStage({ label: '已请求切换', hint: '请在课程页面核对' });
    progress.log('正在前往下一章。', 'success');
    button.click();
    return;
  }
}

export function watchChapter(task: Task) {
  watchPage(task, chapterPage, sameChapter, runChapter);
}
