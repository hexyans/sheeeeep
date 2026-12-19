import { readFileSync } from 'node:fs';
import { test as base, expect, type Page } from '@playwright/test';
import { defaults, type Settings } from '../../src/core/config.ts';
import type { Transport } from '../../src/core/gm.ts';

export { expect };
const script = readFileSync('hexcourse.user.js', 'utf8');
export const urls = {
  work: 'https://mooc.chaoxing.com/mooc2/work/dowork?workid=1',
  course: 'https://mooc.chaoxing.com/mycourse/stu?courseid=2',
  chapter: 'https://mooc.chaoxing.com/mycourse/studentstudy?courseid=3&mooc2=1',
  exam: 'https://exam.chaoxing.com/exam-ans/exam/test',
  zhs: 'https://online.zhihuishu.com/stuExamWeb.html',
};

interface Scenario {
  url?: string;
  html?: string;
  routes?: Record<string, string>;
  answers?: (string[] | number | 'hold')[];
  settings?: Partial<Settings>;
  enabled?: boolean;
  initial?: Record<string, unknown>;
  closed?: boolean;
  noSheet?: boolean;
}

interface BrowserState {
  calls: { url: string; data?: string }[];
  aborted: number;
  saved: Record<string, unknown>;
  writes: string[];
  release: (answers: string[]) => void;
  events: string[];
  timersUnchanged: () => boolean;
}

declare global {
  interface Window {
    harness: BrowserState;
    GM_getValue: (k: string) => unknown;
    GM_setValue: (k: string, v: unknown) => void;
    GM_xmlhttpRequest: Transport;
    unsafeWindow: Window;
  }
}

export const test = base.extend<{ visit: (scenario: Scenario) => Promise<void> }>({
  visit: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await use(async (scenario) => {
      const {
        url = urls.work,
        html = '',
        routes = {},
        answers = [],
        settings = {},
        enabled = true,
        closed = false,
        noSheet = false,
      } = scenario;
      const { apiKey, ...options } = { ...defaults, apiKey: 'test-key', ...settings };
      const initial = scenario.initial ?? {
        'hexcourse:settings:v1': JSON.stringify(options),
        'hexcourse:credential:v1': JSON.stringify({ endpoint: options.endpoint, apiKey }),
        'hexcourse:enabled': enabled,
      };
      // Intercept every browser request. These are synthetic pages. The GM
      // transport below also has no path to a real model or course server.
      await page.route('**/*', (route) => {
        const target = new URL(route.request().url());
        const body = target.href === url ? html : routes[target.pathname];
        if (body === undefined) return route.abort();
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><html><body>' + body + '</body></html>',
        });
      });
      await page.addInitScript(
        ({ initial, answers, closed, noSheet }) => {
          if (window !== window.top) return;
          window.unsafeWindow = window;
          const { setInterval, setTimeout } = window;
          const call = Function.prototype.call;
          const open = XMLHttpRequest.prototype.open;
          const harness: BrowserState = {
            saved: initial,
            calls: [],
            aborted: 0,
            writes: [],
            events: [],
            release: () => {},
            timersUnchanged: () =>
              window.setInterval === setInterval &&
              window.setTimeout === setTimeout &&
              Function.prototype.call === call &&
              XMLHttpRequest.prototype.open === open,
          };
          window.harness = harness;
          window.GM_getValue = (key) => harness.saved[key];
          window.GM_setValue = (key, value) => {
            harness.saved[key] = value;
            harness.writes.push(key);
          };
          window.GM_xmlhttpRequest = (options) => {
            harness.calls.push({ url: options.url, data: options.data });
            const answer = answers.shift() ?? ['A'];
            const resolve = (values: string[]) =>
              options.onload({
                status: 200,
                responseText: JSON.stringify({
                  choices: [{ message: { content: JSON.stringify({ answers: values }) } }],
                }),
              });
            if (answer === 'hold') harness.release = resolve;
            else if (typeof answer === 'number')
              options.onload({ status: answer, responseText: '<b>should never be rendered</b>' });
            else resolve(answer);
            return {
              abort() {
                harness.aborted++;
                options.onabort();
              },
            };
          };
          if (!closed) {
            const attach = Element.prototype.attachShadow;
            Element.prototype.attachShadow = function (opts) {
              return attach.call(this, this.id === 'hexcourse-root' ? { mode: 'open' } : opts);
            };
          }
          if (noSheet)
            CSSStyleSheet.prototype.replaceSync = () => {
              throw new Error('Style sheets unavailable');
            };
        },
        { initial, answers, closed, noSheet },
      );
      await page.addInitScript({ content: script });
      await page.goto(url, { waitUntil: 'load' });
    });
    expect(errors).toEqual([]);
  },
});

export function openTab(page: Page, name: '答题' | '日志' | '设置') {
  return page.getByRole('tab', { name }).click();
}
export function events(page: Page) {
  return page.evaluate(() => window.harness.events);
}
export function calls(page: Page) {
  return page.evaluate(() => window.harness.calls);
}

export function choice(title: string, layout: 'work' | 'chapter' | 'zhs' = 'work', multi = false) {
  const [root, heading, option, inner] = {
    work: ['questionLi', `<h3>${title}</h3>`, 'answerBg', 'answer_p'],
    chapter: ['TiMu', `<div class="fontLabel">${title}</div>`, 'before-after', 'fl after'],
    zhs: [
      'examPaper_subject',
      `<div class="subject_describe"><div>${title}</div></div>`,
      'label',
      'node_detail',
    ],
  }[layout] as [string, string, string, string];
  return `<div class="${root}">${heading}${['甲', '乙', '丙']
    .map(
      (text, i) => `
    <button class="${option}" role="${multi ? 'checkbox' : 'radio'}" aria-checked="false" onclick="this.setAttribute('aria-checked', this.getAttribute('aria-checked')!=='true');top.harness.events.push('option-${i}')"><span class="${inner}">${'ABC'[i]}. ${text}</span></button>`,
    )
    .join('')}</div>`;
}

export function chapter(work: string, extra: Partial<Scenario> = {}) {
  return {
    url: urls.chapter,
    html: `<iframe id="iframe" src="/cards"></iframe>
      <button class="nextChapter" id="prevNextFocusNext" onclick="harness.events.push('next')">下一章</button>`,
    ...extra,
    routes: {
      '/cards':
        '<div class="ans-job"><i class="ans-job-icon"></i><iframe src="/api/work"></iframe></div>',
      '/api/work':
        work +
        `<script>
        window.noSubmit=()=>top.harness.events.push('draft');
        window.btnBlueSubmit=()=>top.harness.events.push('submit');
        window.submitCheckTimes=()=>{top.harness.events.push('confirm');frameElement.parentElement.classList.add('ans-job-finished')};
      </script>`,
      ...extra.routes,
    },
  };
}
