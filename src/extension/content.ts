import { UserError } from '../core/async.ts';
import { saveSettings, type Settings, type StorageAdapter } from '../core/config.ts';
import type { Request, HttpResponse } from '../core/gm.ts';
import type { Editor } from '../core/runtime.ts';
import { callPage, runAction } from './channel.ts';

let cache: Record<string, unknown> | undefined;
export async function prepareStorage() {
  try {
    cache = await chrome.storage.local.get(null);
    chrome.storage.local.onChanged.addListener((changes) => {
      for (const [key, change] of Object.entries(changes)) cache![key] = change.newValue;
    });
  } catch {
    // Let initialConfig show the storage warning and start paused.
  }
}

export const storage: StorageAdapter = {
  get(key) {
    if (!cache) throw new UserError('无法读取扩展存储。');
    return cache[key];
  },
  async set(key, value) {
    await chrome.storage.local.set({ [key]: value });
    if (cache) cache[key] = value;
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
  new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const port = chrome.runtime.connect({ name: 'request' });
    const cancel = () => finish(signal.reason);
    const timeout = setTimeout(
      () => finish(new UserError('请求超时，请稍后重试。')),
      options.timeout,
    );
    // Send traffic only while waiting for a slow model, so the worker stays active.
    const heartbeat = setInterval(() => {
      try {
        port.postMessage(null);
      } catch {
        finish();
      }
    }, 20000);
    function finish(error?: unknown, response?: HttpResponse) {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      signal.removeEventListener('abort', cancel);
      try {
        port.disconnect();
      } catch {
        /* Extension reloaded. */
      }
      if (response) resolve(response);
      else reject(error ?? new UserError('请求失败，请检查网络和扩展网站访问权限。'));
    }
    signal.addEventListener('abort', cancel, { once: true });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      finish();
    });
    port.onMessage.addListener((response: HttpResponse | null) => {
      if (!response) return finish();
      if (typeof response.response === 'string') {
        response.response = new Blob([
          Uint8Array.from(atob(response.response), (c) => c.charCodeAt(0)),
        ]);
      }
      finish(undefined, response);
    });
    try {
      port.postMessage(options);
    } catch {
      finish();
    }
  });

export function pageMethod(page: Window, name: string) {
  if (!callPage(page, 'has', name)) return;
  if (name === 'getFrameAttr') return () => callPage(page, 'end');
  return (...args: unknown[]) => runAction(page, name, args);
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
