import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Snapshot, Row, Tab } from '../core/progress.ts';
import { Icon } from './icons.tsx';

interface ActivityProps extends Snapshot {
  pageTitle: string;
  newLayout?: string;
  open: (tab: Tab) => void;
  clear: () => void;
  retry: () => void;
  enabled: boolean;
}

export function Activity({
  logs,
  rows,
  pageTitle,
  newLayout,
  open,
  clear,
  retry,
  enabled,
}: ActivityProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const filled = rows.filter((row) => row.status === 'filled').length;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [logs]);
  return (
    <>
      <div class="summary">
        <strong>{pageTitle}</strong>
        <span>
          {!enabled ? '已暂停' : rows.length ? `已填 ${filled} / ${rows.length}` : '运行中'}
        </span>
      </div>
      {rows.length > 0 && <progress value={filled} max={rows.length} aria-label="已填入题目" />}
      <div
        ref={scroller}
        class="scroll timeline"
        role="log"
        aria-label="运行日志"
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 25;
        }}
      >
        {logs.length === 0 && <div class="empty">日志已清空，新动态会显示在这里。</div>}
        {logs.map((item) => (
          <div class={`entry ${item.level}`} key={item.id}>
            <Icon name={item.level === 'success' ? 'check' : item.level} />
            <time>{item.time}</time>
            <div>
              {item.message}
              {item.action && (
                <button class="link" onClick={() => open(item.action!)}>
                  {item.action === 'settings' ? '配置模型' : '查看答题'}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <footer>
        <button class="plain" onClick={clear} disabled={!logs.length}>
          清空日志
        </button>
        {newLayout && (
          <a class="link" href={newLayout}>
            新版章节
          </a>
        )}
        <button class="secondary" onClick={retry} disabled={!enabled}>
          <Icon name="reload" />
          重新检查
        </button>
      </footer>
    </>
  );
}

const statuses: Record<Row['status'], string> = {
  waiting: '等待中',
  asking: '查询中',
  filled: '已填入',
  review: '待核对',
  failed: '未填入',
  stopped: '已停止',
};

export function Answers({ rows }: { rows: Row[] }) {
  const [filter, setFilter] = useState(false);
  if (!rows.length)
    return (
      <div class="empty">
        <Icon name="book" />
        识别到题目后，可在这里查看填入结果。
      </div>
    );
  const failed = (row: Row) => ['failed', 'review', 'stopped'].includes(row.status);
  const count = rows.filter(failed).length;
  const filled = rows.filter((row) => row.status === 'filled').length;
  return (
    <>
      <div class="summary">
        <strong>
          已填入 {filled} / {rows.length} 题
        </strong>
        <label class="filter">
          <input
            type="checkbox"
            checked={filter}
            onChange={(e) => setFilter(e.currentTarget.checked)}
          />
          只看需核对（{count}）
        </label>
      </div>
      <div class="scroll results">
        {filter && !count && <div class="empty">当前没有需要核对的题目。</div>}
        {rows.map((row, index) =>
          filter && !failed(row) ? null : (
            <article class="result" key={index}>
              <span class="number">{index + 1}</span>
              <div>
                <p class="question">{row.title}</p>
                {row.result && <p class="answer">{row.result}</p>}
              </div>
              <span class={`state ${row.status}`}>{statuses[row.status]}</span>
            </article>
          ),
        )}
      </div>
      <footer class="note">填入率仅统计页面已确认的操作，请自行核对答案。</footer>
    </>
  );
}
