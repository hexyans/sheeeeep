import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { LogEntry } from '../core/progress.ts';
import { Button, EmptyState, Icon, IconButton } from './components.tsx';
import { Overview, type OverviewProps } from './overview.tsx';

interface ActivityProps extends OverviewProps {
  logs: LogEntry[];
  visible: boolean;
  autoAnswer: boolean;
  autoSubmit: boolean;
  autoSubmitWork: boolean;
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
            <IconButton
              class="log-action"
              icon="arrow"
              label="检查模型设置"
              onClick={() => open('settings', '模型')}
            />
          )}
        </div>
      )),
    [visible, entries, open],
  );
  if (!visible) return null;
  const section = props.page === 'chapter' && props.autoAnswer ? '章节' : '答题';
  const autoSubmitEnabled = props.page === 'chapter' ? props.autoSubmit : props.autoSubmitWork;
  return (
    <>
      <Overview {...props} />
      <div class="toolbar">
        <h3>运行日志</h3>
        <Button
          icon="filter"
          aria-pressed={alerts}
          onClick={() => {
            setAlerts(!alerts);
            setFollow(true);
          }}
        >
          只看提醒{notices.length ? '（' + notices.length + '）' : ''}
        </Button>
        <IconButton
          icon="trash"
          label="清空日志"
          disabled={!logs.length}
          onClick={() => {
            clear();
            setFollow(true);
            setAlerts(false);
          }}
        />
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
            <EmptyState icon="activity" title={alerts ? '暂时没有提醒' : '日志已清空'}>
              {!alerts && <p>新动态会显示在这里。</p>}
            </EmptyState>
          )}
          {lines}
        </div>
        {!follow && (
          <Button variant="secondary" class="go-latest" icon="down" onClick={() => setFollow(true)}>
            回到最新
          </Button>
        )}
      </div>
      <footer>
        {newLayout ? (
          <a class="link" href={newLayout}>
            新版章节
            <Icon name="arrow" />
          </a>
        ) : props.page === 'chapter' ||
          props.page === 'work' ||
          (props.page === 'course' && !props.autoAnswer) ? (
          <Button
            class="mode-label"
            icon="shield"
            endIcon="arrow"
            title={'查看' + section + '设置'}
            onClick={() => open('settings', section)}
          >
            {!props.autoAnswer
              ? '自动答题已关闭'
              : autoSubmitEnabled
                ? '自动提交 · ' + props.threshold + '%'
                : '手动提交'}
          </Button>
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
        <Button variant="primary" icon="reload" onClick={retry} disabled={!enabled}>
          重新检查
        </Button>
      </footer>
    </>
  );
}
