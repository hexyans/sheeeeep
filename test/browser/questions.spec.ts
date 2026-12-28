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
  const multi = choice('多选已作答', 'work', true).replace(
    'aria-checked="false"',
    'aria-checked="true"',
  );
  await visit({
    html:
      preset +
      preset +
      multi +
      `<div class="questionLi"><h3>简答</h3><textarea>已填写</textarea></div>`,
    answers: [['A'], ['C'], ['A', 'B'], ['其他']],
  });
  await openTab(page, '答题');
  await expect(page.locator('.result .review')).toHaveCount(3);
  await expect(page.locator('.result .filled')).toHaveCount(1);
  expect(await events(page)).toEqual([]);
  await expect(page.locator('.questionLi textarea')).toHaveValue('已填写');
  await page.getByLabel('只看需核对').check();
  await expect(page.locator('.result')).toHaveCount(3);
});

test('preserves a manual selection made on a replacement control during a request', async ({
  visit,
  page,
}) => {
  await visit({
    html: `<div class="questionLi"><h3>单选题</h3>
      <label class="answerBg"><input type="radio" name="q">甲</label>
      <label class="answerBg"><input type="radio" name="q">乙</label></div>`,
    answers: ['hold'],
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page
    .locator('.answerBg')
    .last()
    .evaluate((option) => {
      const replacement = option.cloneNode(true) as Element;
      option.replaceWith(replacement);
      replacement.querySelector('input')!.checked = true;
      window.harness.release(['A']);
    });
  await openTab(page, '答题');
  await expect(page.locator('.answer')).toContainText('保留原选择');
  await expect(page.locator('input[name=q]').last()).toBeChecked();
  expect(await calls(page)).toHaveLength(1);
});

test('preserves image-only rich text and leaves unreadable editors untouched', async ({
  visit,
  page,
}) => {
  await visit({
    html: `<div class="questionLi"><h3>作图</h3>
        <div contenteditable="true"><img alt="我的图"></div></div>
      <div class="questionLi"><h3>简答</h3><textarea name="edit"></textarea></div>
      <script>window.UE={getEditor:()=>({setContent:s=>harness.events.push(s)})}</script>`,
    answers: [['作图答案'], ['简答答案']],
  });
  await openTab(page, '答题');
  await expect(page.locator('.result .review')).toHaveCount(2);
  await expect(page.getByAltText('我的图')).toHaveCount(1);
  expect(await events(page)).toEqual([]);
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

test('rechecks a question when its options appear after the heading', async ({ page, visit }) => {
  const complete = choice('异步加载');
  await visit({ html: '<div class="questionLi"><h3>异步加载</h3></div>', answers: [['B']] });
  await page.waitForTimeout(1100);
  await page.evaluate((html) => {
    const root = document.querySelector('.questionLi')!;
    root.insertAdjacentHTML(
      'beforeend',
      html.slice(html.indexOf('<button'), html.lastIndexOf('</div>')),
    );
  }, complete);
  await expect.poll(() => events(page), { timeout: 3000 }).toEqual(['option-1']);
  await openTab(page, '答题');
  await expect(page.locator('.result')).toHaveCount(1);
});

test('hidden last-step links do not block the normal exam page action', async ({ page, visit }) => {
  await visit({
    url: urls.exam,
    html:
      choice('过程题') +
      `
    <div class="nextDiv" hidden><a onclick="harness.events.push('preview')">下一步</a></div>
    <script>window.getTheNextQuestion=n=>harness.events.push('step-'+n)</script>`,
  });
  await expect.poll(() => events(page), { timeout: 3000 }).toEqual(['option-0', 'step-1']);
});

test('does not issue a model request until the title and options are usable', async ({
  page,
  visit,
}) => {
  await visit({ url: urls.zhs, html: choice('', 'zhs'), settings: { nextZhs: false } });
  await page.waitForTimeout(1000);
  expect(await calls(page)).toEqual([]);
  await page.evaluate(() => {
    document.querySelector('.subject_describe div')!.textContent = '刚刚加载';
  });
  await expect.poll(() => events(page)).toEqual(['option-0']);
  await openTab(page, '答题');
  await expect(page.locator('.result')).toHaveCount(1);
});

test('does not advance when only an exam submission control is visible', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.exam,
    html:
      choice('最后一题') +
      `
    <div class="nextDiv"><a onclick="harness.events.push('submit')">交卷</a></div>
    <script>window.getTheNextQuestion=n=>harness.events.push('step-'+n)</script>`,
  });
  await expect(page.getByRole('log')).toContainText('未找到可用的下一题');
  expect(await events(page)).toEqual(['option-0']);
});

test('retrying a page only spends another model request on unfinished questions', async ({
  page,
  visit,
}) => {
  await visit({ html: choice('第一题') + choice('第二题'), answers: [['A'], 503, ['B']] });
  await expect(page.getByRole('log')).toContainText('已确认填入 1 / 2');
  await page.getByRole('button', { name: '重新检查' }).click();
  await expect(page.getByRole('log')).toContainText('已确认填入 2 / 2');
  expect(await calls(page)).toHaveLength(3);
  expect(await events(page)).toEqual(['option-0', 'option-1']);
});

test('long assignments without credentials can show all pending issues without full-page rescans', async ({
  page,
  visit,
}) => {
  const html =
    `<script>
    window.reads = 0;
    const original = document.querySelectorAll;
    document.querySelectorAll = function(selector) {
      if (selector === '.questionLi') window.reads++;
      return original.call(this,selector);
    };
  </script>` + Array.from({ length: 150 }, (_, i) => choice('例题 ' + i)).join('');
  await visit({ html, settings: { apiKey: '' } });
  await expect(page.getByRole('log')).toContainText('已确认填入 0 / 150');
  await openTab(page, '答题');
  await expect(page.locator('.result')).toHaveCount(150);
  expect(await calls(page)).toEqual([]);
  const reads = await page.evaluate(() => Reflect.get(window, 'reads'));
  console.log('Full assignment reads for 150 items:', reads);
  expect(reads).toBeLessThan(25);
});

test('leaving an assignment route removes the panel and aborts the old model request', async ({
  page,
  visit,
}) => {
  await visit({ html: choice('切换页面'), answers: ['hold', ['B']] });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.evaluate(() => history.pushState({}, '', '/dashboard'));
  await expect(page.locator('#sheeeeep-root')).toHaveCount(0);
  await page.evaluate(() => window.harness.release(['A']));
  expect(await events(page)).toEqual([]);
  expect(await page.evaluate(() => window.harness.aborted)).toBe(1);
  await page.evaluate(() => history.back());
  await expect(page.locator('#sheeeeep-root')).toHaveCount(1);
  await expect.poll(() => events(page)).toEqual(['option-1']);
});

test('a missing font table isolates the affected row and preserves page markup', async ({
  page,
  visit,
}) => {
  const html =
    choice('带特殊字体的题').replace('<h3>', '<h3 class="font-cxsecret">') + choice('正常题');
  await visit({ html, answers: [['B']] });
  await openTab(page, '答题');
  await expect(page.locator('.failed')).toHaveCount(1);
  await expect(page.locator('.answer').first()).toContainText('字体未能加载');
  await expect(page.locator('.filled')).toHaveCount(1);
  await expect(page.locator('h3.font-cxsecret')).toHaveText('带特殊字体的题');
  expect(await events(page)).toEqual(['option-1']);
  expect(await calls(page)).toHaveLength(1);
});

test('a rejected credential stops this batch instead of repeating the same paid request', async ({
  page,
  visit,
}) => {
  await visit({
    html: choice('第一题') + choice('第二题') + choice('第三题'),
    answers: [401, ['B'], ['C']],
  });
  await expect(page.getByRole('log')).toContainText('已停止本页后续查询', { timeout: 2700 });
  await openTab(page, '答题');
  await expect(page.locator('.stopped')).toHaveCount(2);
  expect(await calls(page)).toHaveLength(1);
  expect(await events(page)).toEqual([]);
});

test('late blank controls wake up a waiting assignment without re-querying edited text', async ({
  page,
  visit,
}) => {
  await visit({
    html: '<div class="questionLi"><h3>【填空题】示例</h3></div>',
    answers: [['答案']],
  });
  await expect(page.getByRole('log')).toContainText('已确认填入 0 / 1', { timeout: 8000 });
  expect(await calls(page)).toHaveLength(0);
  await page.locator('.questionLi').evaluate((el) => el.append(document.createElement('input')));
  await expect(page.locator('.questionLi input')).toHaveValue('答案', { timeout: 2400 });
  await page.locator('.questionLi input').fill('我的答案');
  await page.waitForTimeout(1100);
  expect(await calls(page)).toHaveLength(1);
  await expect(page.locator('.questionLi input')).toHaveValue('我的答案');
});
