import { abortable, UserError } from './async.ts';
import type { StorageAdapter } from './config.ts';

export interface HttpResponse {
  status: number;
  responseText?: string;
  response?: unknown;
  imageBase64?: string;
  finalUrl?: string;
}

export interface RequestOptions {
  url: string;
  method: 'GET' | 'POST';
  timeout: number;
  headers?: Record<string, string>;
  data?: string;
  responseType?: 'blob';
  anonymous?: boolean;
}

interface GmOptions extends RequestOptions {
  redirect: 'error';
  onload(response: HttpResponse): void;
  onerror(): void;
  ontimeout(): void;
  onabort(): void;
}
export type Transport = (options: GmOptions) => { abort?(): void } | void;
export type Request = (options: RequestOptions, signal: AbortSignal) => Promise<HttpResponse>;

declare const GM_getValue: (key: string) => unknown;
declare const GM_setValue: StorageAdapter['set'];
declare const GM_xmlhttpRequest: Transport;
declare const unsafeWindow: Window;

export const storage: StorageAdapter = {
  get: (key) => GM_getValue(key),
  set: (key, value) => GM_setValue(key, value),
};

export function pageWindow() {
  return typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
}

export function createRequest(transport: Transport): Request {
  return (options, signal) =>
    abortable<HttpResponse>(signal, (resolve, reject, cancel) => {
      let handle: ReturnType<Transport>;
      const timeout = () => cancel(new UserError('请求超时，请稍后重试。'));
      const fail = () => reject(new UserError('请求失败，请检查网络和脚本跨域授权。'));
      const watchdog = setTimeout(timeout, options.timeout + 1000);
      try {
        handle = transport({
          anonymous: true,
          ...options,
          redirect: 'error',
          onload: (result) => {
            if (result.finalUrl && options.method === 'POST' && result.finalUrl !== options.url)
              reject(new UserError('模型端点发生重定向，请填写最终地址。'));
            else resolve(result);
          },
          onerror: fail,
          ontimeout: timeout,
          onabort: () => reject(new UserError('请求已取消。')),
        });
      } catch {
        fail();
      }
      return (cancelled) => {
        clearTimeout(watchdog);
        if (!cancelled) return;
        try {
          handle?.abort?.();
        } catch {
          // The manager may already have disposed of the request.
        }
      };
    });
}

export const request = createRequest((options) => GM_xmlhttpRequest(options));
