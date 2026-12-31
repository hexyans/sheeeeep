import { test, expect, calls, choice, events, urls } from './fixture.ts';

test('exam navigation skips hidden controls, conflicting submit labels and form submissions', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.exam,
    html:
      choice('试卷') +
      `<div class="nextDiv">
        <span aria-hidden="true"><button onclick="harness.events.push('hidden')">下一步</button></span>
        <button aria-label="交卷" onclick="harness.events.push('submit')">下一步</button>
        <form onreset="harness.events.push('reset')"><button type="reset" title="下一题">重置</button></form>
        <form onsubmit="event.preventDefault();harness.events.push('form')"><button>下一题</button></form>
        <button onclick="harness.events.push('next')">下一题</button>
      </div>`,
  });
  await expect.poll(() => events(page)).toEqual(['option-0', 'next']);
});

test('changing the question type alone invalidates a pending single-choice answer', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.exam,
    settings: { nextExam: false },
    html: choice('选择适合的项'),
    answers: ['hold', ['A', 'C']],
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.locator('.questionLi').evaluate((root) => {
    root.setAttribute('data-type', 'multiple');
    window.harness.release(['B']);
  });
  await expect.poll(() => events(page)).toEqual(['option-0', 'option-2']);
  expect((await calls(page))[1]?.data).toContain('题型：多选题');
});

test('swapping judgement labels without changing the option text refreshes the answer', async ({
  page,
  visit,
}) => {
  await visit({
    html: `<div class="questionLi"><h3>【判断题】示例</h3>
      <button class="answerBg" aria-label="对" onclick="this.ariaChecked='true'"></button>
      <button class="answerBg" aria-label="错" onclick="this.ariaChecked='true'"></button></div>`,
    answers: ['hold', ['正确']],
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.locator('.answerBg').evaluateAll(([a, b]) => {
    a!.setAttribute('aria-label', '错');
    b!.setAttribute('aria-label', '对');
    window.harness.release(['正确']);
  });
  await expect(page.getByLabel('对', { exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('错', { exact: true })).not.toHaveAttribute('aria-checked', 'true');
  expect(await calls(page)).toHaveLength(2);
});

test('WisdomTree rechecks shadow content without repeatedly querying the document', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.zhs,
    settings: { nextZhs: false },
    answers: ['hold', ['C']],
    html:
      choice('备用', 'zhs') +
      `<script>
        const title = document.querySelector('.subject_describe div');
        title.attachShadow({mode:'open'}).innerHTML='x<sup>2</sup>';
        window.scans=0;
        const query=document.querySelectorAll;
        document.querySelectorAll=function(selector){
          if(selector==='.examPaper_subject') window.scans++;
          return query.call(this, selector);
        };
      </script>`,
  });
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.evaluate(() => {
    document.querySelector('.subject_describe div')!.shadowRoot!.innerHTML = 'x<sub>2</sub>';
    window.harness.release(['A']);
  });
  await expect(page.getByRole('log')).toContainText('自动切题已关闭');
  expect(await events(page)).toEqual(['option-2']);
  expect(await calls(page)).toHaveLength(2);
  expect((await calls(page))[1]?.data).toContain('x_(2)');
  const scans = () => page.evaluate(() => Number(Reflect.get(window, 'scans')));
  const initial = await scans();
  expect(initial).toBeLessThanOrEqual(5);
  await page.waitForTimeout(1100);
  expect(await scans()).toBe(initial);
});

const workScript = `
  <script>
    window.saveWork = () => harness.events.push('draft');
    window.submitWork = () => {
      harness.events.push('submit');
      const pop = document.getElementById('confirmSubWin');
      if (pop) pop.hidden = false;
    };
  </script>`;

test('standalone work defaults to auto-submit at 100% via #popok once', async ({ page, visit }) => {
  await visit({
    url: urls.work,
    html:
      `<div id="work">${choice('独立作业')}` +
      `<div id="confirmSubWin" hidden>
        <a id="popok" onclick="harness.events.push('confirm');document.getElementById('work').innerHTML='<p>已提交</p>'">确认</a>
      </div></div>` +
      workScript,
    answers: [['B']],
  });
  await expect
    .poll(() => events(page), { timeout: 9000 })
    .toEqual(['option-1', 'submit', 'confirm']);
  await expect(page.getByRole('log')).toContainText('平台已确认作业状态');
  expect(await calls(page)).toHaveLength(1);
});

test('standalone work supports submitWork and submitForm without a modal button', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.work,
    html:
      choice('独立作业') +
      `<script>
        window.saveWork = () => harness.events.push('draft');
        window.submitWork = () => harness.events.push('submit');
        window.submitForm = () => {
          harness.events.push('confirm');
          const status = document.createElement('div');
          status.className = 'workStatus';
          status.textContent = '待批阅';
          document.body.append(status);
        };
      </script>`,
    answers: [['A']],
  });
  await expect
    .poll(() => events(page), { timeout: 9000 })
    .toEqual(['option-0', 'submit', 'confirm']);
  await expect(page.getByRole('log')).toContainText('平台已确认作业状态');
});

test('standalone work honors submitThreshold for partial submit', async ({ page, visit }) => {
  await visit({
    url: urls.work,
    settings: { submitThreshold: 50 },
    html:
      choice('第一题') +
      choice('第二题') +
      `<div id="confirmSubWin" hidden>
        <a id="popok" onclick="harness.events.push('confirm');document.body.innerHTML='<p>提交成功</p>'">确定</a>
      </div>` +
      workScript,
    answers: [['A'], []],
  });
  await expect
    .poll(() => events(page), { timeout: 9000 })
    .toEqual(['option-0', 'submit', 'confirm']);
});

test('standalone work saves a draft when fill is below submitThreshold', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.work,
    settings: { submitThreshold: 60 },
    html: choice('第一题') + choice('第二题') + workScript,
    answers: [['A'], []],
  });
  await expect(page.getByRole('log')).toContainText('填入率未达 60%');
  await expect(page.getByRole('log')).toContainText('已请求平台暂存');
  expect(await events(page)).toEqual(['option-0', 'draft']);
});

test('standalone work with autoSubmitWork disabled saves a draft instead of submitting', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.work,
    settings: { autoSubmitWork: false },
    html: choice('独立作业') + workScript,
    answers: [['A']],
  });
  await expect(page.getByRole('log')).toContainText('自动提交已关闭');
  await expect(page.getByRole('log')).toContainText('已请求平台暂存');
  expect(await events(page)).toEqual(['option-0', 'draft']);
});

test('standalone work blocks auto-submit on rate limit even at zero threshold', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.work,
    settings: { submitThreshold: 0 },
    html:
      choice('第一题') +
      choice('第二题') +
      `<div id="confirmSubWin" hidden><a id="popok" onclick="harness.events.push('confirm')">确认</a></div>` +
      workScript,
    answers: [['A'], 429, ['B']],
  });
  await expect(page.getByRole('log')).toContainText('模型请求异常');
  await expect(page.getByRole('log')).toContainText('已请求平台暂存');
  expect(await events(page)).toEqual(['option-0', 'draft']);
});

test('standalone work blocks auto-submit on malformed answer response', async ({ page, visit }) => {
  await visit({
    url: urls.work,
    settings: { submitThreshold: 50 },
    html: choice('第一题') + choice('第二题') + workScript,
    answers: [['A'], ['']],
  });
  await expect(page.getByRole('log')).toContainText('模型请求异常');
  expect(await events(page)).toEqual(['option-0', 'draft']);
});

test('standalone work blocks auto-submit on failed image download', async ({ page, visit }) => {
  await visit({
    url: urls.work,
    settings: { submitThreshold: 50 },
    html: choice('第一题') + choice('图示<img data-src="/diagram.png">') + workScript,
    answers: [['A'], 503],
  });
  await expect(page.getByRole('log')).toContainText('模型请求异常');
  expect(await events(page)).toEqual(['option-0', 'draft']);
});

test('standalone work cancels submit and saves draft when answers change before submit', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.work,
    settings: { submitThreshold: 50 },
    html:
      choice('第一题') +
      choice('第二题') +
      `<div id="confirmSubWin" hidden><a id="popok" onclick="harness.events.push('confirm')">确认</a></div>` +
      workScript,
    answers: [['A'], ['B']],
  });
  await expect(page.getByRole('log')).toContainText('准备提交');
  await page
    .locator('.answerBg')
    .first()
    .evaluate((el) => el.setAttribute('aria-checked', 'false'));
  await expect(page.getByRole('log')).toContainText('已取消本次提交');
  expect(await events(page)).toEqual(['option-0', 'option-1', 'draft']);
});

test('standalone work stops without confirming when answers change during confirmation', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.work,
    html:
      choice('独立作业') +
      `<div id="confirmSubWin" hidden><a id="popok" onclick="harness.events.push('confirm')">确认</a></div>
      <script>
        window.saveWork = () => harness.events.push('draft');
        window.submitWork = () => {
          harness.events.push('submit');
          document.getElementById('confirmSubWin').hidden = false;
          document.querySelector('.answerBg').setAttribute('aria-checked', 'false');
        };
      </script>`,
    answers: [['A']],
  });
  await expect(page.getByRole('log')).toContainText('确认前填写结果已变化');
  expect(await events(page)).toEqual(['option-0', 'submit']);
});

test('unacknowledged standalone work submit cannot be repeated on retry', async ({
  page,
  visit,
}) => {
  await visit({
    url: urls.work,
    html:
      choice('独立作业') +
      `<div id="confirmSubWin" hidden><a id="popok" onclick="harness.events.push('confirm')">确认</a></div>` +
      workScript,
    answers: [['A']],
  });
  await expect(page.getByRole('log')).toContainText('尚未收到平台确认', { timeout: 13500 });
  await page.getByRole('button', { name: '重新检查' }).click();
  await expect(page.getByRole('log')).toContainText('本页已请求提交');
  expect(await events(page)).toEqual(['option-0', 'submit', 'confirm']);
  expect(await calls(page)).toHaveLength(1);
});
