import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  defaults,
  loadConfig,
  saveEnabled,
  savePanel,
  saveSettings,
  type PanelState,
  type Settings,
} from '../core/config.ts';
import { request, storage } from '../core/gm.ts';
import { Progress, initialSnapshot, type Tab } from '../core/progress.ts';
import { pages, type Page } from '../core/routes.ts';
import { runPage } from '../core/run.ts';
import { createModel } from '../models/client.ts';
import { Icon } from './icons.tsx';
import { Activity, Answers } from './activity.tsx';
import { SettingsPanel } from './settings.tsx';
import { usePosition } from './position.ts';

const tabs = { activity: '日志', answers: '答题', settings: '设置' };
const names = Object.keys(tabs) as Tab[];
const connectionTest = createModel(request);

function initialConfig() {
  try {
    return { ...loadConfig(storage), warning: '' };
  } catch {
    return {
      settings: defaults,
      enabled: false,
      panel: { x: null, y: null, minimized: false },
      warning: '无法读取脚本存储，请检查权限。',
    };
  }
}

export function App({ page, url }: { page: Page; url: string }) {
  const initial = useMemo(initialConfig, []);
  const [settings, setSettings] = useState<Settings>(initial.settings);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [panel, setPanel] = useState<PanelState>(initial.panel);
  const [snapshot, publish] = useState(initialSnapshot);
  const progress = useMemo(() => new Progress(publish), []);
  const [tab, open] = useState<Tab>('activity');
  const [revision, setRevision] = useState(0);
  const active = useRef<AbortController | null>(null);
  const { ref, header } = usePosition(panel, remember);
  const minimized = panel.minimized;
  const newLayout = useMemo(() => {
    const next = new URL(url);
    if (page !== 'chapter' || next.searchParams.get('mooc2') === '1') return;
    next.searchParams.set('mooc2', '1');
    return next.href;
  }, [page, url]);

  function remember(next: PanelState) {
    setPanel(next);
    try {
      savePanel(storage, next);
    } catch {
      progress.log('面板位置未能保存。', 'warning');
    }
  }

  function stop() {
    active.current?.abort();
    progress.stopPending();
  }

  function toggle() {
    stop();
    setEnabled(!enabled);
    try {
      saveEnabled(storage, !enabled);
    } catch {
      progress.log('脚本开关只在本页生效，无法写入存储。', 'warning');
    }
  }

  function apply(draft: Settings) {
    const next = saveSettings(storage, draft);
    if (JSON.stringify(settings) !== JSON.stringify(next)) {
      stop();
      setSettings(next);
      progress.log('设置已更新。', 'success');
    }
    return next;
  }

  useLayoutEffect(() => {
    if (!enabled) {
      progress.log(initial.warning || '脚本已暂停，点击标题栏的“继续”可恢复。', 'warning');
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    const current = () => !controller.signal.aborted && location.href === url;
    try {
      runPage(page, {
        settings,
        signal: controller.signal,
        progress,
        model: createModel(request),
        current,
      });
    } catch {
      progress.log('启动失败，请检查页面是否已加载。', 'error');
    }
    return () => controller.abort();
  }, [enabled, settings, revision, page, url]);

  return (
    <aside
      ref={ref}
      class={`panel ${minimized ? 'minimized' : tab}`}
      aria-label={__NAME__}
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
    >
      <header {...header}>
        <img src={__ICON__} width="26" height="26" draggable={false} alt="" />
        <h2>{__NAME__}</h2>
        <span class="version">v{__VERSION__}</span>
        <button class={enabled ? 'pause' : 'resume'} onClick={toggle}>
          <Icon name={enabled ? 'pause' : 'play'} />
          {enabled ? '暂停' : '继续'}
        </button>
        <button
          class="icon"
          title={minimized ? '展开面板' : '最小化'}
          aria-label={minimized ? '展开面板' : '最小化'}
          onClick={() => remember({ ...panel, minimized: !minimized })}
        >
          <Icon name={minimized ? 'expand' : 'minimize'} />
        </button>
      </header>
      <div class="body" hidden={minimized}>
        <nav role="tablist" aria-label="助手功能">
          {names.map((name, i) => (
            <button
              key={name}
              id={`tab-${name}`}
              role="tab"
              tabIndex={tab === name ? 0 : -1}
              aria-selected={tab === name}
              aria-controls={`view-${name}`}
              onClick={() => open(name)}
              onKeyDown={(e) => {
                const next = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 }[
                  e.key
                ];
                if (next === undefined) return;
                e.preventDefault();
                open(names[next]!);
                e.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
              }}
            >
              {tabs[name]}
              {name === 'answers' && snapshot.rows.length > 0 && (
                <span class="count">{snapshot.rows.length}</span>
              )}
            </button>
          ))}
        </nav>
        <section
          role="tabpanel"
          id="view-activity"
          aria-labelledby="tab-activity"
          hidden={tab !== 'activity'}
        >
          <Activity
            {...snapshot}
            enabled={enabled}
            pageTitle={pages[page]}
            newLayout={newLayout}
            open={open}
            clear={() => progress.clearLogs()}
            retry={() => {
              stop();
              setRevision((value) => value + 1);
            }}
          />
        </section>
        <section
          role="tabpanel"
          id="view-answers"
          aria-labelledby="tab-answers"
          hidden={tab !== 'answers'}
        >
          <Answers rows={snapshot.rows} />
        </section>
        <section
          role="tabpanel"
          id="view-settings"
          aria-labelledby="tab-settings"
          hidden={tab !== 'settings'}
        >
          <SettingsPanel
            settings={settings}
            apply={apply}
            model={connectionTest}
            enabled={enabled}
            visible={!minimized && tab === 'settings'}
          />
        </section>
      </div>
    </aside>
  );
}
