import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  completionsUrl,
  defaults,
  loadConfig,
  saveEnabled,
  savePanel,
  saveSettings,
  loadTheme,
  saveTheme,
  validateSettings,
} from '../src/core/config.ts';
import { identifyPage, isCourseImage, matches } from '../src/core/routes.ts';

function memory() {
  const data = new Map<string, unknown>();
  return {
    data,
    get: (key: string) => data.get(key),
    set: (key: string, value: unknown) => data.set(key, value),
  };
}

test('new installs keep auto-submit at full coverage and do not write until edited', () => {
  const storage = memory();
  assert.deepEqual(loadConfig(storage), {
    enabled: true,
    settings: defaults,
    panel: { x: null, y: null, minimized: false },
  });
  assert.ok(defaults.autoSubmit);
  assert.ok(defaults.autoSubmitWork);
  assert.equal(defaults.submitThreshold, 100);
  assert.equal(storage.data.size, 0);
  saveSettings(storage, { ...defaults, autoSubmitWork: false });
  assert.equal(loadConfig(storage).settings.autoSubmitWork, false);
});

test('keeps local preview preferences without restoring a cleared API key', () => {
  const storage = memory();
  storage.set('hexcourse:settings:v1', { ...defaults, rate: 2.5, autoSubmit: false });
  storage.set('hexcourse:credential:v1', { endpoint: defaults.endpoint, apiKey: 'preview-key' });
  storage.set('hexcourse:enabled', false);
  storage.set('hexcourse:panel', { x: 33, y: 48, minimized: true });
  const state = loadConfig(storage);
  assert.equal(state.enabled, false);
  assert.equal(state.settings.autoSubmit, false);
  assert.equal(state.settings.apiKey, 'preview-key');
  assert.equal(state.settings.rate, 2.5);
  assert.deepEqual(state.panel, { x: 33, y: 48, minimized: true });
  assert.equal(storage.data.size, 4);
  saveSettings(storage, defaults);
  storage.data.delete('sheeeeep:credential:v1');
  saveEnabled(storage, true);
  assert.deepEqual(loadConfig(storage).settings, defaults);
  assert.equal(loadConfig(storage).enabled, true);
});

test('migrates both platforms by label, preserving prior values including 3s and 85%', () => {
  const storage = memory();
  storage.set('config', 'bad JSON');
  storage.set(
    'globalConfig',
    JSON.stringify({
      enabled: false,
      isMinus: true,
      position: { x: '-22px', y: '50px' },
      llm: { endpoint: 'https://model.example/v1', model: 'demo', apiKey: 'discard' },
      platformParams: {
        cx: {
          parts: [
            { params: [{ name: '是否自动切换', value: false }] },
            {
              params: [
                { name: '章节作业自动提交', value: false },
                { name: '视频速率', value: 2.5 },
              ],
            },
          ],
        },
        zhs: { parts: [{ params: [{ name: '是否自动切换', value: true }] }] },
      },
      otherParams: {
        params: [
          { name: '答案相似度超过多少选择', value: 85 },
          { name: '切换、答题间隔，单位秒', value: 3 },
        ],
      },
    }),
  );
  storage.set('llmApiKey', 'trusted');
  const { enabled, panel, settings } = loadConfig(storage);
  assert.equal(enabled, false);
  assert.deepEqual(panel, { x: 0, y: 50, minimized: true });
  assert.deepEqual(settings, {
    ...defaults,
    endpoint: 'https://model.example/v1',
    model: 'demo',
    apiKey: 'trusted',
    nextExam: false,
    autoSubmit: false,
    rate: 2.5,
    similarity: 85,
    interval: 3,
  });
  saveSettings(storage, settings);
  saveEnabled(storage, true);
  savePanel(storage, { x: 23, y: 50, minimized: false });
  assert.deepEqual(loadConfig(storage), {
    enabled: true,
    panel: { x: 23, y: 50, minimized: false },
    settings,
  });
});

test('isolates credentials and never reattaches a key to a changed endpoint', () => {
  const storage = memory();
  saveSettings(storage, { ...defaults, apiKey: 'test-secret' });
  const fields = [...storage.data.entries()].filter(([, value]) =>
    String(value).includes('test-secret'),
  );
  assert.equal(fields.length, 1);
  const key = [...storage.data.keys()].find((key) => key.includes('settings'))!;
  storage.set(key, { ...defaults, apiKey: 'other', endpoint: 'https://private.example' });
  assert.equal(loadConfig(storage).settings.apiKey, '');
  saveSettings(storage, defaults);
  assert.equal(loadConfig(storage).settings.apiKey, '');
});

test('missing or corrupt endpoint records cannot restore a key for the default provider', () => {
  const storage = memory();
  storage.set('config', { enabled: true });
  storage.set('llmApiKey', 'legacy-key');
  assert.equal(loadConfig(storage).settings.apiKey, '');
  for (const prefix of ['hexcourse', 'sheeeeep']) {
    storage.set(prefix + ':credential:v1', { endpoint: defaults.endpoint, apiKey: 'old-key' });
    for (const broken of ['{', {}, { endpoint: 42 }]) {
      storage.set(prefix + ':settings:v1', broken);
      assert.equal(loadConfig(storage).settings.apiKey, '');
    }
  }
});

test('recovers malformed or out-of-range settings without importing embedded credentials', () => {
  const storage = memory();
  storage.set('config', {
    llm: { model: 3, apiKey: 'ignored', reasoningEffort: '__proto__' },
    enabled: 'false',
    platformParams: { cx: { parts: [null] } },
  });
  assert.deepEqual(loadConfig(storage).settings, defaults);
  assert.deepEqual(
    validateSettings({
      ...defaults,
      rate: 15,
      interval: -5,
      similarity: 240,
      submitThreshold: NaN,
    }),
    defaults,
  );
  assert.throws(() => validateSettings({ ...defaults, model: ' ' }), /模型名称/);
  assert.throws(() => validateSettings({ ...defaults, apiKey: 'a\nb' }), /Key/);
  assert.throws(() => validateSettings({ ...defaults, reasoningEffort: 'custom' }), /强度/);
});

test('normalizes OpenAI-compatible endpoints without doubling paths', () => {
  for (const host of [
    'https://api.example',
    'http://localhost:8080',
    'http://127.0.0.1',
    'http://[::1]',
  ]) {
    for (const path of ['/v1', '/v1///', '/v1/chat/completions/']) {
      assert.equal(completionsUrl(host + path), host + '/v1/chat/completions');
    }
  }
  for (const invalid of [
    'foo',
    'file:///path',
    'http://example.com',
    'http://localhost.example',
    'https://usr:pw@example.com',
    'https://api.example?key=test',
    'https://api.example/#fragment',
  ]) {
    assert.throws(() => completionsUrl(invalid));
  }
});

test('matches only supported hosts and routes, including school prefixes', () => {
  const page = (text: string) => identifyPage(new URL('https://' + text));
  assert.equal(page('mooc.chaoxing.com/mycourse/studentstudy?courseid=1'), 'chapter');
  assert.equal(page('campus.edu.cn/prefix/mooc2/work/dowork'), 'work');
  assert.equal(page('example.hnsyu.net/exam-ans/exam/test'), 'exam');
  assert.equal(page('zhihuishu.com/stuExamWeb.html#/test'), 'zhs');
  assert.equal(page('learn.gdhkmooc.com/mycourse/stu?other=x&courseid=12'), 'course');
  assert.equal(page('notchaoxing.com/mooc2/work/dowork'), null);
  assert.equal(page('university.edu.cn/?return=/mycourse/studentstudy'), null);
  assert.equal(page('university.edu.cn/news'), null);
  assert.ok(matches.every((pattern) => !pattern.endsWith('/*')));
  assert.equal(isCourseImage(new URL('https://pic.chaoxing.com/img'), 'https://host.edu.cn'), true);
  for (const source of [
    'http://localhost:8000/a',
    'https://bad.test/image',
    'https://a@pic.chaoxing.com/',
    'https://pic.chaoxing.com.untrusted.org/',
  ]) {
    assert.equal(isCourseImage(new URL(source), 'https://host.edu.cn'), false);
  }
});

test('the theme is independent of credentials, task settings, and invalid values', () => {
  const storage = memory();
  assert.equal(loadTheme(storage), 'auto');
  saveTheme(storage, 'dark');
  assert.equal(loadTheme(storage), 'dark');
  assert.deepEqual(loadConfig(storage).settings, defaults);
  assert.equal(storage.data.size, 1);
  storage.set('sheeeeep:theme', 'unsupported');
  assert.equal(loadTheme(storage), 'auto');
});

test('a storage error never pairs updated preferences with the previous credential', () => {
  for (const failure of ['settings', 'credential']) {
    const store = memory();
    const saved = saveSettings(store, { ...defaults, apiKey: 'first-key' });
    const broken = {
      get: store.get,
      set: (k: string, v: string | boolean) => {
        if (k.includes(failure)) throw new Error('storage full');
        store.set(k, v);
      },
    };
    assert.throws(
      () => saveSettings(broken, { ...saved, model: 'second', apiKey: 'second-key' }),
      /storage full/,
    );
    assert.deepEqual(loadConfig(store).settings, saved);
  }
});
