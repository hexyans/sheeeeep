import type { Page } from './routes.ts';
import { pages } from './routes.ts';
import { check, type Task } from './progress.ts';
import { watchChapter } from '../platforms/chapter.ts';
import { watchQuestions } from '../platforms/standalone.ts';

export function runPage(page: Page, task: Task) {
  check(task);
  const { progress, settings } = task;
  progress.clearRows();
  progress.log(`已进入${pages[page]}。`);
  if (page === 'course') {
    progress.log('打开章节或作业后，助手会在对应页面处理任务。');
    if (!settings.apiKey) progress.log('答题前请先配置模型和 API Key。', 'info', 'settings');
  } else if (page === 'chapter') {
    watchChapter(task);
  } else {
    watchQuestions(page, task);
  }
}
