import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  defaults,
  loadConfig,
  loadTheme,
  saveTheme,
  type Theme,
  saveEnabled,
  savePanel,
  type PanelState,
  type Settings,
} from '../core/config.ts';
import { request, storage, persist } from '../core/runtime.ts';
import { Progress, initialSnapshot } from '../core/progress.ts';
import { type Page } from '../core/routes.ts';
import { runPage } from '../core/run.ts';
import { createModel } from '../models/client.ts';
import { usePosition } from './position.ts';

const connectionTest = createModel(request);

function initialConfig() {
  try {
    return { ...loadConfig(storage), theme: loadTheme(storage), warning: '' };
  } catch {
    return {
      settings: defaults,
      theme: 'auto' as Theme,
      enabled: false,
      panel: { x: null, y: null, minimized: false },
      warning: '无法读取脚本存储，请检查权限。',
    };
  }
}

export function useSession(page: Page, url: string) {
  const initial = useMemo(initialConfig, []);
  const [settings, setSettings] = useState<Settings>(initial.settings);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [panel, setPanel] = useState<PanelState>(initial.panel);
  const [snapshot, publish] = useState(initialSnapshot);
  const progress = useMemo(() => new Progress(publish), []);
  const [theme, setTheme] = useState<Theme>(initial.theme);
  const dark = useMemo(() => window.matchMedia('(prefers-color-scheme: dark)'), []);
  const [systemDark, setSystemDark] = useState(dark.matches);
  useLayoutEffect(() => {
    const update = () => setSystemDark(dark.matches);
    dark.addEventListener('change', update);
    return () => dark.removeEventListener('change', update);
  }, [dark]);
  const resolvedTheme = theme === 'auto' ? (systemDark ? 'dark' : 'light') : theme;
  async function changeTheme(next: Theme) {
    setTheme(next);
    try {
      await saveTheme(storage, next);
    } catch {
      progress.log('外观只在本页生效，无法写入存储。', 'warning');
    }
  }
  const [revision, setRevision] = useState(0);
  const previousSettings = useRef<Settings | null>(null);
  const active = useRef<AbortController | null>(null);
  const [peek, setPeek] = useState<PanelState | null>(null);
  const minimized = (peek ?? panel).minimized;
  const { ref, header, moveWithKey, reset } = usePosition(peek ?? panel, peek ? setPeek : remember);
  const locate = useCallback(
    (index: number) => {
      const y = progress.locate(index);
      if (y === null) return false;
      // On a phone, leave the original question visible without changing the saved layout.
      if (window.innerWidth < 640)
        setPeek({ x: null, y: y < 70 ? window.innerHeight : 0, minimized: true });
      return true;
    },
    [progress],
  );
  const newLayout = useMemo(() => {
    const next = new URL(url);
    if (page !== 'chapter' || next.searchParams.get('mooc2') === '1') return;
    next.searchParams.set('mooc2', '1');
    return next.href;
  }, [page, url]);

  async function remember(next: PanelState) {
    setPanel(next);
    try {
      await savePanel(storage, next);
    } catch {
      progress.log('面板位置未能保存。', 'warning');
    }
  }

  function stop() {
    active.current?.abort();
    active.current = null;
    progress.stopPending();
  }

  async function toggle() {
    stop();
    setEnabled(!enabled);
    try {
      await saveEnabled(storage, !enabled);
    } catch {
      progress.log('脚本开关只在本页生效，无法写入存储。', 'warning');
    }
  }

  async function apply(draft: Settings) {
    const next = await persist(draft);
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
    const current = () =>
      !controller.signal.aborted && location.href === url && ref.current?.isConnected === true;
    try {
      runPage(
        page,
        { settings, signal: controller.signal, progress, model: createModel(request), current },
        previousSettings.current,
      );
      previousSettings.current = settings;
    } catch {
      stop();
      progress.log('启动失败，请检查页面是否已加载。', 'error');
    }
    return () => {
      controller.abort();
      if (active.current === controller) active.current = null;
    };
  }, [enabled, settings, revision, page, url]);

  function retry() {
    if (!enabled) return;
    stop();
    setRevision((value) => value + 1);
  }

  return {
    ref,
    header,
    moveWithKey,
    reset,
    minimized,
    enabled,
    settings,
    progress,
    totals: snapshot.totals,
    snapshot,
    newLayout,
    resolvedTheme,
    theme,
    changeTheme,
    toggle,
    locate,
    minimize: () => (peek ? setPeek(null) : remember({ ...panel, minimized: !minimized })),
    retry,
    apply,
    connectionTest,
  };
}
