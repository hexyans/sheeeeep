import { test } from 'node:test';
import { getEventListeners } from 'node:events';
import assert from 'node:assert/strict';
import { prepareImages, readImageBlob } from '../src/models/images.ts';
import type { Problem } from '../src/questions/answers.ts';

const problem: Problem = {
  kind: 'text',
  stem: '图示',
  options: [],
  images: ['https://pic.chaoxing.com/question.png'],
  origin: 'https://test.edu.cn',
  blanks: 1,
};
const signal = new AbortController().signal;
const png = 'iVBORw0KGgoAAAANSUhEUg==';

test('a chunked response stops downloading as soon as it exceeds 10 MiB', async () => {
  const chunk = new Uint8Array(1024 * 1024);
  let cancelled = false;
  let sent = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (++sent > 20) return controller.close();
      controller.enqueue(chunk);
    },
    cancel() {
      cancelled = true;
    },
  });
  assert.equal(await readImageBlob(new Response(stream)), null);
  assert.equal(stream.locked, false);
  assert.ok(cancelled);
  assert.ok(sent < 20);
  const exact = await readImageBlob(new Response(new Blob(Array(10).fill(chunk))));
  assert.equal(exact?.size, 10 * 1024 * 1024);
});

test('pausing during image encoding stops the reader and discards a late result', async (t) => {
  const controller = new AbortController();
  let aborted = 0;
  let reader: FileReader | undefined;
  const original = globalThis.FileReader;
  t.after(() => {
    if (original) globalThis.FileReader = original;
    else Reflect.deleteProperty(globalThis, 'FileReader');
  });
  Reflect.set(
    globalThis,
    'FileReader',
    class {
      result = 'data:image/png;base64,' + png;
      readAsDataURL() {
        reader = this as unknown as FileReader;
        controller.abort();
        reader.onload?.call(reader, new Event('load') as ProgressEvent<FileReader>);
      }
      abort() {
        aborted++;
      }
    },
  );
  const response = new Blob([Buffer.from(png, 'base64')]);
  await assert.rejects(
    prepareImages(problem, async () => ({ status: 200, response }), controller.signal),
    { name: 'AbortError' },
  );
  assert.equal(aborted, 1);
  assert.equal(reader?.onload, null);
  assert.equal(reader?.onerror, null);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

test('Chrome image responses keep their original bytes and use the detected image type', async () => {
  const images = await prepareImages(
    problem,
    async () => ({ status: 200, imageBase64: png }),
    signal,
  );
  assert.equal(images[0]?.image_url.url, 'data:image/png;base64,' + png);
  await assert.rejects(
    prepareImages(problem, async () => ({ status: 200, imageBase64: 'aGVsbG8=' }), signal),
    /仅支持/,
  );
  await assert.rejects(
    prepareImages(problem, async () => ({ status: 404, imageBase64: png }), signal),
    /404/,
  );
});

test('an intact image header does not excuse invalid base64 padding or a truncated tail', async () => {
  for (const data of [png + '=', png.slice(0, -1), png.slice(0, -3)]) {
    await assert.rejects(
      prepareImages(
        { ...problem, images: ['data:image/png;base64,' + data] },
        async () => assert.fail('inline images do not require a request'),
        signal,
      ),
      /图片/,
    );
  }
});
