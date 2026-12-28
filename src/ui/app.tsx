import { useCallback, useRef, useState } from 'preact/hooks';
import type { Theme } from '../core/config.ts';
import { pages, type Page } from '../core/routes.ts';
import { Activity } from './activity.tsx';
import { Answers } from './answers.tsx';
import { Icon } from './icons.tsx';
import { useSession } from './session.ts';
import { SettingsPanel, type SettingsSection } from './settings.tsx';

const tabs = { activity: '日志', answers: '答题', settings: '设置' };
const modes = { auto: '跟随系统', light: '浅色', dark: '深色' };
export type Tab = keyof typeof tabs;
const names = Object.keys(tabs) as Tab[];

export function App({ page, url }: { page: Page; url: string }) {
  const [tab, setTab] = useState<Tab>('activity');
  const destination = useRef<SettingsSection | null>(null);
  const open = useCallback((name: Tab, section?: SettingsSection) => {
    destination.current = section ?? null;
    setTab(name);
  }, []);
  const [dirty, setDirty] = useState(false);
  const session = useSession(page, url);
  const {
    ref,
    header,
    minimized,
    enabled,
    settings,
    progress,
    snapshot,
    totals,
    theme,
    resolvedTheme,
  } = session;
  return (
    <aside
      ref={ref}
      class={'panel ' + (minimized ? 'minimized' : tab)}
      data-fit={tab === 'activity' || (tab === 'answers' && totals.total < 4) ? '' : undefined}
      aria-label={__NAME__}
      data-theme={resolvedTheme}
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
    >
      <header {...header}>
        <button
          type="button"
          class="grip"
          aria-label="移动面板"
          title="拖动或用方向键移动，双击或按 Home 复位"
          onKeyDown={session.moveWithKey}
          onClick={(e) => {
            if (e.detail === 0) session.reset();
          }}
          onDblClick={session.reset}
        >
          <Icon name="grip" />
        </button>
        <h2>{__NAME__}</h2>
        {minimized ? (
          <span class="mini-summary">{totals.total ? totals.filled + '/' + totals.total : ''}</span>
        ) : (
          <span class="version">v{__VERSION__}</span>
        )}
        <div class="head-actions">
          {!minimized && (
            <label class="theme-control" title={'外观模式 · ' + modes[theme]}>
              <Icon name={theme === 'auto' ? 'auto' : theme === 'light' ? 'sun' : 'moon'} />
              <select
                aria-label="外观模式"
                value={theme}
                onChange={(e) => session.changeTheme(e.currentTarget.value as Theme)}
              >
                {Object.entries(modes).map(([value, title]) => (
                  <option key={value} value={value}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button class={enabled ? 'pause' : 'resume'} onClick={session.toggle}>
            <Icon name={enabled ? 'pause' : 'play'} />
            {enabled ? '暂停' : '继续'}
          </button>
          <button
            class="icon"
            title={minimized ? '展开面板' : '最小化'}
            aria-label={minimized ? '展开面板' : '最小化'}
            aria-expanded={!minimized}
            onClick={session.minimize}
          >
            <Icon name={minimized ? 'expand' : 'minimize'} />
          </button>
        </div>
      </header>
      <div class="body" hidden={minimized}>
        <nav role="tablist" aria-label="助手功能">
          {names.map((name, i) => (
            <button
              key={name}
              id={'tab-' + name}
              role="tab"
              tabIndex={tab === name ? 0 : -1}
              aria-selected={tab === name}
              aria-controls={'view-' + name}
              data-dirty={name === 'settings' && dirty ? 'true' : undefined}
              onClick={() => open(name)}
              onKeyDown={(e) => {
                const next = {
                  ArrowLeft: (i + names.length - 1) % names.length,
                  ArrowRight: (i + 1) % names.length,
                  Home: 0,
                  End: names.length - 1,
                }[e.key];
                if (next === undefined) return;
                e.preventDefault();
                open(names[next]!);
                e.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
              }}
            >
              {tabs[name]}
              {name === 'answers' && totals.total > 0 && <span class="count">{totals.total}</span>}
              {name === 'settings' && dirty && (
                <span class="dirty-dot" title="有未保存的设置" aria-label="有未保存的设置" />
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
            logs={snapshot.logs}
            stage={snapshot.stage}
            totals={totals}
            page={page}
            pageTitle={pages[page]}
            needsModel={
              settings.autoAnswer && !settings.apiKey && (page === 'course' || totals.total > 0)
            }
            autoAnswer={settings.autoAnswer}
            autoSubmit={settings.autoSubmit}
            threshold={settings.submitThreshold}
            visible={!minimized && tab === 'activity'}
            enabled={enabled}
            newLayout={session.newLayout}
            open={open}
            clear={() => progress.clearLogs()}
            retry={session.retry}
          />
        </section>
        <section
          role="tabpanel"
          id="view-answers"
          aria-labelledby="tab-answers"
          hidden={tab !== 'answers'}
        >
          <Answers
            chunks={snapshot.chunks}
            totals={totals}
            locate={session.locate}
            visible={!minimized && tab === 'answers'}
            enabled={enabled}
            retry={session.retry}
          />
        </section>
        <section
          role="tabpanel"
          id="view-settings"
          aria-labelledby="tab-settings"
          hidden={tab !== 'settings'}
        >
          <SettingsPanel
            settings={settings}
            apply={session.apply}
            model={session.connectionTest}
            destination={destination}
            onDirty={setDirty}
            enabled={enabled}
            visible={!minimized && tab === 'settings'}
          />
        </section>
      </div>
    </aside>
  );
}
