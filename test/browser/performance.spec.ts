import type { Page } from '@playwright/test';
import { test, expect, choice, urls, calls, events } from './fixture.ts';

async function freeze(page: Page) {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
}

for (const size of [150, 500, 1000]) {
  test(`WisdomTree reads only changed questions out of ${size}`, async ({ page, visit }) => {
    await freeze(page);
    await visit({
      url: urls.zhs,
      html:
        '<span id="clock"></span>' +
        Array.from(
          { length: size },
          (_, i) =>
            `<div class="examPaper_subject"><div class="subject_describe">题目 ${i}</div>
          <button class="label">甲</button><button class="label">乙</button>
          <button class="label">丙</button></div>`,
        ).join(''),
      settings: { apiKey: '' },
    });
    await page.clock.runFor(1000);
    await expect(page.getByRole('log')).toContainText('已确认填入 0 / ' + size);
    await page.evaluate(() => {
      // Count actual per-question parses, even if document queries are cached.
      const counts = { reads: 0, scans: 0, ticks: 0 };
      Reflect.set(window, 'counts', counts);
      for (const root of document.querySelectorAll('.examPaper_subject')) {
        const query = root.querySelectorAll;
        root.querySelectorAll = function (this: Element, selector: string) {
          if (selector === '.label') counts.reads++;
          return query.call(this, selector);
        } as typeof query;
      }
      const query = document.querySelectorAll;
      document.querySelectorAll = function (this: Document, selector: string) {
        if (selector === '.examPaper_subject') counts.scans++;
        return query.call(this, selector);
      } as typeof query;
      const clock = document.getElementById('clock')!;
      const timer = setInterval(() => {
        clock.textContent = String(++counts.ticks);
        clock.className = 'tick-' + counts.ticks;
        if (counts.ticks === 30) clearInterval(timer);
      }, 500);
    });
    const measure = () => page.evaluate(() => Reflect.get(window, 'counts'));
    await page.clock.runFor(15000);
    const idle = await measure();
    // Changing a presentation class invalidates one description. It should
    // not trigger another round of answering or parsing of the other items.
    await page.evaluate(() => document.querySelector('.label')!.classList.add('active'));
    await page.clock.runFor(500);
    const changed = await measure();
    console.log(`${size} WisdomTree questions:`, JSON.stringify({ idle, changed }));
    expect(idle).toEqual({ reads: 0, scans: 0, ticks: 30 });
    expect(changed).toEqual({ reads: 1, scans: 0, ticks: 30 });
    await expect(page.locator('.result')).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
  });
}

test('pause, resume and route changes release requests, observers and detached DOM', async ({
  page,
  visit,
}) => {
  const extended = process.env.TEST_LONG_RUN === '1';
  const cycles = extended ? 200 : 20;
  const hours = extended ? 24 : 1;
  test.setTimeout(extended ? 120000 : 45000);
  await freeze(page);
  await visit({
    url: urls.zhs,
    settings: { nextZhs: false },
    answers: Array(2 * cycles + 1).fill('hold'),
    html:
      choice('切换测试', 'zhs') +
      `<script>
      // Track registrations in the fixture's world, including shadow observers.
      const detached = [];
      const intervals = new Set();
      const observers = new Set();
      const { setInterval: start, clearInterval: stop } = window;
      window.setInterval = (...args) => {
        const id = start(...args);
        intervals.add(id);
        return id;
      };
      window.clearInterval = id => { intervals.delete(id); stop(id) };
      window.MutationObserver = class extends MutationObserver {
        observe(...args) { super.observe(...args); observers.add(this) }
        disconnect() { observers.delete(this); super.disconnect() }
      };
      window.stats = () => ({
        intervals: intervals.size, observers: observers.size,
        requests: harness.calls.length, aborted: harness.aborted,
      });
      window.retained = () => detached.filter(ref => ref.deref()).length;
      window.replaceQuestion = () => {
        const root = document.querySelector('.examPaper_subject');
        detached.push(new WeakRef(root), new WeakRef(document.getElementById('sheeeeep-root')));
        const next = root.cloneNode(true);
        next.querySelector('.subject_describe').attachShadow({mode: 'open'}).textContent = '新题';
        root.replaceWith(next);
      };
      document.querySelector('.subject_describe').attachShadow({mode: 'open'}).textContent = '原题';
    </script>`,
  });
  const stats = () => page.evaluate(() => Reflect.get(window, 'stats')());
  const click = (selector: string) =>
    page.evaluate((name) => {
      document
        .getElementById('sheeeeep-root')!
        .shadowRoot!.querySelector<HTMLButtonElement>(name)!
        .click();
    }, selector);
  await page.clock.runFor(400);
  const active = await stats();
  expect(active.requests).toBe(1);
  expect(active.observers).toBeGreaterThan(0);
  for (let i = 0; i < cycles; i++) {
    await click('.pause');
    expect(await stats()).toEqual({
      intervals: 1,
      observers: 0,
      requests: i * 2 + 1,
      aborted: i * 2 + 1,
    });
    await click('.resume');
    await page.clock.runFor(400);
    await page.evaluate((index) => {
      Reflect.get(window, 'replaceQuestion')();
      history.replaceState({}, '', '?round=' + index);
      dispatchEvent(new PopStateEvent('popstate'));
      window.harness.release(['A']);
    }, i);
    await page.clock.runFor(400);
    expect(await stats()).toEqual({ ...active, requests: i * 2 + 3, aborted: i * 2 + 2 });
  }
  expect(await events(page)).toEqual([]);
  await page.evaluate(() => window.harness.release(['B']));
  await page.clock.runFor(1000);
  await expect(page.getByRole('log')).toContainText('已确认填入 1 / 1');
  const settled = await stats();
  expect(settled).toEqual({ ...active, requests: cycles * 2 + 1, aborted: cycles * 2 });
  await page.clock.runFor(hours * 60 * 60 * 1000);
  expect(await stats()).toEqual(settled);
  expect(await events(page)).toEqual(['option-1']);
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide')));
  expect(await stats()).toEqual({ ...settled, intervals: 0, observers: 0 });
  await expect
    .poll(async () => {
      await page.requestGC();
      return page.evaluate(() => Reflect.get(window, 'retained')());
    })
    .toBe(0);
  console.log(
    `${cycles} cycles, ${hours} simulated hours, ${settled.aborted} cancelled requests, no retained nodes`,
  );
});
