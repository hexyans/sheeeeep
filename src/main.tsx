import { prepareStorage } from './core/runtime.ts';
import { render } from 'preact';
import { identifyPage } from './core/routes.ts';
import { App } from './ui/app.tsx';
const css = __STYLE__;

function start() {
  if (window.top !== window.self) return;
  const id = `${__NAME__}-root`;
  if (document.getElementById(id)) return;
  let activeUrl = '';
  let host: HTMLElement | undefined;
  let container: HTMLElement | undefined;

  function unmount() {
    if (container) render(null, container);
    host?.remove();
    host = container = undefined;
    activeUrl = '';
  }
  function refresh() {
    if (activeUrl === location.href && (!host || host.isConnected)) return;
    unmount();
    // A route transition may temporarily remove the body. Retry on the next tick.
    if (!document.body) return;
    activeUrl = location.href;
    const page = identifyPage(new URL(activeUrl));
    // Two injections can both start on a route that doesn't mount a panel.
    if (!page || document.getElementById(id)) return;
    host = document.createElement('div');
    host.id = id;
    const shadow = host.attachShadow({ mode: 'closed' });
    container = document.createElement('div');
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      shadow.adoptedStyleSheets = [sheet];
    } catch {
      const style = document.createElement('style');
      style.textContent = css;
      shadow.append(style);
    }
    shadow.append(container);
    document.body.append(host);
    render(<App page={page} url={activeUrl} />, container);
  }
  let timer: ReturnType<typeof setInterval> | undefined;
  function resume() {
    refresh();
    timer ??= setInterval(refresh, 1000);
  }
  window.addEventListener('pagehide', () => {
    clearInterval(timer);
    timer = undefined;
    unmount();
  });
  window.addEventListener('pageshow', resume);
  window.addEventListener('popstate', refresh);
  window.addEventListener('hashchange', refresh);
  resume();
}

if (prepareStorage) void prepareStorage().then(start);
else if (document.readyState === 'loading')
  document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
