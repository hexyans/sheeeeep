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
