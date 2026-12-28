import { readFileSync } from 'node:fs';
import { test, expect, calls, choice, events, openTab, urls, chapter } from './fixture.ts';

test('an editor reporting non-text content cannot be overwritten by an empty text read', async ({
  page,
  visit,
}) => {
  await visit({
    html: `<div class="questionLi"><h3>【简答题】我的图</h3><textarea name="edit"></textarea></div>
      <script>
        window.UE={getEditor:()=>({
          getContentTxt:()=>'',
          hasContents:()=>true,
          setContent:()=>harness.events.push('overwritten')
        })};
      </script>`,
    answers: [['新内容']],
  });
  await openTab(page, '答题');
  await expect(page.locator('.result .review')).toHaveCount(1);
  expect(await events(page)).toEqual([]);
});

test('a short-lived route change during a reply does not strand the restored task', async ({
  page,
  visit,
}) => {
  await visit({ html: choice('切回原页面'), answers: ['hold', ['B']] });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.evaluate(async () => {
    const original = location.href;
    history.replaceState({}, '', '/dashboard');
    window.harness.release(['A']);
    // Drain the response before restoring the route, all within one polling interval.
    await new Promise((resolve) => setTimeout(resolve, 0));
    history.replaceState({}, '', original);
  });
  await expect.poll(() => events(page)).toEqual(['option-1']);
  expect(await calls(page)).toHaveLength(2);
});

for (const count of [1, 2]) {
  test(
    'a replaced picture question stops before the next request with ' + count + ' image(s)',
    async ({ page, visit }) => {
      await visit({
        html:
          choice('原题<img data-src="/1.png">' + (count === 2 ? '<img data-src="/2.png">' : '')) +
          `<script>
        const original = window.GM_xmlhttpRequest;
        window.GM_xmlhttpRequest = options => {
          if (options.method !== 'GET') return original(options);
          harness.events.push(new URL(options.url).pathname);
          document.querySelector('h3').textContent = '替换题目';
          options.onload({status:200, response:new Blob([new Uint8Array([137,80,78,71,13,10,26,10])])});
        };
        </script>`,
      });
      await expect(page.getByRole('log')).toContainText('已确认填入 1 / 1');
      const sent = await calls(page);
      expect(sent).toHaveLength(1);
      expect(sent[0]?.data).toContain('替换题目');
      expect(await events(page)).toEqual(['/1.png', 'option-0']);
    },
  );
}

test('duplicate injections on a dormant route start only one task on SPA navigation', async ({
  page,
  visit,
}) => {
  await visit({
    url: 'https://mooc.chaoxing.com/mycourse/stu',
    html: choice('同一题'),
    answers: ['hold', 'hold'],
  });
  await page.addScriptTag({ content: readFileSync('sheeeeep.user.js', 'utf8') });
  await page.evaluate((url) => {
    history.pushState({}, '', url);
    dispatchEvent(new PopStateEvent('popstate'));
  }, urls.work);
  await expect.poll(() => calls(page)).toHaveLength(1);
  await expect(page.locator('#sheeeeep-root')).toHaveCount(1);
});

test('the panel recovers when navigation briefly removes the document body', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course });
  await page.evaluate(() => {
    const body = document.body;
    body.remove();
    dispatchEvent(new PopStateEvent('popstate'));
    document.documentElement.append(body);
  });
  await expect(page.getByRole('complementary')).toBeVisible();
});

test('unrelated activity does not rescan a 150-question document or render the hidden list', async ({
  page,
  visit,
}) => {
  await visit({
    html:
      '<span id="clock"></span><script>window.scans=0;const all=document.querySelectorAll;document.querySelectorAll=function(sel){if(sel===".questionLi")window.scans++;return all.call(this,sel)}</script>' +
      Array.from({ length: 150 }, (_, i) => choice('静态题目 ' + (i + 1))).join(''),
    settings: { apiKey: '' },
  });
  await expect(page.getByRole('log')).toContainText('已确认填入 0 / 150');
  const measure = () =>
    page.evaluate(() => ({
      scans: Number(Reflect.get(window, 'scans')),
      hidden: document.querySelector('#sheeeeep-root')?.shadowRoot?.querySelectorAll('.result')
        .length,
    }));
  const before = await measure();
  await page.evaluate(async () => {
    const clock = document.querySelector('#clock')!;
    for (let i = 0; i < 30; i++) {
      clock.textContent = String(i);
      clock.className = 't-' + i;
      await new Promise((res) => setTimeout(res, 55));
    }
  });
  const after = await measure();
  console.log('150-item measurement:', JSON.stringify({ before, after }));
  expect(after.scans).toBe(before.scans);
  expect(before.scans).toBeLessThanOrEqual(5);
  expect(after.hidden).toBe(0);
  await openTab(page, '答题');
  await expect(page.locator('.result')).toHaveCount(150);
  const search = page.getByLabel('搜索题目或答案');
  await search.fill('静态题目 12');
  await expect(page.locator('.number')).toHaveText([
    '12',
    ...Array.from({ length: 10 }, (_, i) => String(120 + i)),
  ]);
  await expect(page.locator('.hits')).toHaveText('11 项');
  await page.getByRole('button', { name: '定位第 129 题' }).click();
  await expect(page.locator('.questionLi').nth(128)).toBeInViewport();
  await search.fill('静态题目 150');
  await expect(page.locator('.result')).toHaveCount(1);
  await expect(page.locator('.number')).toHaveText('150');
  await page.getByRole('button', { name: '清除搜索' }).click();
  await expect(page.locator('.result')).toHaveCount(150);
  await openTab(page, '日志');
  await expect(page.locator('.result')).toHaveCount(0);
  expect(await calls(page)).toHaveLength(0);
});

test('hiding a question and revealing a replacement still invalidates the running task', async ({
  page,
  visit,
}) => {
  await visit({
    html:
      '<section id="first">' +
      choice('原题') +
      '</section><section hidden id="second">' +
      choice('新题') +
      '</section>',
    answers: ['hold', ['B']],
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.evaluate(() => {
    document.querySelector('#first')!.setAttribute('hidden', '');
    document.querySelector('#second')!.removeAttribute('hidden');
    window.harness.release(['A']);
  });
  await expect.poll(() => events(page)).toEqual(['option-1']);
  expect(await calls(page)).toHaveLength(2);
  await openTab(page, '答题');
  await expect(page.locator('.question')).toHaveText('新题');
});

test('a detached panel cannot apply a pending answer before the route timer runs', async ({
  page,
  visit,
}) => {
  await visit({ html: choice('加载后移除面板'), answers: ['hold', 'hold'] });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.evaluate(() => {
    document.getElementById('sheeeeep-root')!.remove();
    window.harness.release(['A']);
  });
  await expect(page.getByRole('complementary')).toBeVisible();
  await expect.poll(() => calls(page)).toHaveLength(2);
  expect(await events(page)).toEqual([]);
});

test('removing and adding the question class on a reused container is detected', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.exam,
    html: choice('重新出现的题目').replace('questionLi', 'shell'),
    settings: { nextExam: false },
  });
  await expect(page.getByRole('log')).toContainText('等待题目加载');
  await page.locator('.shell').evaluate((el) => el.classList.add('questionLi'));
  await expect.poll(() => events(page)).toEqual(['option-0']);
  await page.locator('.shell').evaluate((el) => el.classList.remove('questionLi'));
  await expect
    .poll(
      async () => ((await page.getByRole('log').innerText()).match(/等待题目加载/g) || []).length,
    )
    .toBe(2);
  expect(await calls(page)).toHaveLength(1);
});

test('chapter status reflects playback, a blocked player and the end of local processing', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.chapter,
    html: '<iframe id="iframe" src="/cards"></iframe>',
    settings: { nextChapter: false, rate: 1.5 },
    routes: {
      '/cards': '<div class="ans-job"><iframe src="/modules/video/index.html"></iframe></div>',
      '/modules/video/index.html': `<video id="player" preload="none" src="/fixture"></video>
      <script>
      let paused=true;
      Object.defineProperties(player,{
        paused:{get:()=>paused},
        currentTime:{get:()=>71.9},
        duration:{get:()=>900}
      });
      player.play=async()=>{throw new DOMException('blocked','NotAllowedError')};
      player.onclick=()=>{paused=false};
      </script>`,
    },
  });
  const overview = page.locator('.overview');
  await expect(overview).toContainText('等待播放');
  const player = page.frameLocator('#iframe').frameLocator('iframe').locator('#player');
  await player.evaluate((el) => el.dispatchEvent(new MouseEvent('click')));
  await expect(overview).toContainText('视频播放中');
  await expect(overview).toContainText('01:11 / 15:00');
  await expect(overview.getByRole('progressbar', { name: '播放进度' })).toHaveJSProperty(
    'value',
    71,
  );
  await player.evaluate((el) => el.dispatchEvent(new Event('ended')));
  await expect(overview).toContainText('检查结束');
  await expect(overview).toContainText('自动下一章已关闭');
  await expect(overview.getByRole('progressbar')).toHaveCount(0);
  expect(await calls(page)).toHaveLength(0);
});

test('an outstanding chapter submission and a pending review have distinct states', async ({
  page,
  visit,
}) => {
  await visit(chapter(choice('提交状态', 'chapter')));
  const overview = page.locator('.overview');
  await expect(overview).toContainText('准备提交');
  const work = page.frameLocator('#iframe').frameLocator('iframe');
  await work
    .locator('.before-after')
    .first()
    .evaluate((el) => el.setAttribute('aria-checked', 'false'));
  await expect(overview).toContainText('待核对');
  await expect(overview).toContainText('已填入 0 / 1 题');
  expect(await events(page)).toEqual(['option-0']);
});
