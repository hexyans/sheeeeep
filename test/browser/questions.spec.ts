import { test, expect, calls, choice, events, openTab, urls } from './fixture.ts';

test('parses full headings, symbols and multiple-choice answers, verifies before counting', async ({
  page,
  visit,
}) => {
  const html =
    choice('【单选题】H<sub>2</sub>O 与 x<sup>2</sup>') +
    choice('【多选题】请选两项', 'work', true) +
    `<div class="questionLi"><h3><span class="colorShallow">判断题</span>示例</h3>
      <button class="answerBg" aria-label="错选择" onclick="this.ariaChecked='true'"></button>
      <button class="answerBg" aria-label="对选择" onclick="this.ariaChecked='true'"></button></div>`;
  await visit({ html, answers: [['B'], ['A', 'C'], ['错误']] });
  await openTab(page, '答题');
  await expect(page.locator('.result .filled')).toHaveCount(3);
  await expect(page.locator('.question').first()).toHaveText('H_(2)O 与 x^(2)');
  await expect(page.getByLabel('错选择')).toHaveAttribute('aria-checked', 'true');
  expect(await events(page)).toEqual(['option-1', 'option-0', 'option-2']);
  const prompts = (await calls(page)).map((req) => JSON.parse(req.data!).messages[1].content);
  expect(prompts[0]).toContain('A. 甲');
  expect(prompts[1]).toContain('多选题');
  expect(prompts[2]).toContain('判断题');
  expect(await page.evaluate(() => window.harness.timersUnchanged())).toBeTruthy();
});

test('fills blanks in DOM order, dispatches input events, and treats model markup as text', async ({
  page,
  visit,
}) => {
  const payload = '<img src=x onerror="top.harness.events.push(123)">';
  await visit({
    html: `
    <div class="questionLi"><h3>【填空题】示例</h3>
      <textarea oninput="harness.events.push(this.value)"></textarea><input type="text" onchange="harness.events.push(this.value)"></div>
    <div class="questionLi"><h3>【简答题】内容 &lt;script&gt;</h3><div contenteditable="true"></div></div>
    <div class="questionLi"><h3>【简答题】编辑器</h3><textarea name="edit"></textarea></div>
    <script>window.UE={getEditor:()=>({setContent:s=>{harness.events.push(s);document.querySelector('[name=edit]').value=s.replaceAll('&lt;','<').replaceAll('&gt;','>')},getContentTxt:()=>document.querySelector('[name=edit]').value})}</script>`,
    answers: [['第一', '第二'], [payload], [payload]],
  });
  await openTab(page, '答题');
  await expect(page.locator('.result .filled')).toHaveCount(3);
  expect(await events(page)).toEqual([
    '第一',
    '第二',
    payload.replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
  ]);
  await expect(page.locator('[contenteditable=true]')).toHaveText(payload);
  await expect(page.locator('.result img, .result script, [contenteditable] img')).toHaveCount(0);
});

test('does not toggle a matching answer or overwrite another selected value', async ({
  visit,
  page,
}) => {
  const preset = choice('已作答').replace('aria-checked="false"', 'aria-checked="true"');
  await visit({
    html:
      preset + preset + `<div class="questionLi"><h3>简答</h3><textarea>已填写</textarea></div>`,
    answers: [['A'], ['C'], ['其他']],
  });
  await openTab(page, '答题');
  await expect(page.locator('.result .review')).toHaveCount(2);
  await expect(page.locator('.result .filled')).toHaveCount(1);
  expect(await events(page)).toEqual([]);
  await expect(page.locator('.questionLi textarea')).toHaveValue('已填写');
  await page.getByLabel('只看需核对').check();
  await expect(page.locator('.result')).toHaveCount(2);
});

test('pause aborts an in-flight request and a late result never clicks', async ({
  page,
  visit,
}) => {
  await visit({ html: choice('正在请求'), answers: ['hold', ['B']] });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.getByRole('button', { name: '暂停' }).click();
  await page.evaluate(() => window.harness.release(['C']));
  expect(await page.evaluate(() => window.harness.aborted)).toBe(1);
  await openTab(page, '答题');
  await expect(page.locator('.state')).toHaveText('已停止');
  expect(await events(page)).toEqual([]);
  await page.getByRole('button', { name: '继续' }).click();
  await expect(page.locator('.filled')).toHaveCount(1);
  expect(await events(page)).toEqual(['option-1']);
});

test('reusing the same DOM node for the next exam question rejects the old response', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.exam,
    html: choice('第一题'),
    answers: ['hold', ['B']],
    settings: { nextExam: false },
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.evaluate(() => {
    document.querySelector('h3')!.textContent = '第二题';
    window.harness.release(['C']);
  });
  await expect.poll(() => events(page)).toEqual(['option-1']);
  await openTab(page, '答题');
  await expect(page.locator('.question').last()).toHaveText('第二题');
  await expect(page.locator('.state').first()).toHaveText('已停止');
});

test('skip uncertain answers and do not navigate or display raw server errors', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.exam,
    html:
      choice('例题') + '<div class="nextDiv"><a onclick="harness.events.push(1)">下一步</a></div>',
    answers: [401],
  });
  await expect(page.getByRole('log')).toContainText('暂停切题');
  await openTab(page, '答题');
  await expect(page.locator('.failed')).toHaveCount(1);
  await expect(page.locator('.answer')).toContainText('401');
  await expect(page.locator('aside')).not.toContainText('should never be rendered');
  expect(await events(page)).toEqual([]);
});

test('exam advances once only after a confirmed selection, never clicks final submission', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.exam,
    html:
      choice('例题') +
      `
    <div class="nextDiv"><a onclick="harness.events.push('submit')">提交试卷</a>
    <a onclick="harness.events.push('next')">下一步</a></div>`,
  });
  await expect.poll(() => events(page)).toEqual(['option-0', 'next']);
});

for (const nextZhs of [true, false]) {
  test(`detects late WisdomTree questions and honors auto-next ${nextZhs}`, async ({
    page,
    visit,
  }) => {
    await visit({
      url: urls.zhs,
      settings: { nextZhs },
      answers: [['C']],
      html: `<div class="switch-btn-box">
      <button onclick="harness.events.push('prev')">上一题</button>
      <button onclick="harness.events.push('next')">下一题</button>
      <button onclick="harness.events.push('submit')">交卷</button></div>`,
    });
    await expect(page.getByRole('log')).toContainText('等待题目');
    await page.evaluate(
      (html) => {
        document.body.insertAdjacentHTML('afterbegin', html);
        const title = document.querySelector('.subject_describe div')!;
        title.attachShadow({ mode: 'open' }).textContent = '智慧树题干';
      },
      choice('备用题干', 'zhs'),
    );
    if (nextZhs) await expect.poll(() => events(page)).toEqual(['option-2', 'next']);
    else {
      await expect(page.getByRole('log')).toContainText('自动切题已关闭');
      expect(await events(page)).toEqual(['option-2']);
    }
    expect((await calls(page))[0]?.data).toContain('智慧树题干');
    expect(await page.evaluate(() => window.harness.timersUnchanged())).toBe(true);
  });
}

test('image prompts include only referenced question pictures in document order', async ({
  page,
  visit,
}) => {
  const image =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  await visit({
    html: choice(`例题<img src="${image}"><img src="${image}">`) + `<img src="/not-question.png">`,
  });
  await expect.poll(() => events(page)).toEqual(['option-0']);
  const content = JSON.parse((await calls(page))[0]!.data!).messages[1].content;
  expect(content).toHaveLength(2);
  expect(content[0].text).toContain('[图片1][图片1]');
  expect(content[1].image_url.url).toBe(image);
});

test('no model key does not make any request or change answers', async ({ page, visit }) => {
  await visit({ url: urls.work, html: choice('例题'), settings: { apiKey: '' } });
  await expect(page.getByRole('log')).toContainText('填写 API Key');
  await page.getByRole('button', { name: '配置模型' }).click();
  await expect(page.getByLabel('API Key')).toHaveValue('');
  expect(await calls(page)).toEqual([]);
  expect(await events(page)).toEqual([]);
});
