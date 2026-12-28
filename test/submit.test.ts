import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from '../src/core/config.ts';
import { createModel } from '../src/models/client.ts';
import type { Problem } from '../src/questions/answers.ts';
import { canSubmit } from '../src/questions/run.ts';

const settings = { ...defaults, apiKey: 'test-key' };
const problem: Problem = {
  kind: 'single',
  stem: '示例',
  options: ['甲', '乙'],
  blanks: 0,
  images: [],
  origin: 'https://course.invalid',
};
const signal = new AbortController().signal;

test('network, endpoint and envelope failures prevent submission for this run only', async () => {
  for (const response of [
    null,
    ...[400, 401, 402, 403, 404, 429, 503].map((status) => ({ status })),
    { status: 200, responseText: 'invalid' },
    { status: 200, responseText: '{}' },
  ]) {
    const model = createModel(async () => {
      if (!response) throw new Error('transport failed');
      return response;
    });
    await assert.rejects(model.answer(problem, settings, signal));
    assert.equal(model.hasRequestFailure(settings), true);
    assert.equal(model.hasRequestFailure({ ...settings }), false);
  }
  for (const blocker of ['request', 'review'] as const) {
    assert.equal(canSubmit({ total: 2, filled: 2, blocker }, 0), false);
  }
});

test('invalid answer structures block submission while uncertain or unmatched results do not', async () => {
  for (const [content, malformed] of [
    ['not JSON', true],
    ['null', true],
    ['{"answers":"A"}', true],
    ['{"answers":[null]}', true],
    ['[""]', true],
    ['[]', false],
    ['{"answers":[]}', false],
    ['{"answers":["Z"]}', false],
  ] as const) {
    const model = createModel(async () => ({
      status: 200,
      responseText: JSON.stringify({ choices: [{ message: { content } }] }),
    }));
    await assert.rejects(model.answer(problem, settings, signal));
    assert.equal(model.hasRequestFailure(settings), malformed, content);
  }
});

test('connection checks and cancelled calls do not leave a submission block', async () => {
  const controller = new AbortController();
  const model = createModel(async (_, active) => {
    if (active === controller.signal) controller.abort();
    return { status: 429 };
  });
  await assert.rejects(model.test(settings, signal), /429/);
  assert.equal(model.hasRequestFailure(settings), false);
  await assert.rejects(model.answer(problem, settings, controller.signal), { name: 'AbortError' });
  assert.equal(model.hasRequestFailure(settings), false);
});

test('a failed picture request blocks submission, while an intentional skip keeps the threshold', async () => {
  const picture = { ...problem, images: ['https://pic.chaoxing.com/item.png'] };
  for (const status of [0, 503]) {
    const model = createModel(async ({ method }) => {
      assert.equal(method, 'GET');
      if (!status) throw new Error('private transport detail');
      return { status };
    });
    await assert.rejects(model.answer(picture, settings, signal), /图片下载失败/);
    assert.equal(model.hasRequestFailure(settings), true);
    const skip = { ...settings, sendImages: false };
    await assert.rejects(model.answer(picture, skip, signal), /已关闭发送图片/);
    assert.equal(model.hasRequestFailure(skip), false);
  }
});
