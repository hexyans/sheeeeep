import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, loadTheme } from '../src/core/config.ts';
import * as extension from '../src/extension/content.ts';

test('the panel can start paused when Chrome storage is unavailable', async () => {
  await extension.prepareStorage();
  assert.throws(() => loadConfig(extension.storage), /无法读取扩展存储/);
});

test('Chrome preloads settings, not font data, and keeps changes arriving during startup', async (t) => {
  const records: Record<string, unknown> = {
    'sheeeeep:enabled': true,
    'sheeeeep:theme': 'dark',
    'hexcourse:settings:v1': { endpoint: 'https://model.example', rate: 2.5 },
    'hexcourse:credential:v1': { endpoint: 'https://model.example', apiKey: 'test-key' },
    fontTable: '{"12345678":20000}',
  };
  const reads: (string[] | string | null)[] = [];
  let changed: (changes: Record<string, chrome.storage.StorageChange>) => void;
  const local = {
    onChanged: {
      addListener(callback: typeof changed) {
        changed = callback;
      },
    },
    async get(keys: string[] | string | null) {
      reads.push(keys);
      const selected = keys === null ? Object.keys(records) : [keys].flat();
      const snapshot = Object.fromEntries(selected.map((key) => [key, records[key]]));
      if (reads.length === 1) changed?.({ 'sheeeeep:enabled': { newValue: false } });
      return snapshot;
    },
    async set(values: Record<string, unknown>) {
      Object.assign(records, values);
    },
  };
  Reflect.set(globalThis, 'chrome', { storage: { local } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome');
  });

  await extension.prepareStorage();
  assert.equal(reads.length, 1);
  assert.ok(Array.isArray(reads[0]) && !reads[0].includes('fontTable'));
  const { settings, enabled } = loadConfig(extension.storage);
  assert.equal(enabled, false);
  assert.equal(settings.rate, 2.5);
  assert.equal(settings.apiKey, 'test-key');
  assert.equal(loadTheme(extension.storage), 'dark');
  changed!({ fontTable: { newValue: 'external' }, 'sheeeeep:theme': { newValue: 'light' } });
  assert.equal(loadTheme(extension.storage), 'light');
  assert.equal(extension.storage.get('fontTable'), undefined);
  await extension.storage.set('fontTable', 'local');
  assert.equal(extension.storage.get('fontTable'), undefined);
  assert.equal(await extension.readCache('fontTable'), 'local');
  assert.deepEqual(reads.slice(1), ['fontTable']);
});
