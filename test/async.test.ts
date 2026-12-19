import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequest, type Transport } from '../src/core/gm.ts';
import { delay, waitFor } from '../src/core/async.ts';

const options = {
  method: 'POST' as const,
  url: 'https://example.test/chat/completions',
  timeout: 2000,
};

test('cancelling a task aborts its active request and ignores late completions', async () => {
  const controller = new AbortController();
  let count = 0;
  let pending: Parameters<Transport>[0] | undefined;
  const request = createRequest((handlers) => {
    pending = handlers;
    return {
      abort() {
        count++;
        handlers.onabort();
      },
    };
  });
  const result = request(options, controller.signal);
  assert.equal(pending?.anonymous, true);
  assert.equal(pending?.redirect, 'error');
  controller.abort();
  pending?.onload({ status: 200 });
  await assert.rejects(result, { name: 'AbortError' });
  assert.equal(count, 1);
  await assert.rejects(request(options, controller.signal), { name: 'AbortError' });
  assert.equal(count, 1);
});

test('rejects redirects, network failures and timeouts without propagating sensitive data', async () => {
  const signal = new AbortController().signal;
  const run = (transport: Transport) => createRequest(transport)(options, signal);
  await assert.rejects(
    run((h) => h.onload({ status: 200, finalUrl: 'https://other.example/' })),
    /重定向/,
  );
  await assert.rejects(
    run((h) => h.ontimeout()),
    /超时/,
  );
  await assert.rejects(
    run((h) => h.onerror()),
    /跨域/,
  );
  await assert.rejects(
    run(() => {
      throw new Error('secret');
    }),
    /跨域/,
  );
  await assert.rejects(
    run((h) => h.onabort()),
    /取消/,
  );
  assert.deepEqual(await run((h) => h.onload({ status: 200 })), { status: 200 });
});

test('stops waiting immediately on abort and returns null for absent elements', async () => {
  const controller = new AbortController();
  const signal = controller.signal;
  assert.equal(await waitFor(() => 'ready', signal, 1), 'ready');
  assert.equal(await waitFor(() => null, signal, 0), null);
  const task = delay(30000, signal);
  controller.abort();
  await assert.rejects(task, { name: 'AbortError' });
  await assert.rejects(
    waitFor(() => true, signal, 1000),
    { name: 'AbortError' },
  );
});

test('a page callback that never resolves cannot hold a paused task open', async () => {
  const { pageAction } = await import('../src/platforms/watch.ts');
  const { Progress } = await import('../src/core/progress.ts');
  const { defaults } = await import('../src/core/config.ts');
  const { createModel } = await import('../src/models/client.ts');
  const controller = new AbortController();
  const page = { busy: () => new Promise(() => {}), failed: () => false } as unknown as Window;
  const task = {
    signal: controller.signal,
    progress: new Progress(() => {}),
    settings: defaults,
    model: createModel(async () => ({ status: 500 })),
    current: () => true,
  };
  assert.equal(await pageAction(page, 'missing', task), false);
  assert.equal(await pageAction(page, 'failed', task), false);
  const result = pageAction(page, 'busy', task);
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
});
