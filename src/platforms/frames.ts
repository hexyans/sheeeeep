import { abortable } from '../core/async.ts';
import { check, childTask, type Task } from '../core/progress.ts';

type Kind = 'work' | 'audio' | 'video' | 'document' | 'book';

export function frameKind(src: string): Kind | null {
  let url: URL;
  try {
    url = new URL(src, 'https://course.invalid');
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  const path = url.pathname.toLowerCase();
  if (path.includes('/api/work')) return 'work';
  if (path.includes('/video')) return 'video';
  if (path.includes('/audio')) return 'audio';
  if (/\/modules\/(?:pptx?|docx?|pdf)(?:[./]|$)/.test(path)) return 'document';
  if (path.includes('/modules/innerbook')) return 'book';
  return null;
}

function content(frame: HTMLIFrameElement) {
  try {
    return frame.contentDocument;
  } catch {
    return null;
  }
}

export function chapterPage() {
  const frame =
    document.querySelector<HTMLIFrameElement>(
      'iframe#iframe, iframe#chapterIframe, iframe[name="iframe"]',
    ) ??
    document.querySelector<HTMLIFrameElement>('iframe[src*="/cards"]') ??
    document.querySelector('iframe');
  return { frame, src: frame?.src, doc: frame ? content(frame) : null };
}

type Page = ReturnType<typeof chapterPage>;

export function sameChapter(left: Page, right: Page) {
  return left.frame === right.frame && left.src === right.src && left.doc === right.doc;
}

export interface Frame {
  element: HTMLIFrameElement;
  kind: Kind;
  doc: Document;
  page: Window;
  src: string;
}

export function isFinished(element: HTMLIFrameElement) {
  return !!element.closest('.ans-job-finished');
}

// Scanning stops at a completed wrapper. Its descendants count as present
// only while the same documents remain attached all the way to that wrapper.
export function taskPresent(frame: HTMLIFrameElement, tasks: Set<HTMLIFrameElement>) {
  if (tasks.has(frame)) return true;
  while (frame.isConnected) {
    const parent = frame.ownerDocument.defaultView?.frameElement as HTMLIFrameElement | null;
    if (!parent || content(parent) !== frame.ownerDocument) return false;
    if (tasks.has(parent)) return isFinished(parent);
    frame = parent;
  }
  return false;
}

export function scanFrames(page: Page) {
  const jobs: Frame[] = [];
  const tasks = new Set<HTMLIFrameElement>();
  let loading = false;
  let blocked = false;
  let unknown = false;
  let finished = 0;
  const visit = (frame: HTMLIFrameElement) => {
    const doc = content(frame);
    const kind = frameKind(frame.src || doc?.URL || '');
    const marker =
      frame.parentElement?.querySelector(':scope > .ans-job-icon') || frame.closest('.ans-job');
    const relevant = kind && (kind === 'work' || marker);
    const done = isFinished(frame);
    if (relevant || marker || done) tasks.add(frame);
    if (done) {
      finished++;
      return;
    }
    if (frame.src.startsWith('javascript:')) {
      if (marker) unknown = true;
      return;
    }
    if (!doc || !frame.contentWindow) {
      if (relevant || marker || frame === page.frame) blocked = true;
      return;
    }
    if (doc.readyState !== 'complete' || (doc.URL === 'about:blank' && !!frame.src)) {
      if (relevant || frame === page.frame || marker) loading = true;
      return;
    }
    if (relevant) {
      jobs.push({ element: frame, kind, doc, page: frame.contentWindow, src: frame.src });
      return;
    }
    const previous = jobs.length + finished;
    for (const nested of doc.querySelectorAll('iframe')) visit(nested);
    // An unrecognized wrapper can contain a supported child. A required
    // activity with no known child must never count as a completed chapter.
    if (marker && previous === jobs.length + finished && !loading && !blocked) unknown = true;
  };
  if (page.frame) {
    if (frameKind(page.frame.src)) {
      for (const frame of document.querySelectorAll('iframe')) visit(frame);
    } else visit(page.frame);
  }
  return { jobs, loading, blocked, unknown, tasks };
}

// A nested task can navigate independently of the main chapter iframe.
export async function runInFrame<T>(frame: Frame, task: Task, run: (task: Task) => Promise<T>) {
  check(task);
  const { task: child, cancel } = childTask(
    task,
    () =>
      frame.element.isConnected &&
      content(frame.element) === frame.doc &&
      frame.element.src === frame.src,
  );
  try {
    check(child);
    const result = await abortable<T>(child.signal, (resolve, reject) => {
      void run(child).then(resolve, reject);
      const timer = setInterval(child.current, 250);
      return () => clearInterval(timer);
    });
    check(child);
    return result;
  } finally {
    cancel();
  }
}
