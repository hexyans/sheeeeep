import { Component } from 'preact';
import { useCallback, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { needsReview, type Row, type Totals } from '../core/progress.ts';
import { Icon } from './icons.tsx';

const statuses: Record<Row['status'], string> = {
  waiting: '等待中',
  asking: '查询中',
  filled: '已填入',
  review: '待核对',
  failed: '未填入',
  stopped: '已停止',
};

interface LineProps {
  row: Row;
  index: number;
  onLocate: (index: number) => void;
}

// A row object only changes when its own status or result changes.
class AnswerLine extends Component<LineProps> {
  shouldComponentUpdate(next: LineProps) {
    return (
      next.row !== this.props.row ||
      next.index !== this.props.index ||
      next.onLocate !== this.props.onLocate
    );
  }
  render({ row, index, onLocate }: LineProps) {
    return (
      <article class="result">
        <span class="number">{index + 1}</span>
        <div class="result-content">
          <p class="question">{row.title}</p>
          {row.result && <p class="answer">{row.result}</p>}
        </div>
        <span class={'state ' + row.status}>{statuses[row.status]}</span>
        <button
          class="icon locate"
          aria-label={'定位第 ' + (index + 1) + ' 题'}
          title="定位原题"
          onClick={() => onLocate(index)}
        >
          <Icon name="locate" />
        </button>
      </article>
    );
  }
}

interface AnswersProps {
  rows: Row[];
  totals: Totals;
  visible: boolean;
  enabled: boolean;
  locate: (index: number) => boolean;
  retry: () => void;
}

export function Answers({ rows, totals, visible, enabled, locate, retry }: AnswersProps) {
  const [review, setReview] = useState(false);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const y = useRef(0);
  const locateRow = useCallback(
    (index: number) => {
      const found = locate(index);
      setNotice(found ? '已定位第 ' + (index + 1) + ' 题' : '原题已切换或不可见，请重新检查。');
    },
    [locate],
  );
  useLayoutEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(id);
  }, [notice]);
  useLayoutEffect(() => {
    if (!rows.length) {
      setQuery('');
      setReview(false);
      y.current = 0;
      setNotice('');
    }
  }, [rows.length]);
  useLayoutEffect(() => {
    if (visible && scroll.current) scroll.current.scrollTop = y.current;
  }, [visible]);
  useLayoutEffect(() => {
    y.current = 0;
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [query, review]);
  if (!visible) return null;
  if (!rows.length)
    return (
      <div class="empty">
        <span class="empty-icon">
          <Icon name="answers" />
        </span>
        <strong>还没有答题记录</strong>
        <p>识别到题目后，可以在这里查看答案和填写进度。</p>
        <button class="secondary" onClick={retry} disabled={!enabled}>
          <Icon name="reload" />
          重新检查
        </button>
      </div>
    );

  const term = query.trim().toLocaleLowerCase();
  const shown: number[] = [];
  rows.forEach((row, i) => {
    if (review && !needsReview(row)) return;
    if (
      term &&
      !row.title.toLocaleLowerCase().includes(term) &&
      !row.result.toLocaleLowerCase().includes(term)
    )
      return;
    shown.push(i);
  });
  return (
    <>
      <div class="answer-head">
        <div class="summary">
          <strong>
            已填入 <b>{totals.filled}</b>
            <span> / {totals.total} 题</span>
          </strong>
          <label class="filter">
            <input
              type="checkbox"
              checked={review}
              onChange={(e) => setReview(e.currentTarget.checked)}
            />
            只看需核对（{totals.review}）
          </label>
        </div>
        <progress value={totals.filled} max={totals.total} aria-label="已填入题目" />
        <div class="search">
          <Icon name="search" />
          <input
            ref={search}
            type="text"
            value={query}
            aria-label="搜索题目或答案"
            placeholder="搜索题目或答案"
            onInput={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.isComposing) setQuery('');
            }}
          />
          {(review || term) && <span class="hits">{shown.length} 项</span>}
          {query && (
            <button
              class="icon"
              aria-label="清除搜索"
              onClick={() => {
                setQuery('');
                search.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          )}
        </div>
      </div>
      <div
        class="scroll results"
        ref={scroll}
        tabIndex={0}
        role="region"
        aria-label="答题明细"
        onScroll={(e) => {
          if (e.currentTarget.clientHeight) y.current = e.currentTarget.scrollTop;
        }}
      >
        {!shown.length && (
          <div class="empty">
            <Icon name="search" />
            <strong>{term ? '没有匹配的题目' : '当前没有需要核对的题目。'}</strong>
            <button
              class="link"
              onClick={() => {
                setQuery('');
                setReview(false);
              }}
            >
              显示全部题目
            </button>
          </div>
        )}
        {shown.map((index) => (
          <AnswerLine key={index} row={rows[index]!} index={index} onLocate={locateRow} />
        ))}
      </div>
      <footer>
        <span class="note" aria-live="polite">
          {notice || '填入率不代表正确率，请核对答案。'}
        </span>
        {totals.review > 0 && (
          <button class="secondary" onClick={retry} disabled={!enabled}>
            <Icon name="reload" />
            重新检查
          </button>
        )}
      </footer>
    </>
  );
}
