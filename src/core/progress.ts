import type { Settings } from './config.ts';
import type { Model } from '../models/client.ts';

export type Tab = 'activity' | 'answers' | 'settings';
export type Level = 'info' | 'success' | 'warning' | 'error';
export interface LogEntry {
  id: number;
  time: string;
  message: string;
  level: Level;
  action?: Tab;
}

export interface Row {
  title: string;
  status: 'waiting' | 'asking' | 'filled' | 'review' | 'failed' | 'stopped';
  result: string;
}

export interface Snapshot {
  logs: LogEntry[];
  rows: Row[];
}

export function initialSnapshot(): Snapshot {
  return { logs: [], rows: [] };
}

// Progress crosses into the panel as plain text. No page nodes, credentials
// or model request bodies are retained in the UI after a chapter change.
export class Progress {
  private state = initialSnapshot();
  private id = 0;
  private publish: (state: Snapshot) => void;

  constructor(publish: (state: Snapshot) => void) {
    this.publish = publish;
  }

  private update(change: Partial<Snapshot>) {
    this.state = { ...this.state, ...change };
    this.publish(this.state);
  }

  log(message: string, level: Level = 'info', action?: Tab) {
    const time = new Date().toTimeString().slice(0, 8);
    const entry = { id: ++this.id, time, message, level, action };
    this.update({ logs: [...this.state.logs.slice(-149), entry] });
  }

  clearLogs() {
    this.update({ logs: [] });
  }

  clearRows() {
    this.update({ rows: [] });
  }

  append(titles: string[], unavailable = '') {
    const start = this.state.rows.length;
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
