import { Component } from 'preact';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { needsReview, type Row, type Snapshot, type Totals } from '../core/progress.ts';
import {
  Button,
  Checkbox,
  EmptyState,
  IconButton,
  ProgressBar,
  SearchField,
} from './components.tsx';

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
        <IconButton
          class="locate"
          icon="locate"
          label={'定位第 ' + (index + 1) + ' 题'}
          title="定位原题"
          onClick={() => onLocate(index)}
        />
      </article>
    );
  }
}

interface ChunkProps {
  rows: readonly Row[];
  first: number;
  matches: number[];
  onLocate: (index: number) => void;
}

class AnswerChunk extends Component<ChunkProps> {
  shouldComponentUpdate(next: ChunkProps) {
    return (
      next.rows !== this.props.rows ||
      next.first !== this.props.first ||
      next.matches !== this.props.matches ||
      next.onLocate !== this.props.onLocate
    );
  }
  render({ rows, first, matches, onLocate }: ChunkProps) {
    return matches.map((i) => (
      <AnswerLine key={i} row={rows[i]!} index={first + i} onLocate={onLocate} />
    ));
  }
}

interface AnswersProps {
  chunks: Snapshot['chunks'];
  totals: Totals;
  visible: boolean;
  enabled: boolean;
  locate: (index: number) => boolean;
  retry: () => void;
}

export function Answers({ chunks, totals, visible, enabled, locate, retry }: AnswersProps) {
  const [review, setReview] = useState(false);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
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
    if (!totals.total) {
      setQuery('');
      setReview(false);
      y.current = 0;
      setNotice('');
    }
  }, [totals.total]);
  useLayoutEffect(() => {
    if (visible && scroll.current) scroll.current.scrollTop = y.current;
  }, [visible]);
  useLayoutEffect(() => {
    y.current = 0;
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [query, review]);
  const term = query.trim().toLocaleLowerCase();
  // Only refilter a changed chunk. Clearing the query discards the previous index.
  const matchesFor = useMemo(() => {
    const cache = new WeakMap<readonly Row[], number[]>();
    return (rows: readonly Row[]) => {
      const cached = cache.get(rows);
      if (cached) return cached;
      const matches: number[] = [];
      rows.forEach((row, i) => {
        if (review && !needsReview(row)) return;
        if (
          term &&
          !row.title.toLocaleLowerCase().includes(term) &&
          !row.result.toLocaleLowerCase().includes(term)
        )
          return;
        matches.push(i);
      });
      cache.set(rows, matches);
      return matches;
    };
  }, [review, term]);
  if (!visible) return null;
  if (!totals.total)
    return (
      <EmptyState icon="answers" title="还没有答题记录">
        <p>识别到题目后，可以在这里查看答案和填写进度。</p>
        <Button variant="secondary" icon="reload" onClick={retry} disabled={!enabled}>
          重新检查
        </Button>
      </EmptyState>
    );

  let count = 0;
  let offset = 0;
  const shown = chunks.map((rows) => {
    const first = offset;
    offset += rows.length;
    const matches = matchesFor(rows);
    count += matches.length;
    return matches.length ? (
      <AnswerChunk key={first} rows={rows} first={first} matches={matches} onLocate={locateRow} />
    ) : null;
  });
  return (
    <>
      <div class="answer-head">
        <div class="summary">
          <strong>
            已填入 <b>{totals.filled}</b>
            <span> / {totals.total} 题</span>
          </strong>
          <Checkbox
            label={`只看需核对（${totals.review}）`}
            checked={review}
            onChange={setReview}
          />
        </div>
        <ProgressBar value={totals.filled} max={totals.total} label="已填入题目" />
        <SearchField
          label="搜索题目或答案"
          value={query}
          onChange={setQuery}
          count={review || term ? count : undefined}
        />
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
        {!count && (
          <EmptyState icon="search" title={term ? '没有匹配的题目' : '当前没有需要核对的题目。'}>
            <Button
              variant="link"
              onClick={() => {
                setQuery('');
                setReview(false);
              }}
            >
              显示全部题目
            </Button>
          </EmptyState>
        )}
        {shown}
      </div>
      <footer>
        <span class="note" aria-live="polite">
          {notice || '填入率不代表正确率，请核对答案。'}
        </span>
        {totals.review > 0 && (
          <Button variant="secondary" icon="reload" onClick={retry} disabled={!enabled}>
            重新检查
          </Button>
        )}
      </footer>
    </>
  );
}
