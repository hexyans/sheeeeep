import { test, expect, openTab, choice, urls } from './fixture.ts';
import type { Page } from '@playwright/test';
import type axe from 'axe-core';

const target = process.env.PREVIEW_DIR;
const screens = ['日志', '答题', '设置'] as const;
const filenames = { 日志: 'activity', 答题: 'answers', 设置: 'settings' };

const sample =
  choice('下列哪种数据结构遵循先进先出原则？')
    .replace('甲', '栈')
    .replace('乙', '队列')
    .replace('丙', '树') +
  choice('哪些属于可再生能源？', 'work', true)
    .replace('甲', '太阳能')
    .replace('乙', '煤炭')
    .replace('丙', '风能') +
  choice('【判断题】声音可以在真空中传播。')
    .replace('甲', '正确')
    .replace('乙', '错误')
    .replace(/<button [^>]*><span class="answer_p">C\. 丙<\/span><\/button>/, '') +
  choice('根据上图，哪一项能解释曲线的变化？');

async function audit(page: Page) {
  return page.evaluate(async () => {
    const scanner = Reflect.get(window, 'axe') as typeof axe;
    const result = await scanner.run(document.querySelector('#sheeeeep-root')!, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      resultTypes: ['violations'],
    });
    return {
      passed: result.passes.map((r) => r.id),
      issues: result.violations.map((r) => ({
        rule: r.id,
        nodes: r.nodes.map((n) => ({ html: n.html, why: n.failureSummary })),
      })),
    };
  });
}

test.describe('panel accessibility', () => {
  test.use({ deviceScaleFactor: target ? 2 : 1 });
  for (const theme of ['light', 'dark'] as const) {
    test('checks all three panels in ' + theme + ' mode', async ({ page, visit }) => {
      test.setTimeout(40000);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 396, height: 664 });
      await visit({
        html:
          '<style>body{margin:0;background:' +
          (theme === 'dark' ? '#121316' : '#f2f3f5') +
          '}.questionLi{position:absolute;left:-3000px}</style>' +
          sample,
        answers: [['B'], ['A', 'C'], ['错误'], []],
      });
      await expect(page.getByRole('log')).toContainText('已确认填入 3 / 4', { timeout: 12000 });
      await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
      for (const tab of screens) {
        await openTab(page, tab);
        await page.mouse.move(2, 2);
        await page.evaluate(() => document.fonts.ready);
        if (target && page.context().browser()?.browserType().name() === 'chromium') {
          const box = (await page.getByRole('complementary').boundingBox())!;
          await page.screenshot({
            path: target + '/' + filenames[tab] + '-' + theme + '.png',
            animations: 'disabled',
            scale: 'css',
            clip: {
              x: Math.floor(box.x) - 24,
              y: Math.floor(box.y) - 24,
              width: Math.ceil(box.width) + 48,
              height: Math.ceil(box.height) + 56,
            },
          });
        }
        const report = await audit(page);
        expect.soft(report.passed.length).toBeGreaterThan(5);
        expect.soft(report.issues, theme + ' ' + tab).toEqual([]);
      }
    });
  }
});

test('narrow, short and large viewports keep the controls in reach without horizontal clipping', async ({
  page,
  visit,
}) => {
  test.setTimeout(35000);
  await visit({
    url: urls.chapter.replace('mooc2=1', 'mooc2=0'),
    settings: { model: 'm'.repeat(150) },
  });
  const panel = page.getByRole('complementary');
  for (const [width, height] of [
    [280, 260],
    [320, 400],
    [360, 740],
    [768, 320],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const tab of screens) {
      await openTab(page, tab);
      await expect
        .poll(
          () =>
            panel.evaluate((el) => {
              const rect = el.getBoundingClientRect();
              const inside =
                rect.left >= 0 &&
                rect.top >= 0 &&
                rect.right <= innerWidth &&
                rect.bottom <= innerHeight;
              const overflowing = [
                el,
                ...el.querySelectorAll(
                  'header,nav,footer,.scroll,.section-links,.overview,.head-actions,.row,.toolbar,.answer-head',
                ),
              ].filter((x) => x.scrollWidth > x.clientWidth + 1);
              return { inside, overflowing: overflowing.map((x) => x.className || x.localName) };
            }),
          { message: width + '×' + height + ' ' + tab },
        )
        .toEqual({ inside: true, overflowing: [] });
      if (tab === '设置') {
        await expect(page.getByRole('button', { name: '保存并应用' })).toBeInViewport();
        await page.getByRole('button', { name: '章节', exact: true }).click();
        await expect(page.getByLabel('播放速率')).toBeInViewport();
      }
      if (target && width === 320 && page.context().browser()?.browserType().name() === 'chromium')
        await page.screenshot({
          path: target + '/compact-' + filenames[tab] + '.png',
          animations: 'disabled',
        });
    }
  }
});
