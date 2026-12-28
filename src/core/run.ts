import type { Settings } from './config.ts';
import { pages, type Page } from './routes.ts';
import { check, type Task } from './progress.ts';
import { watchChapter } from '../platforms/chapter.ts';
import { watchQuestions } from '../platforms/standalone.ts';

function answerMode({ autoAnswer, apiKey }: Settings) {
  if (!autoAnswer) return '自动答题已关闭。';
  return apiKey ? '自动答题已开启。' : '答题前请先填写 API Key。';
}

function logCourse({ settings, progress }: Task, previous: Settings | null) {
  if (previous === settings) {
    progress.log('已重新检查课程首页。');
    return;
  }
  const { rate, muted, nextChapter, autoAnswer } = settings;
  if (!previous) progress.log(`已进入${pages.course}。`);
  if (!previous || previous.rate !== rate || previous.muted !== muted) {
    progress.log(`音视频 ${rate} 倍速，${muted ? '静音' : '有声'}播放。`);
  }
  if (previous?.nextChapter !== nextChapter) {
    progress.log(nextChapter ? '完成任务后自动进入下一章。' : '完成任务后请手动切换章节。');
  }
  const mode = answerMode(settings);
  if (!previous || answerMode(previous) !== mode) progress.log(mode);
  if (!previous) progress.log(autoAnswer ? '等待打开章节或作业。' : '等待打开章节。');
}

export function runPage(page: Page, task: Task, previous: Settings | null = null) {
  check(task);
  const { progress, settings } = task;
  progress.clearRows();
  if (page === 'course') {
    logCourse(task, previous);
    return;
  }
  progress.log(`已进入${pages[page]}。`);
  if (page === 'chapter') {
    watchChapter(task);
  } else if (!settings.autoAnswer) {
    progress.setStage({ label: '已跳过', hint: '自动答题已关闭' });
    progress.log('自动答题已关闭，跳过本页题目。');
  } else {
    watchQuestions(page, task);
  }
}
