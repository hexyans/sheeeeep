import { test, expect, calls, choice, events, urls } from './fixture.ts';

const pageOptions = { url: urls.zhs, settings: { nextZhs: false } };
const title = '.subject_describe div';

test('detects first and nested shadow attachment, then consumes edits between checkbox clicks', async ({
  page,
  visit,
}) => {
  await visit({
    ...pageOptions,
    html: choice('外层', 'zhs', true),
    answers: ['hold', 'hold', ['A', 'C'], ['A']],
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.locator(title).evaluate((host) => {
    host.attachShadow({ mode: 'open' }).innerHTML = '<span>第一层</span>';
    window.harness.release(['B']);
  });
  await expect.poll(() => calls(page)).toHaveLength(2);
  await page.locator(title).evaluate((host) => {
    const inner = host.shadowRoot!.querySelector('span')!.attachShadow({ mode: 'open' });
    inner.textContent = '第二层';
    document.querySelector('.label')!.addEventListener(
      'click',
      () => {
        inner.firstChild!.nodeValue = '点击后换题';
      },
      { once: true },
    );
    window.harness.release(['B']);
  });
  await expect.poll(() => calls(page)).toHaveLength(4);
  await expect(page.getByRole('log')).toContainText('自动切题已关闭');
  const prompts = (await calls(page)).map(
    (request) => JSON.parse(request.data!).messages[1].content,
  );
  for (const [i, value] of ['外层', '第一层', '第二层', '点击后换题'].entries()) {
    expect(prompts[i]).toContain(value);
  }
  expect(await events(page)).toEqual(['option-0']);
});

test('tracks Vue assignments and mutations to a detached Vue source without page mutations', async ({
  page,
  visit,
}) => {
  await visit({
    ...pageOptions,
    html: choice('初始', 'zhs'),
    answers: ['hold', 'hold', 'hold', ['C']],
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.locator(title).evaluate((host) => {
    Reflect.set(host, '__vue__', { _data: { shadowDom: '公式x<sup>2</sup>' } });
  });
  await expect.poll(() => calls(page)).toHaveLength(2);
  await page.locator(title).evaluate((host) => {
    // A same-origin renderer can hand Vue a node from its own window.
    const frame = document.body.appendChild(document.createElement('iframe'));
    const content = frame.contentDocument!.createElement('p');
    content.textContent = '独立节点';
    Reflect.get(host, '__vue__')._data.shadowDom = content;
  });
  await expect.poll(() => calls(page)).toHaveLength(3);
  await page.locator(title).evaluate((host) => {
    Reflect.get(host, '__vue__')._data.shadowDom.textContent = '更新内容';
    window.harness.release(['B']);
  });
  await expect.poll(() => events(page)).toEqual(['option-2']);
  const requests = await calls(page);
  expect(requests[1]?.data).toContain('公式x^(2)');
  expect(requests[2]?.data).toContain('独立节点');
  expect(requests[3]?.data).toContain('更新内容');
});

test('a changed document base invalidates relative picture URLs before a reply', async ({
  page,
  visit,
}) => {
  await visit({
    ...pageOptions,
    html:
      '<base href="/first/">' +
      choice('图示<img data-src="item.png">', 'zhs') +
      `<script>
        const post = window.GM_xmlhttpRequest;
        window.GM_xmlhttpRequest = options => {
          if (options.method !== 'GET') return post(options);
          harness.events.push(new URL(options.url).pathname);
          options.onload({status: 200, response: new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUg=='), c => c.charCodeAt(0))])});
        };
      </script>`,
    answers: ['hold', ['C']],
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.evaluate(() => {
    document.querySelector('base')!.href = '/second/';
    window.harness.release(['A']);
  });
  await expect
    .poll(() => events(page))
    .toEqual(['/first/item.png', '/second/item.png', 'option-2']);
});

test('CSSOM and viewport changes switch visible questions and reject late answers', async ({
  page,
  visit,
}) => {
  await visit({
    ...pageOptions,
    html: `<style id="rules">#second,#third{display:none}</style>
      <section id="first">${choice('第一题', 'zhs')}</section>
      <section id="second">${choice('第二题', 'zhs')}</section>
      <section id="third">${choice('第三题', 'zhs')}</section>`,
    answers: ['hold', 'hold', ['B']],
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.evaluate(() => {
    const sheet = document.querySelector<HTMLStyleElement>('#rules')!.sheet!;
    sheet.deleteRule(0);
    sheet.insertRule('#first{visibility:hidden}');
    sheet.insertRule('@media (min-width: 700px) {#third{display:none}}');
    sheet.insertRule('@media (max-width: 699px) {#second{display:none}}');
    window.harness.release(['C']);
  });
  await expect.poll(() => calls(page)).toHaveLength(2);
  await page.setViewportSize({ width: 620, height: 700 });
  await expect.poll(() => events(page)).toEqual(['option-1']);
  const requests = await calls(page);
  expect(requests[1]?.data).toContain('第二题');
  expect(requests[2]?.data).toContain('第三题');
});

test('tracks a responsive image source, question type and option text on the same node', async ({
  page,
  visit,
}) => {
  const first = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  const second =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  await visit({
    ...pageOptions,
    html:
      choice('图片题<img id="photo">', 'zhs') +
      `<script>Object.defineProperty(document.querySelector('#photo'), 'currentSrc',
        {value: '${first}', configurable:true})</script>`,
    answers: ['hold', 'hold', ['B', 'C']],
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.locator('#photo').evaluate((image, value) => {
    Object.defineProperty(image, 'currentSrc', { value });
  }, second);
  await expect.poll(() => calls(page)).toHaveLength(2);
  await page.locator('.examPaper_subject').evaluate((root) => {
    root.setAttribute('data-question-type', 'multiple');
    root.querySelector('.node_detail')!.textContent = 'A. 新选项';
    window.harness.release(['A']);
  });
  await expect.poll(() => events(page)).toEqual(['option-1', 'option-2']);
  const requests = await calls(page);
  expect(requests[1]?.data).toContain(second);
  expect(requests[2]?.data).toContain('多选题');
  expect(requests[2]?.data).toContain('新选项');
});

test('rechecks moved questions and drops removed shadow sources before a replacement', async ({
  page,
  visit,
}) => {
  await visit({
    ...pageOptions,
    html: choice('初始', 'zhs') + '<section id="target"></section>',
    answers: ['hold', 'hold', ['C']],
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.evaluate(async () => {
    const root = document.querySelector('.examPaper_subject')!;
    root.remove();
    await Promise.resolve();
    const shadow = root.querySelector('.subject_describe div')!.attachShadow({ mode: 'open' });
    shadow.textContent = '移动后';
    const { observe, disconnect } = MutationObserver.prototype;
    MutationObserver.prototype.observe = function (target, options) {
      if (target === shadow) {
        MutationObserver.prototype.observe = observe;
        this.disconnect = () => {
          window.harness.events.push('release-shadow');
          disconnect.call(this);
        };
      }
      return observe.call(this, target, options);
    };
    document.querySelector('#target')!.append(root);
  });
  await expect.poll(() => calls(page)).toHaveLength(2);
  await page.evaluate(
    (html) => {
      const root = document.querySelector('.examPaper_subject')!;
      root.remove();
      document.body.insertAdjacentHTML('afterbegin', html);
      window.harness.release(['B']);
    },
    choice('新题', 'zhs'),
  );
  await expect.poll(() => events(page)).toEqual(['release-shadow', 'option-2']);
  const requests = await calls(page);
  expect(requests[1]?.data).toContain('移动后');
  expect(requests[2]?.data).toContain('新题');
});
