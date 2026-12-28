import { abortable, UserError } from '../core/async.ts';
import {
  configStorageKeys,
  saveSettings,
  type Settings,
  type StorageAdapter,
} from '../core/config.ts';
import type { Request, HttpResponse } from '../core/gm.ts';
import type { Editor } from '../core/editor.ts';
import { callPage, runAction } from './channel.ts';

let cache: Record<string, unknown> | undefined;
export async function prepareStorage() {
  const current: Record<string, unknown> = {};
  let changed: typeof chrome.storage.local.onChanged | undefined;
  const update = (changes: Record<string, chrome.storage.StorageChange>) => {
    for (const [key, change] of Object.entries(changes)) {
      if (configStorageKeys.includes(key)) current[key] = change.newValue;
    }
  };
  try {
    changed = chrome.storage.local.onChanged;
    changed.addListener(update);
    const initial = await chrome.storage.local.get(configStorageKeys);
    // A change (including deletion) during the read supersedes the snapshot.
    for (const [key, value] of Object.entries(initial)) {
      if (!Object.hasOwn(current, key)) current[key] = value;
    }
    cache = current;
  } catch {
    // Let initialConfig show the storage warning and start paused.
    changed?.removeListener(update);
  }
}

// The font table can be several MiB. Only pages using it need this value.
export async function readCache(key: string) {
  return (await chrome.storage.local.get(key))[key];
}

export const storage: StorageAdapter = {
  get(key) {
    if (!cache) throw new UserError('无法读取扩展存储。');
    return cache[key];
  },
  async set(key, value) {
    await chrome.storage.local.set({ [key]: value });
    if (cache && configStorageKeys.includes(key)) cache[key] = value;
  },
};

export async function persist(draft: Settings) {
  const records: Record<string, unknown> = {};
  const next = saveSettings(
    {
      get: storage.get,
      set: (key, value) => {
        records[key] = value;
      },
    },
    draft,
  );
  await chrome.storage.local.set(records);
  Object.assign(cache!, records);
  return next;
}

// One port per request. Closing the tab or cancelling the task aborts the fetch.
export const request: Request = (options, signal) =>
  abortable<HttpResponse>(signal, (resolve, reject) => {
    const fail = () => reject(new UserError('请求失败，请检查网络和扩展网站访问权限。'));
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connect({ name: 'request' });
    } catch {
      return fail();
    }
    const disconnect = () => {
      void chrome.runtime.lastError;
      fail();
    };
    const receive = (response: HttpResponse | null) => (response ? resolve(response) : fail());
    const timeout = setTimeout(
      () => reject(new UserError('请求超时，请稍后重试。')),
      options.timeout,
    );
    // Send traffic only while waiting for a slow model, so the worker stays active.
    const heartbeat = setInterval(() => {
      try {
        port.postMessage(null);
      } catch {
        fail();
      }
    }, 20000);
    try {
      port.onDisconnect.addListener(disconnect);
      port.onMessage.addListener(receive);
      port.postMessage(options);
    } catch {
      fail();
    }
    return () => {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      try {
        port.onDisconnect.removeListener(disconnect);
        port.onMessage.removeListener(receive);
        port.disconnect();
      } catch {
        /* Extension reloaded. */
      }
    };
  });

export function pageMethod(page: Window, name: string, signal: AbortSignal) {
  if (!callPage(page, 'has', name)) return;
  if (name === 'getFrameAttr') return () => callPage(page, 'end');
  return (...args: unknown[]) => runAction(page, name, args, signal);
}

export function getEditor(page: Window, name: string): Editor | undefined {
  if (!callPage(page, 'editor', name)) return;
  return {
    getContentTxt: () => callPage(page, 'read', name) as string | undefined,
    setContent: (html) => {
      if (!callPage(page, 'write', name, html)) throw new UserError('编辑器写入失败。');
    },
  };
}
export const pageWindow = () => window;
