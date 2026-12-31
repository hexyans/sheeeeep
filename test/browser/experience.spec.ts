import { test, expect, choice, openTab, urls, events, calls, chapter } from './fixture.ts';

test('theme follows the OS or persists an override without restarting a query', async ({
  page,
  visit,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await visit({ html: choice('保留请求'), answers: ['hold'] });
  const panel = page.getByRole('complementary');
  await expect(panel).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(panel).toHaveAttribute('data-theme', 'light');
  const mode = page.getByLabel('外观模式');
  await mode.selectOption('dark');
  await expect(panel).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => window.harness.saved['sheeeeep:theme'])).toBe('dark');
  await page.evaluate(() => window.harness.release(['B']));
  await expect.poll(() => events(page)).toEqual(['option-1']);
  expect(await calls(page)).toHaveLength(1);
  expect(await page.evaluate(() => window.harness.aborted)).toBe(0);
  await mode.selectOption('auto');
  await expect(panel).toHaveAttribute('data-theme', 'light');
});

test('search, review and locating a question do not change user input', async ({ page, visit }) => {
  await visit({
    html:
      '<div style="height:1600px"></div>' +
      choice('反射') +
      choice('折射') +
      '<div style="height:1000px"></div>',
    answers: [['C'], []],
  });
  await openTab(page, '答题');
  await expect(page.locator('.state')).toHaveText(['已填入', '未填入']);
  await page.getByLabel('搜索题目或答案').fill('丙');
  await expect(page.locator('.question')).toHaveText('反射');
  await page.getByLabel('只看需核对').check();
  await expect(page.getByText('没有匹配的题目')).toBeVisible();
  await page.getByRole('button', { name: '清除搜索' }).click();
  await expect(page.locator('.question')).toHaveText('折射');
  await page.getByRole('button', { name: '定位第 2 题' }).click();
  await expect(page.locator('.questionLi').last()).toBeInViewport();
  expect(await events(page)).toEqual(['option-2']);
  expect(await calls(page)).toHaveLength(2);
});

test('old exam results cannot point to a new problem in a recycled node', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.exam, html: choice('旧题'), settings: { nextExam: false } });
  await openTab(page, '答题');
  await expect(page.locator('.result .filled')).toHaveCount(1);
  await page.locator('.questionLi h3').evaluate((el) => (el.textContent = '替换题'));
  await page.getByRole('button', { name: '定位第 1 题' }).click();
  await expect(page.getByText(/原题已切换/)).toBeVisible();
});

test('locating a chapter question works inside nested frames', async ({ page, visit }) => {
  await visit(chapter(choice('章内题', 'chapter'), { settings: { autoSubmit: false } }));
  await expect(page.getByRole('log')).toContainText('已请求平台暂存');
  const question = page.frameLocator('#iframe').frameLocator('iframe').locator('.TiMu');
  await question.evaluate((el) => {
    el.scrollIntoView = () => window.top!.harness.events.push('locate');
  });
  await openTab(page, '答题');
  await page.getByRole('button', { name: '定位第 1 题' }).click();
  await expect.poll(() => events(page)).toEqual(['option-0', 'draft', 'locate']);
});

test('logs can filter alerts and return to the complete history', async ({ page, visit }) => {
  await visit({ html: choice('示例'), settings: { apiKey: '' } });
  const log = page.getByRole('log');
  await expect(log).toContainText('识别到 1 道题');
  await page.getByRole('button', { name: '只看提醒' }).click();
  await expect(log).not.toContainText('识别到 1 道题');
  await expect(log).toContainText('请在设置中填写 API Key');
  await page.getByRole('button', { name: '只看提醒' }).click();
  await expect(log).toContainText('识别到 1 道题');
  await page.getByRole('button', { name: '清空日志' }).click();
  await expect(log).toContainText('日志已清空');
});

test('visible draft mark, undo, and keyboard tabs preserve unsaved settings', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course });
  await openTab(page, '设置');
  await page.getByLabel('模型名称').fill('an-unsaved-model');
  await openTab(page, '日志');
  const tab = page.getByRole('tab', { name: /设置/ });
  await expect(tab).toHaveAttribute('data-dirty', 'true');
  await tab.click();
  await expect(page.getByLabel('模型名称')).toHaveValue('an-unsaved-model');
  await expect(page.getByRole('button', { name: '撤销修改' })).toBeInViewport();
  await page.getByRole('button', { name: '撤销修改' }).click();
  await expect(page.getByLabel('模型名称')).toHaveValue('deepseek-v4-flash');
  await expect(tab).not.toHaveAttribute('data-dirty', 'true');
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
});

test('header is stable across tabs and can be moved back using only the keyboard', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course });
  const panel = page.getByRole('complementary');
  const before = (await panel.boundingBox())!;
  for (const tab of ['答题', '设置', '日志'] as const) {
    await openTab(page, tab);
    const after = (await panel.boundingBox())!;
    expect(after.x).toBe(before.x);
    expect(after.y).toBe(before.y);
    expect(after.width).toBe(before.width);
  }
  const handle = page.getByRole('button', { name: '移动面板' });
  await handle.press('ArrowLeft');
  await expect.poll(async () => (await panel.boundingBox())!.x).toBeLessThan(before.x);
  await handle.press('Home');
  await expect.poll(async () => (await panel.boundingBox())!.x).toBe(before.x);
});

test('narrow screen temporarily folds the panel to expose a located question, preserving filters', async ({
  page,
  visit,
}) => {
  await page.setViewportSize({ width: 360, height: 590 });
  await visit({
    html:
      '<div style="height:1200px"></div>' +
      choice('窄屏原题') +
      '<div style="height:1200px"></div>',
    answers: [[]],
  });
  await expect(page.getByRole('log')).toContainText('已确认填入 0 / 1');
  await openTab(page, '答题');
  await page.getByLabel('只看需核对').check();
  await page.getByLabel('搜索题目或答案').fill('窄屏');
  await page.getByRole('button', { name: '定位第 1 题' }).click();
  const panel = page.getByRole('complementary');
  await expect(panel.getByRole('tablist')).toBeHidden();
  const question = page.locator('.questionLi');
  await expect(question).toBeInViewport();
  const box = (await panel.boundingBox())!;
  expect(box.y + box.height).toBeLessThan((await question.boundingBox())!.y);
  await page.getByRole('button', { name: '展开面板' }).click();
  await expect(page.getByLabel('搜索题目或答案')).toHaveValue('窄屏');
  await expect(page.getByLabel('只看需核对')).toBeChecked();
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
  expect(await calls(page)).toHaveLength(1);
});

test('logs fill the available space before scrolling without moving the footer', async ({
  page,
  visit,
}) => {
  await page.setViewportSize({ width: 1080, height: 700 });
  await visit({ url: urls.course });
  const panel = page.getByRole('complementary');
  await expect(panel.locator('img')).toHaveCount(0);
  const log = panel.getByRole('log');
  const entries = log.locator('.entry');
  const retry = panel.getByRole('button', { name: '重新检查' });
  await expect(entries).toHaveCount(5);
  await expect(log).toContainText('自动答题已开启');
  await expect(log).not.toContainText('test-key');
  const initial = (await panel.boundingBox())!;
  const footer = await panel.locator('footer').boundingBox();
  const first = await entries.first().boundingBox();
  expect(initial.width).toBe(288);
  expect(initial.height).toBe(536);
  const widths = await panel
    .getByRole('tab')
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().width));
  expect(Math.min(...widths)).toBeGreaterThan(initial.width * 0.27);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
  const freeSpace = () =>
    log.evaluate(
      (el) =>
        el.getBoundingClientRect().bottom - el.lastElementChild!.getBoundingClientRect().bottom,
    );
  expect(await freeSpace()).toBeGreaterThanOrEqual(16);
  expect(await log.evaluate((el) => el.scrollTop)).toBe(0);
  await retry.click();
  await expect(entries).toHaveCount(6);
  await expect(entries.last()).toContainText('已重新检查课程首页');
  await expect(log).toHaveJSProperty('scrollTop', 0);
  expect(await entries.first().boundingBox()).toEqual(first);
  await expect(entries.last()).toBeInViewport({ ratio: 1 });
  await retry.click();
  await expect(entries).toHaveCount(7);
  for (let count = 8; count < 20 && !(await log.evaluate((el) => el.scrollTop)); count++) {
    await retry.click();
    await expect(entries).toHaveCount(count);
  }
  await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(entries.last()).toBeInViewport({ ratio: 1 });
  expect(await panel.boundingBox()).toEqual(initial);
  expect(await panel.locator('footer').boundingBox()).toEqual(footer);
  await panel.getByRole('button', { name: '只看提醒' }).click();
  await expect(log).toContainText('暂时没有提醒');
  expect(await panel.boundingBox()).toEqual(initial);
  await panel.getByRole('button', { name: '清空日志' }).click();
  await expect(log).toContainText('日志已清空');
  expect(await panel.locator('footer').boundingBox()).toEqual(footer);
  await retry.click();
  await expect(entries).toHaveCount(1);
  const remaining = await freeSpace();
  await retry.click();
  await expect(entries).toHaveCount(2);
  expect(await freeSpace()).toBeLessThan(remaining);
  expect(await freeSpace()).toBeGreaterThan(0);
  expect(await log.evaluate((el) => el.scrollTop)).toBe(0);
  expect(await entries.first().boundingBox()).toEqual(first);
  await openTab(page, '设置');
  const settings = (await panel.boundingBox())!;
  expect(settings.x).toBe(initial.x);
  expect(settings.y).toBe(initial.y);
  expect(settings.width).toBe(initial.width);
  expect(settings.height).toBe(initial.height);
  await expect(page.getByRole('button', { name: '保存并应用' })).toBeInViewport();
});

test('course startup reflects playback and task settings without repeating them on save', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.course,
    settings: { rate: 1.75, muted: false, nextChapter: false, autoAnswer: false, apiKey: '' },
  });
  const log = page.getByRole('log');
  const lines = log.locator('.entry-text');
  await expect(lines).toHaveText([
    '已进入学习通 · 课程首页。',
    '音视频 1.75 倍速，有声播放。',
    '完成任务后请手动切换章节。',
    '自动答题已关闭。',
    '等待打开章节。',
  ]);
  await expect(log).toHaveJSProperty('scrollTop', 0);
  await openTab(page, '设置');
  await page.getByLabel('播放速率').selectOption('1.25');
  await page.getByRole('button', { name: '保存并应用' }).click();
  await expect(page.getByRole('status')).toContainText('设置已保存');
  await openTab(page, '日志');
  await expect(lines).toHaveCount(7);
  await expect(lines.last()).toHaveText('音视频 1.25 倍速，有声播放。');
  expect(await calls(page)).toHaveLength(0);
});

test('chapter and model shortcuts open the intended section while preserving edits', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.chapter });
  await openTab(page, '设置');
  await page.getByLabel('模型名称').fill('draft-model');
  await page.getByRole('button', { name: '迁移', exact: true }).click();
  await openTab(page, '日志');
  await page.getByRole('button', { name: /自动提交 · 100%/ }).click();
  await expect(page.getByLabel('播放速率')).toBeInViewport();
  await expect(page.getByRole('button', { name: '章节', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByLabel('模型名称')).toHaveValue('draft-model');
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
});

test('a single short answer keeps the standard panel height without moving the header or shrinking text', async ({
  page,
  visit,
}) => {
  await visit({ html: choice('阅读题干，选择合适的一项。') });
  await expect(page.getByRole('log')).toContainText('已确认填入 1 / 1');
  const panel = page.getByRole('complementary');
  const before = (await panel.boundingBox())!;
  await openTab(page, '答题');
  await expect(page.locator('.question')).toHaveCSS('font-size', '13px');
  await expect(page.getByRole('button', { name: '定位第 1 题' })).toBeInViewport();
  const after = (await panel.boundingBox())!;
  expect(after.y).toBe(before.y);
  expect(after.width).toBe(288);
  expect(after.height).toBe(536);
  await page.getByLabel('搜索题目或答案').fill('不匹配');
  await expect(page.getByRole('button', { name: '显示全部题目' })).toBeInViewport();
  await page.getByRole('button', { name: '显示全部题目' }).click();
  await expect(page.locator('.question')).toHaveCount(1);
  expect(await calls(page)).toHaveLength(1);
});

test('one long question wraps and stays scrollable on a very short screen', async ({
  page,
  visit,
}) => {
  await visit({ html: choice('原题' + 'abcdefghij'.repeat(100)), answers: [[]] });
  await expect(page.getByRole('log')).toContainText('已确认填入 0 / 1');
  await openTab(page, '答题');
  const panel = page.getByRole('complementary');
  const list = page.getByRole('region', { name: '答题明细' });
  for (const [width, height] of [
    [280, 260],
    [320, 400],
    [360, 640],
    [1366, 768],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.getByLabel('搜索题目或答案')).toBeInViewport();
    await expect(page.getByRole('button', { name: '重新检查' })).toBeInViewport();
    await expect
      .poll(() =>
        list.evaluate(
          (el) =>
            el.clientHeight > 36 &&
            el.scrollHeight > el.clientHeight &&
            el.scrollWidth <= el.clientWidth + 1,
        ),
      )
      .toBe(true);
    await expect
      .poll(() =>
        panel.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.getBoundingClientRect().bottom <= innerHeight,
        ),
      )
      .toBe(true);
  }
  await list.press('End');
  await expect(page.locator('.answer')).toBeInViewport();
  expect(await calls(page)).toHaveLength(1);
});

test('manual log scrolling survives new entries until returning to the latest message', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course });
  const retry = page.getByRole('button', { name: '重新检查' });
  const log = page.getByRole('log');
  for (let i = 0; i < 7; i++) await retry.click();
  const gap = () => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect.poll(gap).toBeLessThan(2);
  await log.evaluate((el) => {
    el.scrollTop = 0;
  });
  const latest = page.getByRole('button', { name: '回到最新' });
  await expect(latest).toBeVisible();
  await retry.click();
  expect(await gap()).toBeGreaterThan(40);
  await latest.click();
  await expect.poll(gap).toBeLessThan(2);
  await expect(latest).toBeHidden();
  expect(await calls(page)).toHaveLength(0);
});

test('the setup shortcut returns directly to the model even after browsing old settings', async ({
  page,
  visit,
}) => {
  await visit({ html: choice('未配置密钥'), settings: { apiKey: '' } });
  await expect(page.getByRole('log')).toContainText('请在设置中填写 API Key');
  await openTab(page, '设置');
  await page.getByRole('button', { name: '迁移', exact: true }).click();
  await openTab(page, '日志');
  await page.getByRole('button', { name: '配置模型' }).click();
  await expect(page.getByLabel('API Key')).toBeInViewport();
  await expect(page.getByRole('button', { name: '模型', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await calls(page)).toHaveLength(0);
});

test('the handle resets with a double click without writing on a simple header click', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course });
  const panel = page.getByRole('complementary');
  const handle = page.getByRole('button', { name: '移动面板' });
  const start = (await panel.boundingBox())!;
  await panel.locator('h2').click();
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
  await handle.press('Shift+ArrowLeft');
  expect((await panel.boundingBox())!.x).toBeLessThan(start.x);
  await handle.dblclick();
  await expect.poll(async () => (await panel.boundingBox())!.x).toBe(start.x);
  expect(await page.evaluate(() => window.harness.writes)).toEqual([
    'sheeeeep:panel',
    'sheeeeep:panel',
  ]);
});

test('minimising cancels a pending connection test and covers the key without losing drafts', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course, answers: ['hold'] });
  await openTab(page, '设置');
  await page.getByLabel('模型名称').fill('pending-model');
  await page.getByRole('button', { name: '显示密钥' }).click();
  await page.getByRole('button', { name: '测试连接' }).click();
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.getByRole('button', { name: '最小化' }).click();
  await expect.poll(() => page.evaluate(() => window.harness.aborted)).toBe(1);
  await page.getByRole('button', { name: '展开面板' }).click();
  await expect(page.getByLabel('API Key')).toHaveAttribute('type', 'password');
  await expect(page.getByLabel('模型名称')).toHaveValue('pending-model');
  await expect(page.getByRole('status')).toContainText('未保存');
  await page.evaluate(() => window.harness.release(['A']));
  await expect(page.getByRole('status')).not.toContainText('模型连接成功');
});

test('invalid settings keep their draft, and restore defaults is cancellable and undoable', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course, settings: { model: 'original-model', autoSubmit: false } });
  await openTab(page, '设置');
  const field = page.getByLabel('答题与切换间隔');
  await field.fill('0');
  await page.getByRole('button', { name: '保存并应用' }).click();
  await expect(field).toBeFocused();
  await expect(page.getByRole('status')).toContainText('请检查');
  await page.getByRole('button', { name: '恢复默认值' }).click();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(field).toHaveValue('0');
  await page.getByRole('button', { name: '恢复默认值' }).click();
  await page.getByRole('button', { name: '确认恢复' }).click();
  await expect(page.getByLabel('API Key')).toHaveValue('');
  await expect(page.getByRole('switch', { name: '自动提交章节作业' })).toBeChecked();
  await page.getByRole('button', { name: '撤销修改' }).click();
  await expect(page.getByLabel('API Key')).toHaveValue('test-key');
  await expect(page.getByLabel('模型名称')).toHaveValue('original-model');
  await expect(page.getByRole('switch', { name: '自动提交章节作业' })).not.toBeChecked();
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
});

test('a question at the top stays visible after locating on a phone', async ({ page, visit }) => {
  await page.setViewportSize({ width: 320, height: 405 });
  await visit({ html: choice('首题') });
  await expect(page.getByRole('log')).toContainText('已确认填入 1 / 1');
  await openTab(page, '答题');
  await page.getByRole('button', { name: '定位第 1 题' }).click();
  await expect(page.getByRole('button', { name: '展开面板' })).toBeVisible();
  const question = (await page.locator('.questionLi').boundingBox())!;
  const panel = (await page.getByRole('complementary').boundingBox())!;
  expect(panel.y).toBeGreaterThan(question.y + question.height);
  expect(panel.height).toBeLessThan(44);
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
});

test('a hidden original is not reported as located and does not fold the phone panel', async ({
  page,
  visit,
}) => {
  await page.setViewportSize({ width: 360, height: 600 });
  await visit({ html: choice('不可见的原题') });
  await expect(page.getByRole('log')).toContainText('已确认填入 1 / 1');
  await openTab(page, '答题');
  await page.locator('.questionLi').evaluate((el) => {
    el.style.visibility = 'hidden';
  });
  await page.getByRole('button', { name: '定位第 1 题' }).click();
  await expect(page.getByText(/原题已切换或不可见/)).toBeVisible({ timeout: 1800 });
  await expect(page.getByRole('tablist')).toBeVisible();
  expect(await calls(page)).toHaveLength(1);
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
});

test('an invisible parent frame cannot report a successful jump to its question', async ({
  page,
  visit,
}) => {
  await visit(chapter(choice('已隐藏的框架', 'chapter'), { settings: { autoSubmit: false } }));
  await expect(page.getByRole('log')).toContainText('已请求平台暂存');
  await openTab(page, '答题');
  await page.locator('#iframe').evaluate((el) => {
    el.style.visibility = 'hidden';
  });
  await page.getByRole('button', { name: '定位第 1 题' }).click();
  await expect(page.getByText(/原题已切换或不可见/)).toBeVisible({ timeout: 1800 });
  expect(await events(page)).toEqual(['option-0', 'draft']);
  expect(await calls(page)).toHaveLength(1);
});
