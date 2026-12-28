import { createServer } from 'node:http';
import { chromium, expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { urls, chapter, choice } from './fixture.ts';

test('unpacked Chrome extension persists settings, calls a model and accesses page editors and nested frames', async ({
  browserName,
}) => {
  test.skip(browserName !== 'chromium');
  test.setTimeout(65000);
  const path = resolve('dist/chrome');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + path, '--load-extension=' + path],
  });
  let calls = 0;
  let cancelled = 0;
  const credentials: string[] = [];
  let firstBody = '';
  const image =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const server = createServer(async (req, res) => {
    calls++;
    credentials.push(req.headers.authorization ?? '');
    if (calls === 1) {
      for await (const part of req.setEncoding('utf8')) firstBody += part;
    } else req.resume();
    // Hold later responses until the content script closes its worker port.
    if (calls > 2) {
      res.once('close', () => {
        if (!res.writableEnded) cancelled++;
      });
      return;
    }
    if (process.env.TEST_SLOW_MODEL && calls === 1)
      await new Promise((resolve) => setTimeout(resolve, 32000));
    res.end(
      JSON.stringify({
        choices: [
          { message: { content: JSON.stringify({ answers: [calls === 1 ? '示例' : 'A'] }) } },
        ],
      }),
    );
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const endpoint = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  try {
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker', { timeout: 6000 }));
    const page = await context.newPage();
    const nested = chapter(choice('【单选题】示例', 'chapter'));

    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const html =
        url.href === urls.course
          ? '课程'
          : url.href === urls.exam
            ? `
      <div class="questionLi"><h3>【简答题】问题<img data-src="/question.png"></h3><textarea name="edit"></textarea></div>
      <script>
      window.UE={getEditor:()=>({setContent:s=>document.body.dataset.answer=s,getContentTxt:()=>document.body.dataset.answer||''})};
      window.getTheNextQuestion=async n=>{document.body.dataset.next=n};
      </script>`
            : url.href === urls.work
              ? '<div class="questionLi"><h3>【简答题】暂停测试</h3><textarea tabindex="-1"></textarea></div>'
              : url.href === urls.chapter
                ? '<script>window.harness={events:[]}</script>' + nested.html
                : nested.routes[url.pathname as keyof typeof nested.routes];
      if (!html) return route.abort();
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><body>' + html + '</body>',
      });
    });
    await worker.evaluate(() =>
      chrome.storage.local.set({
        'sheeeeep:settings:v1': JSON.stringify({ autoSubmit: false }),
      }),
    );
    await page.goto(urls.course);
    await expect(page.locator('#sheeeeep-root')).toHaveCount(1);
    // Navigate the production closed shadow root using the keyboard.
    async function tab(count: number) {
      for (let i = 0; i < count; i++) await page.keyboard.press('Tab');
    }
    await tab(5);
    await page.keyboard.press('End');
    await tab(6);
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.keyboard.insertText(endpoint);
    await tab(2);
    await page.keyboard.insertText('test-only');
    await page.keyboard.press('Enter');
    await expect
      .poll(() =>
        worker.evaluate(
          async () =>
            (await chrome.storage.local.get('sheeeeep:credential:v1'))['sheeeeep:credential:v1'],
        ),
      )
      .toEqual(JSON.stringify({ endpoint, apiKey: 'test-only' }));
    // Keep image traffic local while exercising the worker and the real JSON port.
    await worker.evaluate(
      ({ image, endpoint }) => {
        const original = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const url = String(input);
          if (url === 'https://exam.chaoxing.com/question.png')
            return new Response(Uint8Array.from(atob(image), (c) => c.charCodeAt(0)));
          if (url === endpoint + '/chat/completions') return original(input, init);
          throw new Error('Unexpected request');
        };
      },
      { image, endpoint },
    );
    await page.goto(urls.exam);
    await expect(page.locator('body')).toHaveAttribute('data-answer', '示例', {
      timeout: process.env.TEST_SLOW_MODEL ? 40000 : 4500,
    });
    await expect(page.locator('body')).toHaveAttribute('data-next', '1');
    expect(JSON.parse(firstBody).messages[1].content[1].image_url.url).toBe(
      'data:image/png;base64,' + image,
    );
    await page.goto(urls.chapter);
    await expect.poll(() => page.evaluate(() => window.harness.events)).toContain('draft');
    expect(credentials).toEqual(['Bearer test-only', 'Bearer test-only']);
    await page.goto(urls.work);
    await expect.poll(() => calls).toBe(3);
    await tab(3);
    await page.keyboard.press('Enter');
    await expect.poll(() => cancelled).toBe(1);
    await page.keyboard.press('Enter');
    await expect.poll(() => calls).toBe(4);
    await page.goto(urls.course);
    await expect.poll(() => cancelled).toBe(2);
  } finally {
    server.close();
    await context.close();
  }
});
