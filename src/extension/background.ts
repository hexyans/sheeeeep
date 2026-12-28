import { completionsUrl } from '../core/config.ts';
import type { RequestOptions, HttpResponse } from '../core/gm.ts';
import { identifyPage, isCourseImage, tableUrl } from '../core/routes.ts';
import { imageDataUrl, readImageBlob } from '../models/images.ts';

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
  if (!res.ok) {
    await res.body?.cancel();
    return { status: res.status };
  }
  if (!image) return { status: res.status, responseText: await res.text() };
  const blob = await readImageBlob(res);
  if (!blob) return { status: 413 };
  // Chrome ports use JSON. Keep the base64 payload encoded all the way to the model.
  const imageBase64 = (await imageDataUrl(blob, signal)).split(',')[1]!;
  return { status: res.status, imageBase64 };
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
  port.onMessage.addListener(async function start(options: RequestOptions) {
    port.onMessage.removeListener(start);
    const result = await send(options, origin, controller.signal).catch(() => null);
    if (controller.signal.aborted) return;
    try {
      port.postMessage(result);
    } catch {
      // The tab can close before the disconnect event reaches the worker.
      controller.abort();
    }
  });
});
