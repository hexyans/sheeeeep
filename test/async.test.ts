import { test } from 'node:test';
import { getEventListeners } from 'node:events';
import assert from 'node:assert/strict';
import { createRequest, type Transport } from '../src/core/gm.ts';
import { childController, delay, waitFor } from '../src/core/async.ts';
import { channel, runAction } from '../src/extension/channel.ts';
import { request as chromeRequest } from '../src/extension/content.ts';
import { runInFrame, type Frame } from '../src/platforms/frames.ts';
import { Progress, type Task } from '../src/core/progress.ts';
import { defaults } from '../src/core/config.ts';
import { createModel } from '../src/models/client.ts';

const options = {
  method: 'POST' as const,
  url: 'https://example.test/chat/completions',
  timeout: 2000,
};

function taskFor(signal: AbortSignal): Task {
  return {
    signal,
    progress: new Progress(() => {}),
    settings: defaults,
    model: createModel(async () => ({ status: 500 })),
    current: () => true,
  };
}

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

test('cancellation during transport setup still aborts the returned handle exactly once', async () => {
  for (const timeout of [false, true]) {
    const controller = new AbortController();
    let aborted = 0;
    const request = createRequest((handlers) => {
      if (timeout) handlers.ontimeout();
      else controller.abort();
      return {
        abort() {
          aborted++;
          handlers.onabort();
        },
      };
    });
    await assert.rejects(
      request(options, controller.signal),
      timeout ? /超时/ : { name: 'AbortError' },
    );
    controller.abort();
    assert.equal(aborted, 1);
  }
});

test('a completed GM request cannot be aborted by a second synchronous callback', async () => {
  const controller = new AbortController();
  let aborted = 0;
  const request = createRequest((handlers) => {
    handlers.onload({ status: 200 });
    controller.abort();
    handlers.ontimeout();
    return {
      abort: () => {
        aborted++;
      },
    };
  });
  assert.deepEqual(await request(options, controller.signal), { status: 200 });
  assert.equal(aborted, 0);
});

test('child cancellation never interrupts siblings and late children inherit the reason', () => {
  const parent = new AbortController();
  const first = childController(parent.signal);
  const second = childController(parent.signal);
  first.abort();
  assert.ok(!second.signal.aborted);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 1);
  const reason = new DOMException('Page changed', 'AbortError');
  parent.abort(reason);
  assert.equal(second.signal.reason, reason);
  assert.equal(childController(parent.signal).signal.reason, reason);
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0);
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
  await assert.rejects(delay(10, signal), { name: 'AbortError' });
  await assert.rejects(
    waitFor(() => true, signal, 1000),
    { name: 'AbortError' },
  );
});

test('a page callback that never resolves cannot hold a paused task open', async () => {
  const { pageAction } = await import('../src/platforms/watch.ts');
  const controller = new AbortController();
  const page = {
    busy: () => new Promise(() => {}),
    failed: () => false,
    interrupted() {
      throw new DOMException('Page operation interrupted', 'AbortError');
    },
  } as unknown as Window;
  const task = taskFor(controller.signal);
  assert.equal(await pageAction(page, 'missing', task), false);
  assert.equal(await pageAction(page, 'failed', task), false);
  assert.equal(await pageAction(page, 'interrupted', task), false);
  assert.equal(getEventListeners(task.signal, 'abort').length, 0);
  const result = pageAction(page, 'busy', task);
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
});

test('frame cancellation stops polling even when the nested operation ignores its signal', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const doc = {};
  const element = { isConnected: true, contentDocument: doc, src: '/work' };
  const frame = { element, doc, src: element.src } as Frame;
  const controller = new AbortController();
  const task = taskFor(controller.signal);
  let checks = 0;
  task.current = () => ++checks > 0;
  for (let i = 0; i < 100; i++) {
    const finished = await runInFrame(frame, task, async (child) => child);
    assert.ok(finished.signal.aborted);
    assert.equal(getEventListeners(task.signal, 'abort').length, 0);
  }
  const pending = runInFrame(frame, task, () => new Promise(() => {}));
  element.isConnected = false;
  t.mock.timers.tick(250);
  const before = checks;
  t.mock.timers.tick(1000);
  assert.equal(checks, before);
  assert.equal(getEventListeners(task.signal, 'abort').length, 0);
  await assert.rejects(pending, { name: 'AbortError' });
  element.isConnected = true;
  const paused = runInFrame(frame, task, () => new Promise(() => {}));
  controller.abort();
  await assert.rejects(paused, { name: 'AbortError' });
});

test('Chrome requests close a port once and remove listeners on every exit path', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome');
  });
  for (const mode of ['reply', 'abort', 'disconnect', 'timeout', 'send', 'setup']) {
    const controller = new AbortController();
    let closed = 0;
    let sent = 0;
    function event() {
      const listeners = new Set<(value?: unknown) => void>();
      return {
        listeners,
        addListener: listeners.add.bind(listeners),
        removeListener: listeners.delete.bind(listeners),
        emit: (value?: unknown) => listeners.forEach((fn) => fn(value)),
      };
    }
    const onMessage = event();
    const onDisconnect = event();
    if (mode === 'setup')
      onMessage.addListener = () => {
        throw new Error('reloaded');
      };
    const port = {
      onMessage,
      onDisconnect,
      postMessage() {
        sent++;
        if (mode === 'send') throw new Error('reloaded');
        if (mode === 'reply') onMessage.emit({ status: 200 });
      },
      disconnect() {
        closed++;
      },
    };
    Reflect.set(globalThis, 'chrome', { runtime: { connect: () => port } });
    const pending = chromeRequest(options, controller.signal);
    if (mode === 'abort') controller.abort();
    if (mode === 'disconnect') onDisconnect.emit();
    if (mode === 'timeout') t.mock.timers.tick(options.timeout);
    if (mode === 'reply') assert.deepEqual(await pending, { status: 200 });
    else await assert.rejects(pending, mode === 'abort' ? { name: 'AbortError' } : /请求/);
    onMessage.emit({ status: 200 });
    controller.abort();
    t.mock.timers.tick(40000);
    assert.equal(closed, 1, mode);
    assert.equal(sent, mode === 'setup' ? 0 : 1, mode);
    assert.equal(onMessage.listeners.size + onDisconnect.listeners.size, 0, mode);
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  }
});

test('an extension action drops its reply listener on pause and rejects malformed replies', async (t) => {
  const doc = new EventTarget();
  Reflect.set(globalThis, 'document', doc);
  Reflect.set(globalThis, 'window', {});
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'window');
  });
  let reply = '';
  doc.addEventListener(channel, (event) => {
    reply = JSON.parse((event as CustomEvent).detail).reply;
  });
  const controller = new AbortController();
  const running = runAction(window, 'noSubmit', [], controller.signal);
  assert.equal(getEventListeners(doc, reply).length, 1);
  controller.abort();
  assert.equal(getEventListeners(doc, reply).length, 0);
  assert.equal(await running, false);
  const next = new AbortController();
  const retry = runAction(window, 'noSubmit', [], next.signal);
  doc.dispatchEvent(new CustomEvent(reply, { detail: 'invalid' }));
  assert.equal(await retry, false);
  assert.equal(getEventListeners(doc, reply).length, 0);
});
