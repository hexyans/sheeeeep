import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Progress, initialSnapshot, summarize, type Row } from '../src/core/progress.ts';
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
    current.chunks.flat().map((r) => r.status),
    ['filled', 'stopped', 'stopped'],
  );
  assert.equal(before.chunks.length, 0);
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
  assert.deepEqual(state.totals, {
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
  assert.deepEqual(state.totals, {
    total: 0,
    filled: 0,
    review: 0,
    pending: 0,
    asking: 0,
  });
});

test('incremental counts match a full recount across batches, overlapping queries and resets', () => {
  let state = initialSnapshot();
  const progress = new Progress((next) => {
    state = next;
    assert.deepEqual(state.totals, summarize(state.chunks.flat()));
  });
  const statuses: Row['status'][] = ['waiting', 'asking', 'review', 'failed', 'filled', 'stopped'];
  for (let round = 0; round < 3; round++) {
    assert.equal(progress.append(['first'], '', [() => 1]), 0);
    const batch = Array.from({ length: 173 }, (_, i) => 'Q' + i);
    assert.equal(progress.append(batch, 'missing', [() => 2]), 1);
    assert.equal(progress.append(['last']), 174);
    assert.equal(progress.locate(1), 2);
    progress.mark(174, 'asking');
    progress.mark(2, 'asking');
    assert.equal(state.totals.asking, 175);
    progress.mark(174, 'filled', 'B');
    assert.equal(state.totals.asking, 3);
    progress.mark(174, 'filled', 'C');
    assert.equal(state.chunks.flat()[174]?.result, 'C');
    for (let i = 0; i < 500; i++) {
      progress.mark((i * 67 + round) % 175, statuses[i % statuses.length]!, String(i));
      if (i % 127 === 0) progress.stopPending();
    }
    progress.stopPending();
    assert.equal(state.totals.pending, 0);
    assert.equal(state.totals.asking, 0);
    progress.mark(101, 'asking');
    progress.clearRows();
    assert.equal(progress.locate(1), null);
    assert.deepEqual(state, initialSnapshot());
  }
});

test('a large list shares unchanged chunks and rows without mutating published snapshots', () => {
  let state = initialSnapshot();
  const progress = new Progress((next) => (state = next));
  const titles = Array.from({ length: 10000 }, (_, i) => 'Q' + i);
  progress.append(titles, 'unavailable');
  const before = state;
  const index = 7654;
  progress.mark(index, 'asking');
  const asking = state;
  const changed = asking.chunks.filter((chunk, i) => chunk !== before.chunks[i]);
  assert.equal(changed.length, 1);
  assert.ok(changed[0]!.length <= 128);
  const oldRows = before.chunks.flat();
  const rows = asking.chunks.flat();
  assert.equal(oldRows[index]?.status, 'failed');
  assert.equal(before.totals.review, 10000);
  assert.equal(rows[index]?.title, titles[index]);
  assert.equal(rows[index]?.status, 'asking');
  assert.equal(rows.filter((row, i) => row !== oldRows[i]).length, 1);
  for (const invalid of [-1, 10000, 0.5, NaN]) progress.mark(invalid, 'filled');
  progress.mark(index, 'asking');
  assert.equal(state, asking);
  progress.stopPending();
  assert.equal(state.chunks.filter((chunk, i) => chunk !== asking.chunks[i]).length, 1);
  assert.equal(asking.totals.asking, index + 1);
  assert.equal(asking.chunks.flat()[index]?.status, 'asking');
  assert.equal(state.chunks.flat()[index]?.status, 'stopped');
  const stopped = state;
  progress.stopPending();
  assert.equal(state, stopped);
  progress.append(['another']);
  assert.equal(stopped.chunks.flat().length, titles.length);
  assert.equal(state.chunks.flat().at(-1)?.title, 'another');
  assert.deepEqual(state.totals, summarize(state.chunks.flat()));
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
