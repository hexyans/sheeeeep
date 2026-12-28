import { delay, messageOf, UserError, waitFor } from '../core/async.ts';
import { check, cancelled, type Task } from '../core/progress.ts';
import { ProviderUnavailable } from '../models/client.ts';
import type { Settings } from '../core/config.ts';
import type { Answer, Problem } from './answers.ts';
import { textReader, plainText } from './font.ts';
import { fillQuestion } from './fill.ts';
import { locatorFor } from './locate.ts';
import { readQuestion, roots, type Layout } from './read.ts';

// Cache only verified suggestions. Both the settings snapshot and live
// element are weak keys, so navigation or configuration changes discard them.
type Saved = { problem: Problem; answer: Answer };
const history = new WeakMap<Settings, WeakMap<HTMLElement, Saved>>();

function sameProblem(a: Problem, b: Problem) {
  return (
    a.stem === b.stem &&
    a.kind === b.kind &&
    a.blanks === b.blanks &&
    a.origin === b.origin &&
    a.options.length === b.options.length &&
    a.options.every((v, i) => v === b.options[i]) &&
    a.images.length === b.images.length &&
    a.images.every((v, i) => v === b.images[i])
  );
}

export interface Coverage {
  total: number;
  filled: number;
  blocker?: 'request' | 'review';
}

export function canSubmit({ total, filled, blocker }: Coverage, threshold: number) {
  return (
    !blocker && total > 0 && filled > 0 && filled <= total && filled * 100 >= threshold * total
  );
}

// Re-read the controls at the decision point. Receiving a model suggestion
// alone gives no evidence that the site accepted it, or that it is correct.
export async function answerQuestions(doc: Document, page: Window, layout: Layout, task: Task) {
  const { progress, settings, signal, model } = task;
  check(task);
  const elements = roots(doc, layout);
  if (!elements.length) throw new UserError('暂未识别到题目，请等待页面加载后重试。');
  const reader = layout !== 'zhs' && settings.apiKey ? await textReader(doc, signal) : plainText;
  check(task);
  const questions = elements.map((root) => readQuestion(root, layout, reader));
  // Avoid counting skeleton rows as failed questions while a page is still
  // rendering. Re-read only incomplete rows, with a bounded wait.
  if (questions.some((question) => question.pending)) {
    await waitFor(
      () => {
        check(task);
        questions.forEach((question, index) => {
          if (question.pending) questions[index] = readQuestion(question.root, layout, reader);
        });
        return questions.every((question) => !question.pending);
      },
      signal,
      4000,
      300,
    );
    check(task);
  }
  const start = progress.append(
    questions.map((q) => q.problem.stem || '无法读取题干'),
    settings.apiKey ? '' : '尚未配置 API Key。',
    elements.map((root) => locatorFor(root, layout)),
  );
  const verified = new Map<number, () => boolean>();
  const saved = history.get(settings) ?? new WeakMap<HTMLElement, Saved>();
  history.set(settings, saved);
  let requested = false;
  let suggested = 0;
  progress.log(`识别到 ${questions.length} 道题。`);
  if (!settings.apiKey) progress.log('请在设置中填写 API Key，保存后可开始答题。', 'warning');
  try {
    for (const [index, question] of questions.entries()) {
      if (!settings.apiKey) break;
      check(task);
      const id = start + index;
      const { root, problem, issue } = question;
      let suggestion = '';
      try {
        if (issue) throw new UserError(issue);
        const ensureCurrent = () => {
          check(task);
          if (!root.isConnected || root.ownerDocument !== doc)
            throw new UserError('页面已切换，已停止填写。');
        };
        const currentQuestion = () => {
          const latest = readQuestion(root, layout, reader);
          if (!latest.issue && sameProblem(latest.problem, problem)) return latest;
        };
        const ensureSameQuestion = () => {
          ensureCurrent();
          const latest = currentQuestion();
          if (!latest) throw new UserError('题目内容已变化，已跳过。');
          return latest;
        };
        const previous = saved.get(root);
        let answer: Answer;
        if (previous && sameProblem(previous.problem, problem)) {
          answer = previous.answer;
        } else {
          if (requested) await delay(settings.interval * 1000, signal);
          ensureSameQuestion();
          progress.mark(id, 'asking');
          requested = true;
          answer = await model.answer(problem, settings, signal, ensureSameQuestion);
        }
        // A missing suggestion can be allowed by a partial threshold. Once
        // suggested, an answer must remain verified through confirmation.
        suggested++;
        // A re-render can preserve the prompt while replacing selected controls.
        const latest = ensureSameQuestion();
        suggestion = answer.values.join('、');
        const confirmed = await fillQuestion(latest, answer, page, signal, ensureCurrent);
        ensureCurrent();
        saved.set(root, { problem, answer });
        verified.set(id, () => !!currentQuestion() && confirmed());
        progress.mark(id, 'filled', suggestion);
      } catch (error) {
        check(task);
        if (cancelled(error)) throw error;
        const message = messageOf(error, '页面未能处理这道题，请手动核对。');
        progress.mark(
          id,
          suggestion ? 'review' : 'failed',
          suggestion ? `${suggestion}\n${message}` : message,
        );
        if (error instanceof ProviderUnavailable) {
          progress.log(message + '已停止本页后续查询。', 'error', 'model');
          break;
        }
      }
    }
    const count = (): Coverage => {
      check(task);
      const currentRoots = roots(doc, layout);
      if (
        currentRoots.length !== elements.length ||
        elements.some((el, i) => el !== currentRoots[i])
      ) {
        throw new UserError('题目列表已变化，请重新检查本页。');
      }
      let filled = 0;
      for (const [id, verify] of verified) {
        let ok = false;
        try {
          ok = verify();
        } catch {
          check(task);
        }
        if (ok) filled++;
        else progress.mark(id, 'review', '内容已变化，请重新核对。');
      }
      const blocker = model.hasRequestFailure(settings)
        ? 'request'
        : filled < suggested
          ? 'review'
          : undefined;
      return { filled, total: questions.length, blocker };
    };
    // Let the caller report and act on one live count, then recheck after each delay.
    return {
      count,
      report() {
        const coverage = count();
        const { filled, total } = coverage;
        progress.log(
          `已确认填入 ${filled} / ${total} 道题。`,
          filled === total ? 'success' : 'warning',
        );
        return coverage;
      },
    };
  } finally {
    if (!signal.aborted) progress.stopPending();
  }
}
