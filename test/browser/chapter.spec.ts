import { test, expect, chapter, choice, events, calls, openTab, urls } from './fixture.ts';

const item = choice('示例作业', 'chapter');

test('defaults to submitting at 100% confirmed fill, once, before moving on', async ({
  page,
  visit,
}) => {
  await visit(chapter(item, { answers: [['B']] }));
  await expect
    .poll(() => events(page), { timeout: 9000 })
    .toEqual(['option-1', 'submit', 'confirm', 'next']);
  await expect(page.getByRole('log')).toContainText('平台已确认');
  expect(await calls(page)).toHaveLength(1);
});

test('a lower configured threshold allows a partially filled chapter', async ({ page, visit }) => {
  await visit(
    chapter(item + item, {
      settings: { submitThreshold: 50, nextChapter: false },
      answers: [['A'], []],
    }),
  );
  await expect(page.getByRole('log')).toContainText('自动下一章已关闭', { timeout: 9000 });
  expect(await events(page)).toEqual(['option-0', 'submit', 'confirm']);
});

test('a rate limit overrides a zero submission threshold until retry', async ({ page, visit }) => {
  await visit(
    chapter(item + item, {
      settings: { submitThreshold: 0 },
      answers: [['A'], 429, ['B']],
    }),
  );
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  await expect(page.getByRole('log')).toContainText('模型请求异常');
  expect(await events(page)).toEqual(['option-0', 'draft']);
  await page.getByRole('button', { name: '重新检查' }).click();
  await expect
    .poll(() => events(page), { timeout: 9000 })
    .toEqual(['option-0', 'draft', 'option-1', 'submit', 'confirm', 'next']);
  expect(await calls(page)).toHaveLength(3);
});

test('a service failure also protects later work frames with verified answers', async ({
  page,
  visit,
}) => {
  await visit(
    chapter(item, {
      routes: {
        '/cards': '<div class="ans-job"><iframe src="/api/work"></iframe></div>'.repeat(2),
      },
      answers: [503, ['B'], 429],
    }),
  );
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  await expect(page.getByRole('log')).toContainText('模型请求异常');
  expect(await events(page)).toEqual(['option-1', 'draft']);
  expect(await calls(page)).toHaveLength(2);
  // The second frame now has a cached answer and skips the model entirely.
  await page.getByRole('button', { name: '重新检查' }).click();
  await expect.poll(() => events(page)).toEqual(['option-1', 'draft', 'draft']);
  expect(await calls(page)).toHaveLength(3);
});

test('a malformed answer in an HTTP 200 response prevents partial submission', async ({
  page,
  visit,
}) => {
  await visit(
    chapter(item + item, {
      settings: { submitThreshold: 50 },
      answers: [['A'], ['']],
    }),
  );
  await expect(page.getByRole('log')).toContainText('模型请求异常');
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  expect(await events(page)).toEqual(['option-0', 'draft']);
});

test('a conflicting manual answer prevents partial submission even at a low threshold', async ({
  page,
  visit,
}) => {
  const preset = item.replace('aria-checked="false"', 'aria-checked="true"');
  await visit(
    chapter(item + preset, {
      settings: { submitThreshold: 50 },
      answers: [['A'], ['B']],
    }),
  );
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  expect(await events(page)).toEqual(['option-0', 'draft']);
  const work = page.frameLocator('#iframe').frameLocator('iframe');
  await expect(work.locator('.TiMu').last().locator('[aria-checked="true"]')).toHaveText('A. 甲');
});

test('a failed image download cannot count as an ordinary unanswered question', async ({
  page,
  visit,
}) => {
  await visit(
    chapter(item + choice('图示<img data-src="/diagram.png">', 'chapter'), {
      settings: { submitThreshold: 50 },
      answers: [['B'], 503],
    }),
  );
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  expect((await calls(page))[1]?.url).toContain('/diagram.png');
  expect(await events(page)).toEqual(['option-1', 'draft']);
});

test('a changed answer before submission saves only a draft even if the threshold is met', async ({
  page,
  visit,
}) => {
  await visit(chapter(item + item, { settings: { submitThreshold: 50 } }));
  await expect(page.getByRole('log')).toContainText('准备提交');
  const work = page.frameLocator('#iframe').frameLocator('iframe');
  await work
    .locator('.before-after')
    .first()
    .evaluate((el) => el.setAttribute('aria-checked', 'false'));
  await expect(page.getByRole('log')).toContainText('已取消本次提交');
  expect(await events(page)).toEqual(['option-0', 'option-0', 'draft']);
  await work
    .locator('.before-after')
    .first()
    .evaluate((el) => el.setAttribute('aria-checked', 'true'));
  await page.getByRole('button', { name: '重新检查' }).click();
  await expect
    .poll(() => events(page), { timeout: 9000 })
    .toEqual(['option-0', 'option-0', 'draft', 'submit', 'confirm', 'next']);
  expect(await calls(page)).toHaveLength(2);
});

test('a changed answer in the confirmation dialog stops all further actions', async ({
  page,
  visit,
}) => {
  const form =
    item +
    item +
    `<script>
    window.btnBlueSubmit=()=>{
      top.harness.events.push('submit');
      document.querySelector('.before-after').setAttribute('aria-checked','false');
    };
    window.noSubmit=()=>top.harness.events.push('draft');
    window.submitCheckTimes=()=>top.harness.events.push('confirm');
  </script>`;
  await visit(chapter(item, { routes: { '/api/work': form }, settings: { submitThreshold: 50 } }));
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  expect(await events(page)).toEqual(['option-0', 'option-0', 'submit']);
});

test('partial coverage saves a draft and stops chapter navigation', async ({ page, visit }) => {
  await visit(chapter(item + item, { answers: [['B'], ['Z']] }));
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  expect(await events(page)).toEqual(['option-1', 'draft']);
  await openTab(page, '答题');
  await expect(page.locator('.filled')).toHaveCount(1);
  await expect(page.locator('.failed')).toHaveCount(1);
});

test('disabled submission only requests a draft', async ({ page, visit }) => {
  await visit(chapter(item, { settings: { autoSubmit: false } }));
  await expect(page.getByRole('log')).toContainText('已请求平台暂存');
  expect(await events(page)).toEqual(['option-0', 'draft']);
});

test('an unresponsive control never counts as filled even with a zero threshold', async ({
  page,
  visit,
}) => {
  await visit(
    chapter(item.replaceAll('onclick=', 'data-inactive='), { settings: { submitThreshold: 0 } }),
  );
  await expect(page.getByRole('log')).toContainText('本次不会提交');
  expect(await events(page)).toEqual([]);
  await openTab(page, '答题');
  await expect(page.locator('.state')).toHaveText('待核对');
});

test('detects a changed selection during the pre-submit interval', async ({ page, visit }) => {
  await visit(chapter(item));
  await expect(page.getByRole('log')).toContainText('准备提交');
  const work = page.frameLocator('#iframe').frameLocator('iframe');
  await work
    .locator('.before-after')
    .first()
    .evaluate((el) => el.setAttribute('aria-checked', 'false'));
  await expect(page.getByRole('log')).toContainText('已取消本次提交');
  expect(await events(page)).toEqual(['option-0']);
});

test('pausing before the confirmation call stops the remaining operations', async ({
  page,
  visit,
}) => {
  await visit(chapter(item, { settings: { interval: 2 } }));
  await expect.poll(() => events(page), { intervals: [50, 100] }).toContain('submit');
  await page.getByRole('button', { name: '暂停' }).click();
  await page.waitForTimeout(1200);
  expect(await events(page)).toEqual(['option-0', 'submit']);
});

test('replacing a chapter while awaiting a model aborts the old request', async ({
  page,
  visit,
}) => {
  await visit(
    chapter(item, {
      answers: ['hold'],
      routes: { '/new': '<div class="ans-job-finished"><iframe src="/api/work"></iframe></div>' },
      settings: { nextChapter: false },
    }),
  );
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.locator('#iframe').evaluate((el) => el.setAttribute('src', '/new'));
  await expect.poll(() => page.evaluate(() => window.harness.aborted)).toBe(1);
  await page.evaluate(() => window.harness.release(['B']));
  await expect(page.getByRole('log')).toContainText('自动下一章已关闭');
  expect(await events(page)).toEqual([]);
  expect(await calls(page)).toHaveLength(1);
});

test('loads nested iframes inserted after initial render', async ({ page, visit }) => {
  await visit(
    chapter(item, {
      settings: { autoSubmit: false },
      routes: { '/cards': '<div id="late"></div>' },
    }),
  );
  await expect(page.getByRole('log')).toContainText('正在检查章节');
  await page
    .frameLocator('#iframe')
    .locator('#late')
    .evaluate((el) => {
      el.innerHTML = '<section><iframe src="/api/work"></iframe></section>';
    });
  await expect.poll(() => events(page)).toEqual(['option-0', 'draft']);
});

test('a missing page function or stale confirmation must not be reported as success', async ({
  page,
  visit,
}) => {
  await visit(chapter(item, { routes: { '/api/work': item } }));
  await expect(page.getByRole('log')).toContainText('未找到确认提交');
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  expect(await events(page)).toEqual(['option-0']);
});

test('an unacknowledged submit request stops navigation and cannot be repeated by retry', async ({
  page,
  visit,
}) => {
  const form =
    item +
    `<script>
    window.btnBlueSubmit=()=>top.harness.events.push('submit');
    window.submitCheckTimes=()=>top.harness.events.push('confirm');
  </script>`;
  await visit(chapter(item, { routes: { '/api/work': form } }));
  await expect(page.getByRole('log')).toContainText('尚未收到平台确认', { timeout: 13500 });
  await page.getByRole('button', { name: '重新检查' }).click();
  await expect(page.getByRole('log')).toContainText('本页已请求提交');
  expect(await events(page)).toEqual(['option-0', 'submit', 'confirm']);
  expect(await calls(page)).toHaveLength(1);
});

for (const tag of ['video', 'audio'] as const) {
  test(`processes ${tag} with the configured rate and cleans up on pause`, async ({
    page,
    visit,
  }) => {
    const media = `<${tag} id="player" preload="none" src="/fixture"></${tag}>
      <script>
        let paused=true;
        Object.defineProperty(player,'paused',{get:()=>paused});
        player.play=async()=>{paused=false;top.harness.events.push('play')};
        player.pause=()=>{paused=true;top.harness.events.push('pause');player.dispatchEvent(new Event('pause'))};
      </script>`;
    await visit({
      url: urls.chapter,
      html: '<iframe id="iframe" src="/cards"></iframe>',
      settings: { rate: 2 },
      routes: {
        '/cards': `<div class="ans-job"><iframe src="/modules/${tag}/index.html"></iframe></div>`,
        [`/modules/${tag}/index.html`]: media,
      },
    });
    await expect(page.getByRole('log')).toContainText('当前速率 2 倍');
    const player = page.frameLocator('#iframe').frameLocator('iframe').locator('#player');
    await expect(player).toHaveJSProperty('muted', true);
    await expect(player).toHaveJSProperty('playbackRate', 2);
    await page.getByRole('button', { name: '暂停' }).click();
    await expect.poll(() => events(page)).toEqual(['play', 'pause']);
    await page.waitForTimeout(1200);
    expect(await events(page)).toEqual(['play', 'pause']);
  });
}

const delayedPlayer = chapter('', {
  routes: {
    '/cards': '<div class="ans-job"><iframe src="/modules/video/index.html"></iframe></div>',
    '/modules/video/index.html': `<video id="player" preload="none" src="/fixture"></video>
      <script>
        let paused=true, pending=true;
        const {events}=top.harness;
        Object.defineProperty(player,'paused',{get:()=>paused});
        player.play=async()=>{
          if(pending){
            pending=false;
            events.push('pending');
            await new Promise(resolve=>top.harness.release=resolve);
          }
          paused=false;
          events.push('play');
        };
        player.pause=()=>{paused=true;events.push('pause')};
      </script>`,
  },
});

test('a delayed play request cannot resume playback after the user pauses', async ({
  page,
  visit,
}) => {
  await visit(delayedPlayer);
  await expect.poll(() => events(page)).toEqual(['pending']);
  await page.getByRole('button', { name: '暂停' }).click();
  await page.evaluate(() => window.harness.release([]));
  await expect.poll(() => events(page)).toEqual(['pending', 'play', 'pause']);
});

test('a delayed play request cannot pause a new run on the same player', async ({
  page,
  visit,
}) => {
  await visit(delayedPlayer);
  await expect.poll(() => events(page)).toEqual(['pending']);
  await page.getByRole('button', { name: '重新检查' }).click();
  await expect(page.locator('.overview')).toContainText('视频播放中');
  await page.evaluate(() => window.harness.release([]));
  await expect.poll(() => events(page)).toEqual(['pending', 'play', 'play']);
});

test('a detached player ending while play is pending cannot complete the chapter', async ({
  page,
  visit,
}) => {
  await visit(delayedPlayer);
  await expect.poll(() => events(page)).toEqual(['pending']);
  await page
    .frameLocator('#iframe')
    .frameLocator('iframe')
    .locator('video')
    .evaluate((video) => {
      video.remove();
      video.dispatchEvent(new Event('ended'));
    });
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  expect(await events(page)).toEqual(['pending']);
});

test('documents and books run sequentially and each finishes once', async ({ page, visit }) => {
  await visit({
    url: urls.chapter,
    html: `<iframe id="iframe" src="/cards"></iframe>
    <script>window.onchangepage=n=>harness.events.push('book-'+n)</script>`,
    settings: { nextChapter: false },
    routes: {
      '/cards':
        '<div class="ans-job"><iframe src="/modules/pdf/index.html"></iframe><iframe src="/modules/innerbook/index.html"></iframe></div>',
      '/modules/pdf/index.html':
        '<script>window.scrollTo=()=>top.harness.events.push("scroll")</script>',
      '/modules/innerbook/index.html': '<script>window.getFrameAttr=()=>24</script>',
    },
  });
  await expect(page.getByRole('log')).toContainText('自动下一章已关闭', { timeout: 9000 });
  expect(await events(page)).toEqual(['scroll', 'scroll', 'book-24']);
});

test('changing playback speed back to 1x applies to a player that already ran at 2x', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.chapter,
    html: '<iframe id="iframe" src="/cards"></iframe>',
    settings: { rate: 2 },
    routes: {
      '/cards': '<div class="ans-job"><iframe src="/modules/video/index.html"></iframe></div>',
      '/modules/video/index.html': `<video id="player" preload="none" src="/fixture"></video>
       <script>Object.defineProperty(player,'paused',{get:()=>false});</script>`,
    },
  });
  const player = page.frameLocator('#iframe').frameLocator('iframe').locator('#player');
  await expect(player).toHaveJSProperty('playbackRate', 2);
  await openTab(page, '设置');
  await page.getByLabel('播放速率').selectOption('1');
  await page.getByRole('button', { name: '保存并应用' }).click();
  await expect(player).toHaveJSProperty('playbackRate', 1, { timeout: 2500 });
});

test('losing the work iframe while waiting for answers never counts as completion', async ({
  page,
  visit,
}) => {
  await visit(chapter(item, { answers: ['hold'] }));
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page
    .frameLocator('#iframe')
    .locator('iframe')
    .evaluate((frame) => frame.remove());
  await expect.poll(() => page.evaluate(() => window.harness.aborted)).toBe(1);
  await expect(page.getByRole('log')).toContainText('已停止自动跳转', { timeout: 3500 });
  expect(await events(page)).toEqual([]);
});

test('a queued task disappearing while an earlier task runs blocks navigation', async ({
  page,
  visit,
}) => {
  await visit(
    chapter(item, {
      answers: ['hold'],
      routes: {
        '/cards': '<div class="ans-job"><iframe src="/api/work"></iframe></div>'.repeat(2),
      },
    }),
  );
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page
    .frameLocator('#iframe')
    .locator('iframe')
    .last()
    .evaluate((frame) => frame.remove());
  await page.evaluate(() => window.harness.release(['B']));
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  expect(await events(page)).toEqual(['option-1', 'submit', 'confirm']);
});

test('losing a task during the final countdown cancels the chapter switch', async ({
  page,
  visit,
}) => {
  await visit(chapter(item, { settings: { autoAnswer: false } }));
  await expect(page.locator('.overview')).toContainText('准备切换');
  await page
    .frameLocator('#iframe')
    .locator('iframe')
    .evaluate((frame) => frame.remove());
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  await expect(page.locator('.overview')).toContainText('待核对');
  expect(await events(page)).toEqual([]);
});

test('a completed wrapper can cover its still-attached child during the countdown', async ({
  page,
  visit,
}) => {
  await visit(
    chapter(item, {
      settings: { autoAnswer: false },
      routes: {
        '/cards': '<div class="ans-job"><iframe src="/wrapper"></iframe></div>',
        '/wrapper': '<iframe src="/api/work"></iframe>',
      },
    }),
  );
  await expect(page.locator('.overview')).toContainText('准备切换');
  await page
    .frameLocator('#iframe')
    .locator('.ans-job')
    .evaluate((el) => el.classList.add('ans-job-finished'));
  await expect.poll(() => events(page)).toEqual(['next']);
});

test('offers a correctly formed new layout link without navigating on load', async ({
  page,
  visit,
}) => {
  const url = urls.chapter.replace('mooc2=1', 'mooc2=0');
  await visit({ url });
  await expect(page.getByRole('link', { name: '新版章节' })).toHaveAttribute('href', urls.chapter);
  expect(page.url()).toBe(url);
});

test('an unknown required task pauses advancement even after other tasks finish', async ({
  page,
  visit,
}) => {
  await visit(
    chapter(item, {
      routes: {
        '/cards':
          '<div class="ans-job-finished"><iframe src="/api/work"></iframe></div><div class="ans-job"><iframe src="/modules/new-kind"></iframe></div>',
        '/modules/new-kind': '<p>未完成的互动任务</p>',
      },
    }),
  );
  await expect(page.getByRole('log')).toContainText('未识别的章节任务', { timeout: 4000 });
  expect(await events(page)).toEqual([]);
  await page
    .frameLocator('#iframe')
    .locator('.ans-job')
    .evaluate((el) => el.classList.add('ans-job-finished'));
  await expect.poll(() => events(page), { timeout: 5000 }).toEqual(['next']);
});

test('a model rate limit applies to the rest of this chapter run and clears on retry', async ({
  page,
  visit,
}) => {
  const multiple = '<div class="ans-job"><iframe src="/api/work"></iframe></div>'.repeat(2);
  await visit(
    chapter(item, {
      routes: { '/cards': multiple },
      settings: { autoSubmit: false },
      answers: [429, ['B'], ['C']],
    }),
  );
  await expect(page.getByRole('log')).toContainText('已停止自动跳转');
  expect(await calls(page)).toHaveLength(1);
  expect(await events(page)).toEqual([]);
  await page.getByRole('button', { name: '重新检查' }).click();
  await expect.poll(() => events(page)).toEqual(['option-1', 'draft', 'option-2', 'draft']);
  expect(await calls(page)).toHaveLength(3);
});

test('disabled answers skip work and continue to the book and next chapter', async ({
  page,
  visit,
}) => {
  await visit(
    chapter(item, {
      settings: { autoAnswer: false },
      html:
        chapter(item).html +
        '<script>window.onchangepage=n=>harness.events.push("book-"+n)</script>',
      routes: {
        '/cards':
          '<div class="ans-job"><iframe src="/api/work"></iframe><iframe src="/modules/innerbook/index.html"></iframe></div>',
        '/modules/innerbook/index.html': '<script>window.getFrameAttr=()=>24</script>',
      },
    }),
  );
  await expect(page.getByRole('log')).toContainText('跳过章节作业');
  await expect.poll(() => events(page), { timeout: 9000 }).toEqual(['book-24', 'next']);
  expect(await calls(page)).toEqual([]);
});

for (const url of [urls.work, urls.exam, urls.zhs]) {
  test('skips standalone questions when disabled on ' + url, async ({ page, visit }) => {
    await visit({ url, html: choice('例题'), settings: { autoAnswer: false } });
    await expect(page.getByRole('log')).toContainText('跳过本页题目');
    expect(await calls(page)).toEqual([]);
    expect(await events(page)).toEqual([]);
  });
}

test('falls back to 1.75x and resumes promptly after mouse leave despite a long interval', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.chapter,
    html: '<iframe id="iframe" src="/cards"></iframe>',
    settings: { interval: 10 },
    routes: {
      '/cards': '<div class="ans-job"><iframe src="/modules/video/index.html"></iframe></div>',
      '/modules/video/index.html': `<video id="player" preload="none" src="/fixture"></video>
      <script>
      let paused=false, speed=1, start;
      Object.defineProperties(player,{
        paused:{get:()=>paused},
        playbackRate:{get:()=>speed,set:value=>{if(value>1.75)throw Error();speed=value}}
      });
      player.play=async()=>{paused=false;player.dataset.ms=performance.now()-start};
      top.document.addEventListener('mouseleave',()=>{
        start=performance.now();paused=true;player.dispatchEvent(new Event('pause'));
      });
      </script>`,
    },
  });
  const player = page.frameLocator('#iframe').frameLocator('iframe').locator('#player');
  await expect(player).toHaveJSProperty('playbackRate', 1.75);
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseleave')));
  await expect(player).toHaveAttribute('data-ms', /\d/);
  const elapsed = Number(await player.getAttribute('data-ms'));
  console.log('Simulated mouseleave to play (ms)', elapsed);
  expect(elapsed).toBeLessThan(200);
});

test('a player that resets high speeds asynchronously settles at 1.5x', async ({ page, visit }) => {
  await visit({
    url: urls.chapter,
    html: '<iframe id="iframe" src="/cards"></iframe>',
    routes: {
      '/cards': '<div class="ans-job"><iframe src="/modules/video/index.html"></iframe></div>',
      '/modules/video/index.html': `<video id="player" preload="none" src="/fixture"></video>
      <script>
      Object.defineProperty(player,'paused',{get:()=>false});
      player.onratechange=()=>{
        if(player.playbackRate>1.5)
          setTimeout(()=>{player.playbackRate=1}, player.playbackRate===2 ? 750 : 0);
      };
      </script>`,
    },
  });
  const player = page.frameLocator('#iframe').frameLocator('iframe').locator('#player');
  await expect(player).toHaveJSProperty('playbackRate', 1.5);
  await expect(page.locator('.overview-detail')).toContainText('1.5 倍速');
});
