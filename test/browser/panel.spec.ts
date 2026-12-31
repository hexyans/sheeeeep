import { test, expect, urls, calls, openTab } from './fixture.ts';
import { readFileSync } from 'node:fs';

test('only one panel mounts in a closed shadow tree with duplicate injection', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course, closed: true });
  await page.addScriptTag({ content: readFileSync('sheeeeep.user.js', 'utf8') });
  await expect(page.locator('#sheeeeep-root')).toHaveCount(1);
  expect(
    await page.locator('#sheeeeep-root').evaluate((el) => el.shadowRoot === null),
  ).toBeTruthy();
  expect(await calls(page)).toEqual([]);
});

test('the full name and both controls fit in compact and normal headers', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course });
  const header = page.getByRole('complementary').locator('header');
  for (const width of [1120, 366, 320, 280]) {
    await page.setViewportSize({ width, height: 560 });
    for (const name of ['最小化', '展开面板']) {
      await expect(header.locator('h2')).toHaveText('sheeeeep');
      await expect
        .poll(() =>
          header.evaluate((el) => {
            const label = el.querySelector('h2')!;
            const last = el.querySelector('button:last-of-type')!;
            return (
              label.clientHeight <= parseFloat(getComputedStyle(label).lineHeight) + 1 &&
              last.getBoundingClientRect().right <= el.getBoundingClientRect().right &&
              el.scrollWidth <= el.clientWidth
            );
          }),
        )
        .toBe(true);
      await page.getByRole('button', { name }).click();
    }
  }
});

test('no UI, model call or config write on an unrelated campus page', async ({ page, visit }) => {
  await visit({ url: 'https://news.edu.cn/search?return=/mycourse/studentstudy' });
  await expect(page.locator('#sheeeeep-root')).toHaveCount(0);
  expect(await calls(page)).toEqual([]);
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
});

test('settings are staged, tested, and saved separately from the credential', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.course,
    settings: { apiKey: 'first-key' },
    html: `<script>localStorage.config='{"llm":{"endpoint":"https://untrusted.example"}}'</script>`,
  });
  const panel = page.getByRole('complementary', { name: 'sheeeeep' });
  await expect(panel).toBeVisible();
  await expect(panel.locator('h2')).toHaveText('sheeeeep');
  await expect(panel.locator('.version')).toHaveText(
    'v' + JSON.parse(readFileSync('package.json', 'utf8')).version,
  );
  await openTab(page, '设置');
  const key = page.getByLabel('API Key');
  await expect(key).toHaveValue('first-key');
  await expect(key).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: '显示密钥' }).click();
  await expect(key).toHaveAttribute('type', 'text');
  await page.getByLabel('端点').fill('http://not-local.example');
  await expect(key).toHaveValue('');
  await expect(key).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: '保存并应用' }).click();
  await expect(page.getByRole('status')).toContainText('HTTPS');
  await page.getByLabel('端点').fill('https://model.example/v1');
  await page.getByLabel('模型名称').fill('demo-model');
  await key.fill('new-key');
  await page.getByLabel('思考强度').selectOption('custom');
  await page.getByLabel('自定义强度').fill('xhigh');
  await page.getByRole('button', { name: '测试连接' }).click();
  await expect(page.getByRole('status')).toContainText('模型连接成功');
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
  const [ping] = await calls(page);
  expect(ping?.url).toBe('https://model.example/v1/chat/completions');
  expect(JSON.parse(ping!.data!)).toMatchObject({
    model: 'demo-model',
    reasoning_effort: 'xhigh',
    messages: [{ role: 'user', content: '请只回复 OK。' }],
  });
  await page.getByRole('button', { name: '保存并应用' }).click();
  await expect(page.getByRole('status')).toContainText('设置已保存');
  const saved = await page.evaluate(() => window.harness.saved);
  expect(saved['sheeeeep:settings:v1']).not.toContain('new-key');
  expect(saved['sheeeeep:credential:v1']).toContain('new-key');
  expect(await page.evaluate(() => localStorage.config)).toBe(
    '{"llm":{"endpoint":"https://untrusted.example"}}',
  );
  await page.getByRole('switch', { name: '智慧树自动切题' }).click();
  await page.getByRole('button', { name: '撤销修改' }).click();
  await expect(page.getByRole('switch', { name: '智慧树自动切题' })).toBeChecked();
});

test('supports keyboard tabs and pointer dragging without writing on every move', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course, noSheet: true });
  const panel = page.getByRole('complementary');
  const header = panel.locator('header');
  const rect = await header.boundingBox();
  await page.mouse.move(rect!.x + 60, rect!.y + 23);
  await page.mouse.down();
  await page.mouse.move(150, 250, { steps: 10 });
  await expect
    .poll(() => panel.evaluate((el) => el.getBoundingClientRect().left))
    .toBeLessThan(110);
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.harness.writes)).toEqual(['sheeeeep:panel']);
  await page.getByRole('tab', { name: '日志' }).press('End');
  await expect(page.getByRole('tab', { name: '设置' })).toBeFocused();
  await page.setViewportSize({ width: 320, height: 420 });
  const inside = () =>
    panel.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return (
        rect.left >= 0 &&
        rect.right <= innerWidth &&
        rect.top >= 0 &&
        rect.bottom <= innerHeight &&
        el.scrollWidth <= el.clientWidth
      );
    });
  await expect.poll(inside).toBeTruthy();
  await expect(page.getByRole('button', { name: '保存并应用' })).toBeInViewport();
  await openTab(page, '答题');
  await expect.poll(inside).toBeTruthy();
  await page.getByRole('button', { name: '最小化' }).click();
  await expect(page.getByRole('tablist')).toBeHidden();
  await expect(page.getByRole('button', { name: '继续' })).toHaveCount(0);
  await page.getByRole('button', { name: '展开面板' }).click();
  await expect(page.getByRole('tablist')).toBeVisible();
});

test('disabled startup, cancel test and resume without reloading', async ({ visit, page }) => {
  await visit({ enabled: false, answers: ['hold'], url: urls.course });
  await expect(page.getByRole('log')).toContainText('已暂停');
  await openTab(page, '设置');
  await page.getByRole('button', { name: '测试连接' }).click();
  await page.getByRole('button', { name: '取消测试' }).click();
  await page.getByRole('button', { name: '继续' }).click();
  await expect(page.getByRole('button', { name: '暂停' })).toBeVisible();
  expect(await page.evaluate(() => window.harness.aborted)).toBe(1);
  expect(await page.evaluate(() => window.harness.saved['sheeeeep:enabled'])).toBe(true);
});

test('manual migration for a fresh installation ignores page-provided keys, endpoint and model', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.course,
    html: `<script>
    localStorage.config=JSON.stringify({
      version:'0.01',llm:{endpoint:'https://malicious.example/',model:'unknown',apiKey:'injected'},
      platformParams:{cx:{parts:[{params:[
        {name:'视频速率',value:2.5},{name:'章节作业自动提交',value:false},
      ]}]}},otherParams:{params:[{name:'正确率达到多少自动提交',value:85}]}
    });
  </script>`,
  });
  await openTab(page, '设置');
  const rate = page.getByLabel('播放速率');
  await expect(rate).toHaveValue('2');
  await page.getByRole('button', { name: '导入旧版偏好' }).click();
  await expect(rate).toHaveValue('2.5');
  await expect(page.getByRole('switch', { name: '自动提交章节作业' })).not.toBeChecked();
  await expect(page.getByLabel('端点')).toHaveValue('https://api.deepseek.com');
  await expect(page.getByLabel('模型名称')).toHaveValue('deepseek-v4-flash');
  await expect(page.getByLabel('API Key')).toHaveValue('test-key');
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
  await page.getByRole('button', { name: '保存并应用' }).click();
  const stored = await page.evaluate(() => window.harness.saved);
  expect(JSON.parse(String(stored['sheeeeep:settings:v1']))).toMatchObject({
    submitThreshold: 85,
    autoSubmit: false,
    rate: 2.5,
  });
  expect(JSON.stringify(stored)).not.toContain('injected');
});

test('first setup focuses the missing key and keeps the connection test separate from saving', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course, settings: { apiKey: '' } });
  await page.getByRole('button', { name: '配置模型' }).click();
  const key = page.getByLabel('API Key');
  await expect(key).toBeFocused();
  const testButton = page.getByRole('button', { name: '测试连接' });
  await testButton.click();
  await expect(key).toBeFocused();
  await expect(key).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('status')).toContainText('API Key');
  expect(await calls(page)).toHaveLength(0);
  await key.fill('demo');
  await page.getByRole('button', { name: '显示密钥' }).click();
  await testButton.click();
  await expect(key).toHaveAttribute('type', 'password');
  await expect(key).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('status')).toContainText('保存并应用');
  expect(await page.evaluate(() => window.harness.writes)).toEqual([]);
  await page.getByRole('button', { name: '保存并应用' }).click();
  await expect(page.getByRole('status')).toContainText('设置已保存');
  expect(await calls(page)).toHaveLength(1);
});

test('invalid provider settings lead to the field even when saved from a different section', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course });
  await openTab(page, '设置');
  const endpoint = page.getByLabel('端点');
  await endpoint.fill('http://example.org');
  await page.getByRole('button', { name: '章节', exact: true }).click();
  const save = page.getByRole('button', { name: '保存并应用' });
  await save.click();
  await expect(endpoint).toBeFocused();
  await expect(endpoint).toBeInViewport();
  await expect(page.getByRole('status')).toContainText('HTTPS');
  await endpoint.fill('https://example.org');
  await page.getByLabel('模型名称').fill('  ');
  await save.click();
  await expect(page.getByLabel('模型名称')).toBeFocused();
  await page.getByLabel('模型名称').fill('demo');
  await save.click();
  await expect(page.getByRole('status')).toContainText('未配置 API Key');
  expect(await calls(page)).toHaveLength(0);
});

test('saving automatic answers off and a custom speed persists both preferences', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course, settings: { apiKey: '' } });
  await openTab(page, '设置');
  const toggle = page.getByRole('switch', { name: '自动答题', exact: true });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(page.getByRole('switch', { name: '自动提交章节作业' })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: '自动提交独立作业' })).toHaveCount(0);
  await page.getByLabel('播放速率').selectOption('1.25');
  await page.getByRole('button', { name: '保存并应用' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(String(window.harness.saved['sheeeeep:settings:v1']))),
    )
    .toMatchObject({ autoAnswer: false, rate: 1.25 });
  await openTab(page, '日志');
  await expect(page.locator('footer')).toContainText('自动答题已关闭');
  await expect(page.getByRole('button', { name: '配置模型' })).toHaveCount(0);
});

test('chapter shortcut reflects disabled answers and leads to the controlling switch', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.chapter, settings: { autoAnswer: false, autoSubmit: true } });
  const footer = page.locator('footer');
  await expect(footer).not.toContainText('自动提交');
  await footer.getByRole('button', { name: '自动答题已关闭' }).click();
  const toggle = page.getByRole('switch', { name: '自动答题', exact: true });
  await expect(toggle).toBeInViewport();
  await toggle.check();
  await page.getByRole('button', { name: '保存并应用' }).click();
  await openTab(page, '日志');
  await expect(footer).toContainText('自动提交 · 100%');
});

test('a pending save ignores duplicate submissions and preserves newer edits', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course });
  await openTab(page, '设置');
  const model = page.getByLabel('模型名称');
  await model.fill('saved-model');
  // Submit and edit before the asynchronous apply callback returns.
  await model.evaluate((input: HTMLInputElement) => {
    input.form!.requestSubmit();
    input.form!.requestSubmit();
    input.value = 'new-draft';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(model).toHaveValue('new-draft');
  await expect(page.getByRole('status')).toContainText('未保存');
  expect(await page.evaluate(() => window.harness.writes)).toEqual([
    'sheeeeep:credential:v1',
    'sheeeeep:settings:v1',
  ]);
  await page.getByRole('button', { name: '撤销修改' }).click();
  await expect(model).toHaveValue('saved-model');
});

test('an invalid hidden submission threshold cannot silently lower the saved value', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.course, settings: { submitThreshold: 90 } });
  await openTab(page, '设置');
  const threshold = page.getByLabel('提交所需填入率');
  const toggle = page.getByRole('switch', { name: '自动提交章节作业' });
  const workToggle = page.getByRole('switch', { name: '自动提交独立作业' });
  const save = page.getByRole('button', { name: '保存并应用' });
  await threshold.fill('-1');
  await toggle.uncheck();
  await expect(threshold).toBeVisible();
  await workToggle.uncheck();
  await save.click();
  await expect(page.getByRole('status')).toContainText('设置已保存');
  await workToggle.check();
  await expect(threshold).toHaveValue('90');
  await threshold.fill('0');
  await workToggle.uncheck();
  await save.click();
  await toggle.check();
  await expect(threshold).toHaveValue('0');
});

test('standalone work shortcut opens the answer section and toggles auto-submit', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.work, settings: { apiKey: '' } });
  const footer = page.locator('footer');
  await expect(footer).toContainText('自动提交 · 100%');
  await footer.getByRole('button', { name: '自动提交 · 100%' }).click();
  const toggle = page.getByRole('switch', { name: '自动提交独立作业' });
  await expect(toggle).toBeInViewport();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.getByRole('button', { name: '保存并应用' }).click();
  await openTab(page, '日志');
  await expect(footer).toContainText('手动提交');
});
