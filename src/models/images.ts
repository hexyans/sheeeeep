import { UserError } from '../core/async.ts';
import type { Request } from '../core/gm.ts';
import { isCourseImage } from '../core/routes.ts';
import type { Problem } from '../questions/answers.ts';

const limit = 10 * 1024 * 1024;

function imageType(header: Uint8Array) {
  const bytes = String.fromCharCode(...header);
  if (bytes.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (bytes.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(bytes)) return 'image/gif';
  if (bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP') return 'image/webp';
  throw new UserError('仅支持 PNG、JPEG、GIF 或 WebP 图片。');
}

function inlineImage(source: string) {
  if (source.length > Math.ceil(limit / 3) * 4 + 32) throw new UserError('单张图片超过 10 MiB。');
  const match = /^data:image\/(?:png|jpeg|gif|webp);base64,([a-z0-9+/]+=*)$/i.exec(source);
  if (!match) throw new UserError('图片格式无效。');
  const data = match[1]!;
  const size =
    Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
  if (size > limit) throw new UserError('单张图片超过 10 MiB。');
  let header;
  try {
    header = Uint8Array.from(atob(data.slice(0, 16)), (char) => char.charCodeAt(0));
  } catch {
    throw new UserError('图片数据不完整。');
  }
  return { size, url: `data:${imageType(header)};base64,${data}` };
}

async function download(url: URL, request: Request, signal: AbortSignal) {
  if (url.protocol === 'blob:') {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new UserError('无法读取题目图片。');
    return res.blob();
  }
  const res = await request(
    { method: 'GET', url: url.href, timeout: 20000, responseType: 'blob' },
    signal,
  );
  const blob = res.response as Blob | undefined;
  if (res.status < 200 || res.status >= 300 || !blob || typeof blob.slice !== 'function') {
    throw new UserError(`图片下载失败（HTTP ${res.status}）。`);
  }
  return blob;
}

async function convertImage(source: string, origin: string, request: Request, signal: AbortSignal) {
  if (source.startsWith('data:')) return inlineImage(source);
  const url = new URL(source);
  if (!isCourseImage(url, origin)) throw new UserError('图片来源不受支持，请手动处理。');
  const blob = await download(url, request, signal);
  if (blob.size > limit) throw new UserError('单张图片超过 10 MiB。');
  const type = imageType(new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
  signal.throwIfAborted();
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new UserError('图片读取失败。'));
    reader.readAsDataURL(new Blob([blob], { type }));
  });
  return { url: data, size: blob.size };
}

export async function prepareImages(problem: Problem, request: Request, signal: AbortSignal) {
  if (problem.images.length > 12) throw new UserError('单题图片超过 12 张，请手动处理。');
  let total = 0;
  const parts = [];
  for (const source of problem.images) {
    signal.throwIfAborted();
    const { url, size } = await convertImage(source, problem.origin, request, signal);
    total += size;
    if (total > 2 * limit) throw new UserError('单题图片总量超过 20 MiB。');
    parts.push({ type: 'image_url', image_url: { url } });
  }
  return parts;
}
