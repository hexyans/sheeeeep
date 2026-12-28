import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from '../src/core/config.ts';
import { parseAnswer, similarity, type Problem } from '../src/questions/answers.ts';
import { createModel } from '../src/models/client.ts';
import { prepareImages } from '../src/models/images.ts';
import type { RequestOptions } from '../src/core/gm.ts';

const problem: Problem = {
  kind: 'single',
  stem: '颜色',
  options: ['Red', 'Blue', 'Green'],
  images: [],
  origin: 'https://test.edu.cn',
  blanks: 0,
};
const settings = { ...defaults, apiKey: 'demo-key' };
const signal = new AbortController().signal;
const reply = (content: unknown) => ({
  status: 200,
  responseText: JSON.stringify({ choices: [{ message: { content } }] }),
});

test('parses JSON, fenced and segmented text with exact English option matching', () => {
  for (const raw of [
    '["Blue"]',
    '```json\n{"answers":["B"]}\n```',
    '```json\u00a0[' + ' '.repeat(20_000) + '"B"]\u00a0```',
    [
      { type: 'text', text: '["答' },
      { type: 'text', text: '案：Ｂ"]' },
    ],
  ]) {
    assert.deepEqual(parseAnswer(raw, problem, 100), { values: ['B. Blue'], indices: [1] });
  }
  assert.deepEqual(
    parseAnswer('["AC","C"]', { ...problem, kind: 'multiple' }, 100).indices,
    [0, 2],
  );
  assert.deepEqual(parseAnswer('["C、A"]', { ...problem, kind: 'multiple' }, 100).indices, [0, 2]);
  assert.deepEqual(
    parseAnswer('["DNA"]', { ...problem, options: ['RNA', 'DNA'] }, 100).indices,
    [1],
  );
  assert.deepEqual(
    parseAnswer('["B"]', { ...problem, options: ['同文', '同文'] }, 100).indices,
    [1],
  );
});

test('rejects incomplete and ambiguous answers, including partial multi-select matches', () => {
  for (const value of [
    'null',
    '{"answers":[]}',
    '["A","B"]',
    '["Z"]',
    'A',
    '[null]',
    '[""]',
    '["蓝色"]',
  ]) {
    assert.throws(() => parseAnswer(value, problem, 100));
  }
  assert.throws(() => parseAnswer('["A","Z"]', { ...problem, kind: 'multiple' }, 100));
  assert.throws(() => parseAnswer('["同文"]', { ...problem, options: ['同文', '同文'] }, 100));
  assert.throws(() => parseAnswer('["1"]', { ...problem, kind: 'blank', blanks: 2 }, 100));
  assert.throws(() =>
    parseAnswer('["无法判断"]', { ...problem, kind: 'judge', options: ['对', '错'] }, 100),
  );
  assert.deepEqual(
    parseAnswer('["不正确"]', { ...problem, kind: 'judge', options: ['×', '√'] }, 100).indices,
    [0],
  );
  assert.deepEqual(
    parseAnswer('["一"," 二 "]', { ...problem, kind: 'blank', blanks: 2 }, 100).values,
    ['一', '二'],
  );
});

test('exact matching preserves punctuation and approximate matching rejects ties', () => {
  assert.equal(similarity('测验甲', '测验甲'), 100);
  assert.equal(similarity('', 'abc'), 0);
  assert.equal(similarity('🍋A', '🍋B'), 50);
  assert.equal(similarity('x'.repeat(2000), 'x'), 0);
  assert.deepEqual(
    parseAnswer('["314"]', { ...problem, options: ['3.14', '314'] }, 100).indices,
    [1],
  );
  assert.throws(() => parseAnswer('["测验丙"]', { ...problem, options: ['测验甲', '测验乙'] }, 50));
  assert.deepEqual(
    parseAnswer('["测验丙"]', { ...problem, options: ['测验甲', '作业乙'] }, 60).indices,
    [0],
  );
  assert.throws(() =>
    parseAnswer('["测验丙"]', { ...problem, options: ['测验甲', '作业乙'] }, 100),
  );
});

test('model requests use the configured endpoint, key and reasoning mode', async () => {
  const requests: RequestOptions[] = [];
  const client = createModel(async (opts) => {
    requests.push(opts);
    return reply('{"answers":["C"]}');
  });
  const answer = await client.answer(problem, { ...settings, reasoningEffort: 'none' }, signal);
  assert.equal(answer.indices[0], 2);
  const first = requests[0]!;
  assert.equal(first.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(first.headers?.Authorization, 'Bearer demo-key');
  assert.deepEqual(JSON.parse(first.data!).thinking, { type: 'disabled' });
  assert.ok(!first.data!.includes(settings.apiKey));
  assert.ok(!first.data!.includes(problem.origin));
  await client.test(
    {
      ...settings,
      endpoint: 'https://example.test/v1/',
      reasoningEffort: 'custom',
      reasoningEffortCustom: 'xhigh',
    },
    signal,
  );
  const check = JSON.parse(requests[1]!.data!);
  assert.equal(check.reasoning_effort, 'xhigh');
  assert.equal(check.messages.length, 1);
  assert.equal(check.messages[0].content, '请只回复 OK。');
  await assert.rejects(client.test(defaults, signal), /API Key/);
  assert.equal(requests.length, 2);
});

test('error messages never echo credentials or raw server output', async () => {
  for (const status of [401, 403, 429, 500]) {
    const client = createModel(async () => ({ status, responseText: '<html>secret</html>' }));
    await assert.rejects(
      client.test(settings, signal),
      (err) =>
        err instanceof Error &&
        err.message.includes(String(status)) &&
        !err.message.includes('secret'),
    );
  }
  await assert.rejects(
    createModel(async () => ({ status: 200, responseText: 'secret' })).test(settings, signal),
    /有效的 JSON/,
  );
  await assert.rejects(
    createModel(async () => reply(undefined)).test(settings, signal),
    /未返回消息/,
  );
});

test('validates image signatures and permission before making requests', async () => {
  const image =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const photo = { ...problem, images: [image] };
  let count = 0;
  const client = createModel(async (opts) => {
    count++;
    const content = JSON.parse(opts.data!).messages[1].content;
    assert.equal(content[1].image_url.url, image);
    return reply('["A"]');
  });
  await assert.rejects(client.answer(photo, { ...settings, sendImages: false }, signal), /已关闭/);
  await assert.rejects(
    client.answer({ ...problem, images: [...Array(13)].fill(image) }, settings, signal),
    /12 张/,
  );
  await assert.rejects(
    client.answer({ ...problem, images: ['data:image/png;base64,aGVsbG8='] }, settings, signal),
    /支持/,
  );
  await assert.rejects(
    client.answer({ ...problem, images: ['http://localhost:3000/private'] }, settings, signal),
    /来源/,
  );
  assert.equal(count, 0);
  await client.answer(photo, settings, signal);
  assert.equal(count, 1);
  await assert.rejects(
    prepareImages(
      { ...problem, images: ['https://test.edu.cn/img'] },
      async () => ({ status: 404 }),
      signal,
    ),
    /404/,
  );
});

test('connection test requires a message containing visible text', async () => {
  for (const empty of ['', '   ', [], [{ type: 'text', text: '  ' }], [null]]) {
    await assert.rejects(
      createModel(async () => reply(empty)).test(settings, signal),
      /未返回消息/,
    );
  }
  await createModel(async () => reply([{ type: 'text', text: 'OK' }])).test(settings, signal);
});

test('multiselect does not turn ordinary words or invalid letter groups into selections', () => {
  const multi: Problem = { ...problem, kind: 'multiple', options: ['One', 'Two', 'Three', 'Four'] };
  assert.throws(() => parseAnswer('["bad"]', multi, 100));
  assert.throws(() => parseAnswer('["add"]', multi, 100));
  assert.throws(() => parseAnswer('["A、Z"]', { ...multi, options: ['A、C', 'X', 'Y'] }, 40));
  assert.deepEqual(parseAnswer('["b、a"]', multi, 100).indices, [0, 1]);
  assert.deepEqual(
    parseAnswer('["bad"]', { ...multi, options: ['bad', 'good'] }, 100).indices,
    [0],
  );
});
