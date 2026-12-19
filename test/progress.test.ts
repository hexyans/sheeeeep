import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Progress, initialSnapshot, summarize } from '../src/core/progress.ts';
import { canSubmit } from '../src/questions/run.ts';

test('the threshold tracks verified fields, never zero or impossible coverage', () => {
  assert.equal(canSubmit({ total: 0, filled: 0 }, 0), false);
  assert.equal(canSubmit({ total: 3, filled: 0 }, 0), false);
  assert.equal(canSubmit({ total: 3, filled: 4 }, 100), false);
  assert.equal(canSubmit({ total: 3, filled: 2 }, 67), false);
  assert.equal(canSubmit({ total: 3, filled: 2 }, 66), true);
  assert.equal(canSubmit({ total: 3, filled: 3 }, 100), true);
  assert.equal(canSubmit({ total: 20, filled: 17 }, 85), true);
});

test('bounded log history and cancellation preserve finished rows', () => {
  let current = initialSnapshot();
  const progress = new Progress((next) => {
    current = next;
  });
  for (let i = 0; i < 205; i++) progress.log(String(i));
  assert.equal(current.logs.length, 150);
  assert.equal(current.logs[0]?.message, '55');
  const before = current;
  const start = progress.append(['a', 'b', 'c']);
  progress.mark(start, 'filled', 'A');
  progress.mark(start + 1, 'asking');
  progress.stopPending();
  assert.deepEqual(
    current.rows.map((r) => r.status),
    ['filled', 'stopped', 'stopped'],
  );
  assert.equal(before.rows.length, 0);
  progress.clearLogs();
  assert.equal(current.logs.length, 0);
  progress.clearRows();
  assert.deepEqual(current, initialSnapshot());
});

test('answer summary counts every state once and drops old locators when a page is cleared', () => {
  let state = initialSnapshot();
  const progress = new Progress((next) => (state = next));
  progress.append(['a', 'b', 'c', 'd', 'e', 'f'], '', [() => 0]);
  progress.mark(0, 'filled', 'A');
  progress.mark(2, 'asking');
  progress.mark(3, 'failed');
  progress.mark(4, 'stopped');
  progress.mark(5, 'review');
  assert.deepEqual(summarize(state.rows), {
    total: 6,
    filled: 1,
    review: 3,
    pending: 2,
    asking: 3,
  });
  assert.equal(progress.locate(0), 0);
  assert.equal(progress.locate(1), null);
  progress.clearRows();
  assert.equal(progress.locate(0), null);
  assert.deepEqual(summarize(state.rows), {
    total: 0,
    filled: 0,
    review: 0,
    pending: 0,
    asking: 0,
  });
});

test('playback snapshots only notify on changes and reset with their chapter', () => {
  const updates: ReturnType<typeof initialSnapshot>[] = [];
  const progress = new Progress((state) => updates.push(state));
  const current = { label: '视频播放中', elapsed: 45, duration: 110, hint: '1.5 倍速' };
  progress.setStage(current);
  progress.setStage({ ...current });
  progress.setStage({ ...current, elapsed: 46 });
  assert.equal(updates.length, 2);
  assert.equal(updates[0]?.stage?.elapsed, 45);
  assert.equal(updates[1]?.stage?.elapsed, 46);
  progress.clearRows();
  assert.deepEqual(updates[2], initialSnapshot());
});
