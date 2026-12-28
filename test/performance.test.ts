import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Progress, type Totals } from '../src/core/progress.ts';

for (const size of [150, 500, 1000]) {
  test(`progress benchmark for ${size} questions`, (t) => {
    const titles = Array.from({ length: size }, (_, i) => '题目 ' + (i + 1));
    const times: number[] = [];
    // Measure the producer and the panel's aggregate read together. Wall time
    // is diagnostic only: test runners can share a CPU with other processes.
    for (let round = 0; round < 14; round++) {
      let totals: Totals | undefined;
      let samples = 0;
      const progress = new Progress((snapshot) => {
        totals = snapshot.totals;
        samples += totals.asking;
      });
      const start = performance.now();
      progress.append(titles);
      for (let i = 0; i < size; i++) {
        progress.mark(i, 'asking');
        progress.mark(i, i % 5 === 0 ? 'review' : 'filled');
      }
      if (round >= 3) times.push(performance.now() - start);
      assert.equal(samples, (size * (size + 1)) / 2);
      assert.deepEqual(totals, {
        total: size,
        filled: size * 0.8,
        review: size / 5,
        pending: 0,
        asking: 0,
      });
    }
    times.sort((a, b) => a - b);
    t.diagnostic(`${size} questions, ${2 * size} updates, median ${times[5]!.toFixed(3)} ms`);
  });
}
