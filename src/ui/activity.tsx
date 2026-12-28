import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { LogEntry } from '../core/progress.ts';
import { Icon } from './icons.tsx';
import { Overview, type OverviewProps } from './overview.tsx';

interface ActivityProps extends OverviewProps {
  logs: LogEntry[];
  visible: boolean;
  autoAnswer: boolean;
  autoSubmit: boolean;
  threshold: number;
  newLayout?: string;
  clear: () => void;
  retry: () => void;
}

export function Activity(props: ActivityProps) {
  const { logs, newLayout, open, clear, retry, enabled, visible } = props;
  const [alerts, setAlerts] = useState(false);
  const [follow, setFollow] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && visible) el.scrollTop = follow ? el.scrollHeight : offset.current;
  }, [logs, visible, follow, alerts]);
  const notices = useMemo(
    () =>
      visible ? logs.filter((item) => item.level === 'warning' || item.level === 'error') : [],
    [logs, visible],
  );
  const entries = alerts ? notices : logs;
  const lines = useMemo(
    () =>
      visible &&
      entries.map((item) => (
        <div class={'entry ' + item.level} key={item.id}>
          <time>{item.time}</time>
          <div class="entry-text">{item.message}</div>
          {item.action === 'model' && (
            <button
              class="icon log-action"
              onClick={() => open('settings', '模型')}
              aria-label="检查模型设置"
              title="检查模型设置"
            >
              <Icon name="arrow" />
            </button>
          )}
        </div>
      )),
    [visible, entries, open],
  );
  if (!visible) return null;
  const section = props.autoAnswer ? '章节' : '答题';
  return (
    <>
      <Overview {...props} />
      <div class="toolbar">
        <h3>运行日志</h3>
        <button
          class="plain small"
          aria-pressed={alerts}
          onClick={() => {
            setAlerts(!alerts);
            setFollow(true);
          }}
        >
          <Icon name="filter" />
          只看提醒{notices.length ? '（' + notices.length + '）' : ''}
        </button>
        <button
          class="icon"
          title="清空日志"
          aria-label="清空日志"
          disabled={!logs.length}
          onClick={() => {
            clear();
            setFollow(true);
            setAlerts(false);
          }}
        >
          <Icon name="trash" />
        </button>
      </div>
      <div class="log-frame">
        <div
          ref={scroller}
          class="scroll timeline"
          role="log"
          aria-label="运行日志"
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            if (!el.clientHeight) return;
            offset.current = el.scrollTop;
            setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 22);
          }}
        >
          {!entries.length && (
            <div class="empty">
              <Icon name="activity" />
              {alerts ? '暂时没有提醒' : '日志已清空，新动态会显示在这里。'}
            </div>
          )}
          {lines}
        </div>
        {!follow && (
          <button class="go-latest" onClick={() => setFollow(true)}>
            <Icon name="down" />
            回到最新
          </button>
        )}
      </div>
      <footer>
        {newLayout ? (
          <a class="link" href={newLayout}>
            新版章节
            <Icon name="arrow" />
          </a>
        ) : props.page === 'chapter' || (props.page === 'course' && !props.autoAnswer) ? (
          <button
            class="mode-label"
            title={'查看' + section + '设置'}
            onClick={() => open('settings', section)}
          >
            <Icon name="shield" />
            {!props.autoAnswer
              ? '自动答题已关闭'
              : props.autoSubmit
                ? '自动提交 · ' + props.threshold + '%'
                : '手动提交'}
            <Icon name="arrow" />
          </button>
        ) : (
          <span class="mode-label">
            <Icon name={props.page === 'course' ? 'plug' : 'shield'} />
            {props.page === 'course'
              ? props.needsModel
                ? '模型未配置'
                : '模型已配置'
              : '需手动提交'}
          </span>
        )}
        <button class="primary" onClick={retry} disabled={!enabled}>
          <Icon name="reload" />
          重新检查
        </button>
      </footer>
    </>
  );
}
