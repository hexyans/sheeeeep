import type { Settings } from './config.ts';
import { childController } from './async.ts';
import type { Model } from '../models/client.ts';

export type Level = 'info' | 'success' | 'warning' | 'error';
export interface LogEntry {
  id: number;
  time: string;
  message: string;
  level: Level;
  action?: 'model';
}

export interface Row {
  readonly title: string;
  readonly status: 'waiting' | 'asking' | 'filled' | 'review' | 'failed' | 'stopped';
  readonly result: string;
}

export function needsReview(row: Row) {
  return row.status === 'review' || row.status === 'failed' || row.status === 'stopped';
}

function category(row: Row) {
  return row.status === 'filled' ? 'filled' : needsReview(row) ? 'review' : 'pending';
}

function emptyTotals() {
  return { total: 0, filled: 0, review: 0, pending: 0, asking: 0 };
}
export type Totals = ReturnType<typeof emptyTotals>;

export function summarize(rows: readonly Row[]) {
  const totals = emptyTotals();
  totals.total = rows.length;
  rows.forEach((row, index) => {
    if (row.status === 'filled') totals.filled++;
    else if (needsReview(row)) totals.review++;
    else {
      totals.pending++;
      if (row.status === 'asking') totals.asking = index + 1;
    }
  });
  return totals;
}

export interface Stage {
  label: string;
  hint?: string;
  warning?: boolean;
  elapsed?: number;
  duration?: number;
}

export interface Snapshot {
  stage: Stage | null;
  logs: LogEntry[];
  chunks: readonly (readonly Row[])[];
  totals: Totals;
}

// Only the tail may be short. A mark copies the chunk index and one small chunk.
const chunkSize = 64;

export function initialSnapshot(): Snapshot {
  return { logs: [], chunks: [], totals: emptyTotals(), stage: null };
}

// Progress crosses into the panel as plain text. No page nodes, credentials
// or model request bodies are retained in the UI after a chapter change.
export class Progress {
  private state = initialSnapshot();
  private id = 0;
  private targets = new Map<number, () => number | null>();
  private asking = new Set<number>();
  locate(index: number) {
    return this.targets.get(index)?.() ?? null;
  }
  private publish: (state: Snapshot) => void;

  constructor(publish: (state: Snapshot) => void) {
    this.publish = publish;
  }

  private update(change: Partial<Snapshot>) {
    this.state = { ...this.state, ...change };
    this.publish(this.state);
  }

  log(message: string, level: Level = 'info', action?: 'model') {
    const time = new Date().toTimeString().slice(0, 8);
    const entry = { id: ++this.id, time, message, level, action };
    this.update({ logs: [...this.state.logs.slice(-149), entry] });
  }

  clearLogs() {
    this.update({ logs: [] });
  }

  clearRows() {
    this.targets.clear();
    this.asking.clear();
    this.update({ chunks: [], totals: emptyTotals(), stage: null });
  }

  setStage(stage: Stage | null) {
    const before = this.state.stage;
    if (
      before === stage ||
      (before &&
        stage &&
        before.label === stage.label &&
        before.hint === stage.hint &&
        before.warning === stage.warning &&
        before.elapsed === stage.elapsed &&
        before.duration === stage.duration)
    )
      return;
    this.update({ stage });
  }

  append(titles: string[], unavailable = '', targets: Array<() => number | null> = []) {
    const start = this.state.totals.total;
    if (!titles.length) return start;
    targets.forEach((target, i) => this.targets.set(start + i, target));
    const chunks = this.state.chunks.slice();
    let i = 0;
    while (i < titles.length) {
      const part = Math.floor((start + i) / chunkSize);
      const chunk = chunks[part]?.slice() ?? [];
      while (i < titles.length && chunk.length < chunkSize) {
        chunk.push({
          title: titles[i]!,
          status: unavailable ? 'failed' : 'waiting',
          result: unavailable,
        });
        i++;
      }
      chunks[part] = chunk;
    }
    const totals = { ...this.state.totals };
    totals.total += titles.length;
    totals[unavailable ? 'review' : 'pending'] += titles.length;
    this.update({ chunks, totals });
    return start;
  }

  mark(index: number, status: Row['status'], result = '') {
    const part = Math.floor(index / chunkSize);
    const offset = index % chunkSize;
    const original = this.state.chunks[part];
    const before = original?.[offset];
    if (!original || !before || (status === before.status && result === before.result)) return;

    const next = { ...before, status, result };
    const chunks = this.state.chunks.slice();
    const chunk = original.slice();
    chunk[offset] = next;
    chunks[part] = chunk;
    const totals = { ...this.state.totals };
    totals[category(before)]--;
    totals[category(next)]++;
    // As in summarize(), the highest active question number wins.
    if (status === 'asking') {
      this.asking.add(index + 1);
      totals.asking = Math.max(totals.asking, index + 1);
    } else if (before.status === 'asking') {
      this.asking.delete(index + 1);
      if (totals.asking === index + 1) {
        totals.asking = 0;
        for (const number of this.asking) totals.asking = Math.max(totals.asking, number);
      }
    }
    this.update({ chunks, totals });
  }

  stopPending() {
    const { totals, chunks } = this.state;
    if (!totals.pending) return;
    this.asking.clear();
    const pending = (row: Row) => category(row) === 'pending';
    this.update({
      chunks: chunks.map((chunk) =>
        chunk.some(pending)
          ? chunk.map((row) => (pending(row) ? { ...row, status: 'stopped' } : row))
          : chunk,
      ),
      totals: { ...totals, review: totals.review + totals.pending, pending: 0, asking: 0 },
    });
  }
}

export interface Task {
  settings: Settings;
  model: Model;
  signal: AbortSignal;
  progress: Progress;
  current(): boolean;
}

// A response can observe a temporary route or frame change between polling
// ticks. Once stale, a task must stay cancelled even if its page returns.
export function childTask(parent: Task, matches: () => boolean) {
  const controller = childController(parent.signal);
  const { signal } = controller;
  const cancel = () => controller.abort();
  const task: Task = {
    ...parent,
    signal,
    current() {
      if (signal.aborted) return false;
      if (parent.current() && matches()) return true;
      cancel();
      return false;
    },
  };
  return { task, cancel };
}

export function check(task: Task) {
  task.signal.throwIfAborted();
  if (!task.current()) throw new DOMException('Page changed', 'AbortError');
}

export function cancelled(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError';
}
