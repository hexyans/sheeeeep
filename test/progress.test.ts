import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Progress, initialSnapshot } from '../src/core/progress.ts';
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
