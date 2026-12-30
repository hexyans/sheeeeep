import { readFileSync } from 'node:fs';
import { test, expect, choice, openTab, urls } from './fixture.ts';

const preview = process.env.PREVIEW_DIR;
test.use({ deviceScaleFactor: preview ? 2 : 1 });

test('the draggable brand mark renders the original sheep in both panel sizes', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course });
  const source = readFileSync('site/sheep.svg', 'utf8');
  const mark = page.getByRole('button', { name: '移动面板' }).locator('svg');
  for (const toggle of ['最小化', '展开面板']) {
    await expect(mark).toBeVisible();
    const artwork = await mark.evaluate((el, svg) => {
      const original = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
      const elements = (root: Element) =>
        [root, ...root.querySelectorAll('*')].map((node) => [
          node.localName,
          Array.from(node.attributes, (attr) => [attr.localName, attr.value]).sort(),
        ]);
      return { actual: elements(el), expected: elements(original) };
    }, source);
    expect(artwork.actual).toEqual(artwork.expected);
    await page.getByRole('button', { name: toggle }).click();
  }
});

test('the home panel keeps a 4px rhythm and nested corners in both themes', async ({
  page,
  visit,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await visit({
    url: urls.course,
    html: `<style>html {font-size: 28px; --space-1: 13px; --ink: red}
      body {background: #eff1f5} @media (prefers-color-scheme:dark) {body {background:#12151c}}</style>`,
    settings: { apiKey: '' },
  });
  const panel = page.getByRole('complementary');
  await expect(panel.getByRole('log')).toContainText('打开章节');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(panel).toHaveAttribute('data-theme', colorScheme);
    for (const [width, height] of [
      [396, 680],
      [320, 400],
      [280, 260],
    ] as const) {
      await page.setViewportSize({ width, height });
      await openTab(page, '日志');
      await page.mouse.move(0, 0);
      if (
        preview &&
        width === 396 &&
        page.context().browser()?.browserType().name() === 'chromium'
      ) {
        const box = (await panel.boundingBox())!;
        await page.screenshot({
          path: preview + '/home-' + colorScheme + '.png',
          scale: 'css',
          clip: { x: box.x - 24, y: box.y - 24, width: box.width + 48, height: box.height + 48 },
        });
      }
      const layout = await panel.evaluate((el) => {
        const find = (selector: string) => el.querySelector(selector)!;
        const rect = (selector: string) => find(selector).getBoundingClientRect();
        const style = (selector: string) => getComputedStyle(find(selector));
        const shell = el.getBoundingClientRect();
        const tabs = rect('nav');
        const first = rect('#tab-activity');
        const last = rect('#tab-settings');
        const action = rect('footer .primary');
        const radius = (s: CSSStyleDeclaration) => parseFloat(s.borderTopLeftRadius);
        const outer = radius(getComputedStyle(el));
        const inner = radius(style('nav'));
        return {
          edges: [
            rect('.grip').top - shell.top,
            rect('.grip').left - shell.left,
            tabs.left - shell.left,
            shell.right - tabs.right,
            shell.bottom - action.bottom,
            shell.right - action.right,
            outer - inner,
            outer - radius(style('footer .primary')),
          ],
          rail: [
            first.top - tabs.top,
            first.left - tabs.left,
            tabs.bottom - first.bottom,
            tabs.right - last.right,
            inner - radius(style('#tab-activity')),
          ],
          curve:
            !CSS.supports('corner-shape', 'superellipse(1.4)') ||
            [
              getComputedStyle(el),
              style('nav'),
              style('#tab-activity'),
              style('footer .primary'),
            ].every((s) => s.getPropertyValue('corner-top-left-shape').includes('1.4')),
          width: shell.width,
          inlineTimes: [...el.querySelectorAll('.entry')].every((item) => {
            const time = item.querySelector('time')!.getBoundingClientRect();
            const message = item.querySelector('.entry-text')!.getBoundingClientRect();
            return time.top === message.top && time.right < message.left && time.height === 20;
          }),
          log: [style('.entry-text').fontSize, style('.entry-text').lineHeight],
        };
      });
      expect(layout.edges).toEqual(Array(8).fill(height <= 300 ? 4 : width <= 335 ? 8 : 12));
      // Firefox returns fractional coordinates when the three tabs share the available width.
      for (const inset of layout.rail) expect(inset).toBeCloseTo(4, 3);
      expect(layout.curve).toBe(true);
      expect(layout.width).toBe(Math.min(288, width - 16));
      expect(layout.inlineTimes).toBe(true);
      expect(layout.log).toEqual(['13px', '20px']);
    }
  }
});

test('the tab strip keeps its outline and gives only the current tab a grey fill', async ({
  page,
  visit,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await visit({ url: urls.course });
  const strip = page.getByRole('tablist');
  await expect(strip).toHaveCSS('height', '32px');
  await expect(strip).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(strip).toHaveCSS('box-shadow', /inset/);
  for (const name of ['日志', '答题', '设置'] as const) {
    await openTab(page, name);
    const active = strip.getByRole('tab', { selected: true });
    await expect(active).toHaveCSS('height', '24px');
    await expect(active).toHaveCSS('background-color', 'rgb(244, 244, 244)');
    await expect(active).toHaveCSS('font-weight', '500');
    await expect(active).toHaveCSS('box-shadow', 'none');
    const others = strip.getByRole('tab', { selected: false });
    for (const tab of await others.all()) {
      await expect(tab).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    }
  }
});

test('the theme picker shows a focus ring for keyboard navigation but not mouse selection', async ({
  page,
  visit,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await visit({ url: urls.course, enabled: false });
  const picker = page.locator('.icon-select');
  const mode = page.getByLabel('外观模式');
  const resume = page.getByRole('button', { name: '继续' });

  // Check Tab order before opening the native menu, which can consume Tab on Linux.
  await resume.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(mode).toBeFocused();
  await expect(picker).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Tab');
  await expect(resume).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(mode).toBeFocused();

  await mode.hover();
  await expect(picker).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await mode.click();
  await mode.selectOption('dark');
  await page.mouse.move(0, 0);
  await expect(mode).toHaveValue('dark');
  await expect(mode).toBeFocused();
  await expect(picker).toHaveCSS('outline-style', 'none');
});

test('the resume button balances the visible play icon and label in both panel sizes', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course, enabled: false });
  const resume = page.getByRole('button', { name: '继续' });
  for (const toggle of ['最小化', '展开面板']) {
    const [left, right] = await resume.evaluate((button) => {
      const box = button.getBoundingClientRect();
      const path = button.querySelector('path')!;
      const stroke = parseFloat(getComputedStyle(path).strokeWidth) * path.getScreenCTM()!.a;
      const label = document.createRange();
      label.selectNodeContents(button.lastChild!);
      return [
        path.getBoundingClientRect().left - stroke / 2 - box.left,
        box.right - label.getBoundingClientRect().right,
      ] as const;
    });
    expect(Math.abs(left - right)).toBeLessThan(1);
    await page.getByRole('button', { name: toggle }).click();
  }
});

test('a wider system font leaves the version and header controls fully visible', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course });
  const header = page.getByRole('complementary').locator('header');
  // Exercise the wider wordmark even on systems with narrow default fonts.
  await header.locator('h2').evaluate((el) => (el.style.minWidth = '84px'));
  for (const name of ['暂停', '继续']) {
    const version = header.locator('.version');
    await expect(version).toBeVisible();
    expect(await version.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const fit = await header.evaluate((el) => {
      const right =
        el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight);
      return [...el.querySelectorAll('button, .icon-select')].every((item) => {
        const box = item.getBoundingClientRect();
        return box.width >= 24 && box.right <= right + 0.1;
      });
    });
    expect(fit).toBe(true);
    await header.getByRole('button', { name }).click();
  }
});

test('the course overview keeps the status above the model link and the log in place', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course, settings: { apiKey: '' } });
  const panel = page.getByRole('complementary');
  const overview = panel.locator('.overview');
  const title = overview.locator('.overview-title');
  const version = panel.locator('.version');
  await expect(version).toBeVisible();
  expect(await version.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(panel).toHaveCSS('height', '440px');
  await expect(title.locator('strong')).toHaveText('学习通 · 课程首页');
  await expect(title.locator('strong')).toHaveCSS('height', '24px');
  await expect(title.locator('.live')).toHaveText('待配置模型');
  const detail = overview.locator('.overview-detail');
  await expect(detail).toContainText('进入章节后自动识别任务');
  const setup = detail.getByRole('button', { name: '配置模型' });
  await expect(setup.locator('svg')).toBeVisible();
  await expect(panel.locator('.entry-text')).toHaveText([
    '已进入学习通 · 课程首页。',
    '音视频 2 倍速，静音播放。',
    '完成任务后自动进入下一章。',
    '答题前请先填写 API Key。',
    '等待打开章节或作业。',
  ]);
  await expect(panel.getByRole('log')).toHaveJSProperty('scrollTop', 0);
  const rhythm = await panel.evaluate((el) => {
    const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
    return [
      box('.overview-title strong').top - box('nav').bottom,
      box('.overview-detail button').top - box('.overview-title strong').bottom,
      box('.toolbar').top - box('.overview-detail button').bottom,
      box('.entry').top - box('.toolbar').bottom,
      box('.entry + .entry').top - box('.entry').bottom,
      box('.live').left - box('.overview-detail button').left,
    ];
  });
  expect(rhythm).toEqual([16, 4, 16, 8, 8, 0]);
  await expect(panel.locator('footer')).toContainText('模型未配置');
  await setup.click();
  await expect(page.getByLabel('API Key')).toBeFocused();
});

test('the muted setup status is specific to an unconfigured course and respects both themes', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course, settings: { apiKey: '' } });
  const status = page.locator('.overview-title .live');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(status).toHaveCSS(
      'color',
      colorScheme === 'light' ? 'rgb(108, 118, 133)' : 'rgb(162, 175, 197)',
    );
    await expect(status.locator('.dot')).toHaveCount(0);
  }
  await page.getByRole('button', { name: '暂停' }).click();
  await expect(status).toHaveText('已暂停');
  await expect(status.locator('.dot')).toBeVisible();
  await page.getByRole('button', { name: '继续' }).click();
  await expect(status).toHaveText('待配置模型');
});

test('nested field actions use the same insets as the selected tab', async ({ page, visit }) => {
  await visit({ html: choice('混排 API 示例') });
  await openTab(page, '设置');
  for (const [width, height] of [
    [1120, 760],
    [320, 400],
    [280, 260],
  ] as const) {
    await page.setViewportSize({ width, height });
    const inset = await page.locator('.field-action').evaluate((field) => {
      const input = field.querySelector('input')!;
      const button = field.querySelector('button')!;
      const box = input.getBoundingClientRect();
      const action = button.getBoundingClientRect();
      return [
        action.top - box.top,
        box.right - action.right,
        box.bottom - action.bottom,
        parseFloat(getComputedStyle(input).borderRadius) -
          parseFloat(getComputedStyle(button).borderRadius),
      ];
    });
    expect(inset).toEqual([4, 4, 4, 4]);
  }
});

test('changing panel tokens updates shared controls without styling the course', async ({
  page,
  visit,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await visit({ url: urls.course, html: '<button id="course-action">课程</button>' });
  const course = page.locator('#course-action');
  const courseColor = await course.evaluate((el) => getComputedStyle(el).backgroundColor);
  const panel = page.getByRole('complementary');
  await panel.evaluate((el) => {
    el.style.setProperty('--panel-inset', '16px');
    el.style.setProperty('--radius-control', '4px');
    el.style.setProperty('--accent', 'rgb(20, 40, 80)');
  });
  await expect(panel).toHaveCSS('border-radius', '24px');
  await expect(panel.locator('nav')).toHaveCSS('border-radius', '8px');
  await expect(panel.getByRole('tab', { selected: true })).toHaveCSS('border-radius', '4px');
  for (const tab of ['日志', '答题', '设置'] as const) {
    await openTab(page, tab);
    const action = panel.getByRole('button', { name: tab === '设置' ? '保存并应用' : '重新检查' });
    await expect(action).toHaveCSS('border-radius', '8px');
    if (tab !== '答题') await expect(action).toHaveCSS('background-color', 'rgb(20, 40, 80)');
  }
  await expect(course).toHaveCSS('background-color', courseColor);
});
