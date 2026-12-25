import { completionsUrl } from '../core/config.ts';
import type { RequestOptions, HttpResponse } from '../core/gm.ts';
import { identifyPage, isCourseImage, tableUrl } from '../core/routes.ts';

async function send(
  options: RequestOptions,
  origin: string,
  signal: AbortSignal,
): Promise<HttpResponse> {
  const { url, method, data, headers } = options;
  const image = options.responseType === 'blob';
  if (method === 'POST') {
    if (image || completionsUrl(url) !== url) throw new Error();
  } else if (
    method !== 'GET' ||
    (image ? !isCourseImage(new URL(url), origin) : url !== tableUrl)
  ) {
    throw new Error();
  }
  const res = await fetch(url, {
    method,
    signal,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    ...(method === 'POST' && {
      headers: { 'Content-Type': 'application/json', Authorization: headers?.Authorization ?? '' },
      body: data,
    }),
  });
  if (!image) return { status: res.status, responseText: await res.text() };
  const blob = await res.blob();
  if (blob.size > 10 * 1024 * 1024) return { status: 413 };
  // Chrome ports serialize messages as JSON.
  const reader = new FileReader();
  const response = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result).split(',')[1]!);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
  return { status: res.status, response };
}

chrome.runtime.onConnect.addListener((port) => {
  const sender = port.sender;
  if (
    port.name !== 'request' ||
    sender?.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    !sender.url ||
    !identifyPage(new URL(sender.url))
  ) {
    port.disconnect();
    return;
  }
  const origin = new URL(sender.url).origin;
  const controller = new AbortController();
  port.onDisconnect.addListener(() => controller.abort());
  port.onMessage.addListener(function start(options: RequestOptions) {
    port.onMessage.removeListener(start);
    send(options, origin, controller.signal)
      .catch(() => null)
      .then((result) => {
        if (!controller.signal.aborted) port.postMessage(result);
      });
  });
});
