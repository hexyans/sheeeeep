import type { Totals, Stage } from '../core/progress.ts';
import type { Tab } from './app.tsx';
import type { Page } from '../core/routes.ts';
import { Button, ProgressBar } from './components.tsx';
import type { SettingsSection } from './settings.tsx';

export interface OverviewProps {
  stage: Stage | null;
  totals: Totals;
  page: Page;
  pageTitle: string;
  enabled: boolean;
  needsModel: boolean;
  open: (tab: Tab, section?: SettingsSection) => void;
}

function statusOf({ enabled, needsModel, totals: t, page, stage }: OverviewProps) {
  if (!enabled) return '已暂停';
  if (t.asking) return '查询第 ' + t.asking + ' 题';
  if (t.pending) return '处理中';
  if (needsModel) return '待配置模型';
  if (stage) return stage.label;
  if (t.review) return t.review + ' 题需核对';
  if (t.total) return '已全部填入';
  if (page === 'course') return '就绪';
  return page === 'chapter' ? '运行中' : '等待题目';
}

function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return String(minutes).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

export function Overview(props: OverviewProps) {
  const { pageTitle, enabled, needsModel, totals, open, page, stage } = props;
  const playback = enabled && stage?.elapsed != null && stage.duration ? stage : null;
  const tone = !enabled
    ? 'idle'
    : page === 'course' && needsModel
      ? 'setup'
      : needsModel || stage?.warning || totals.review > 0
        ? 'caution'
        : '';
  const openResults = totals.total > 0 && !needsModel;
  const hint =
    page === 'course'
      ? '进入章节后自动识别任务'
      : page === 'chapter'
        ? '正在检查章节任务'
        : '进入答题页后自动识别题目';
  return (
    <div class={tone === 'setup' ? 'overview overview-setup' : 'overview'}>
      <div class="overview-title">
        <strong>{pageTitle}</strong>
        <span class={'live ' + tone} aria-live="polite">
          {tone !== 'setup' && <span class="dot" />}
          {statusOf(props)}
        </span>
      </div>
      <div class="overview-detail">
        <span>
          {playback ? (
            <>
              {clock(playback.elapsed!)} / {clock(playback.duration!)} · {playback.hint}
            </>
          ) : totals.total > 0 ? (
            <>
              已填入 <b>{totals.filled}</b> / {totals.total} 题
            </>
          ) : !enabled ? (
            '继续后重新检查当前页面'
          ) : (
            stage?.hint || hint
          )}
        </span>
        <Button
          variant="link"
          endIcon="arrow"
          onClick={() =>
            openResults
              ? open('answers')
              : open('settings', needsModel ? '模型' : page === 'chapter' ? '章节' : undefined)
          }
        >
          {openResults ? '查看答题' : needsModel ? '配置模型' : '查看设置'}
        </Button>
      </div>
      {playback ? (
        <ProgressBar value={playback.elapsed!} max={playback.duration!} label="播放进度" />
      ) : (
        totals.total > 0 && (
          <ProgressBar value={totals.filled} max={totals.total} label="已填入题目" />
        )
      )}
    </div>
  );
}
