import type { Settings } from './config.ts';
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
  title: string;
  status: 'waiting' | 'asking' | 'filled' | 'review' | 'failed' | 'stopped';
  result: string;
}

export function needsReview(row: Row) {
  return row.status === 'review' || row.status === 'failed' || row.status === 'stopped';
}

export function summarize(rows: Row[]) {
  const totals = { total: rows.length, filled: 0, review: 0, pending: 0, asking: 0 };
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
export type Totals = ReturnType<typeof summarize>;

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
  rows: Row[];
}

export function initialSnapshot(): Snapshot {
  return { logs: [], rows: [], stage: null };
}

// Progress crosses into the panel as plain text. No page nodes, credentials
// or model request bodies are retained in the UI after a chapter change.
export class Progress {
  private state = initialSnapshot();
  private id = 0;
  private targets = new Map<number, () => number | null>();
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
    this.update({ rows: [], stage: null });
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
    const start = this.state.rows.length;
    targets.forEach((target, i) => this.targets.set(start + i, target));
    const rows = titles.map((title): Row => ({
      title,
      status: unavailable ? 'failed' : 'waiting',
      result: unavailable,
    }));
    this.update({ rows: [...this.state.rows, ...rows] });
    return start;
  }

  mark(index: number, status: Row['status'], result = '') {
    const rows = this.state.rows.slice();
    if (!rows[index]) return;
    rows[index] = { ...rows[index], status, result };
    this.update({ rows });
  }

  stopPending() {
    if (!this.state.rows.some((row) => row.status === 'waiting' || row.status === 'asking')) return;
    this.update({
      rows: this.state.rows.map((row) =>
        row.status === 'asking' || row.status === 'waiting' ? { ...row, status: 'stopped' } : row,
      ),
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

export function check(task: Task) {
  task.signal.throwIfAborted();
  if (!task.current()) throw new DOMException('Page changed', 'AbortError');
}

export function cancelled(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError';
}
