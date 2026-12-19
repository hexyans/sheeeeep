import { delay, UserError, waitFor } from '../core/async.ts';
import { check, type Task } from '../core/progress.ts';

export async function playMedia(
  doc: Document,
  type: 'video' | 'audio',
  task: Task,
  finished: () => boolean,
) {
  const { progress, signal, settings } = task;
  const name = type === 'video' ? '视频' : '音频';
  progress.setStage({ label: '加载' + name, hint: '等待播放器就绪' });
  progress.log(`正在加载${name}。`);
  const media = await waitFor(
    () => {
      check(task);
      if (finished()) return true as const;
      const element = doc.querySelector(type);
      return element &&
        (element.currentSrc ||
          element.getAttribute('src') ||
          element.readyState ||
          element.querySelector('source[src]'))
        ? element
        : null;
    },
    signal,
    60000,
    250,
  );
  if (media === true) return;
  if (!media) throw new UserError(`${name}加载超时，请检查播放器后重试。`);

  let owned = false;
  let playing = false;
  let ended = false;
  let blocked = false;
  let retries = 0;
  let requestedRate = settings.rate;
  let rateChanges = 0;
  let lastTime = media.currentTime;
  let lastProgress = Date.now();
  let nextPlay = 0;
  const onEnd = () => {
    ended = true;
  };
  const onPause = () => {
    nextPlay = Date.now() + settings.interval * 1000;
  };
  const stop = () => {
    if (owned && !media.paused) media.pause();
  };
  const applyRate = () => {
    if (media.playbackRate === requestedRate || (requestedRate === 1 && rateChanges > 0)) return;
    if (++rateChanges <= 2) {
      try {
        media.playbackRate = requestedRate;
        return;
      } catch {
        // Some players only support the default speed.
      }
    }
    requestedRate = 1;
    try {
      media.playbackRate = 1;
    } catch {
      /* follow the player's own rate */
    }
    progress.log('播放器限制了倍速，已恢复默认速率。', 'warning');
  };
  media.addEventListener('ended', onEnd);
  media.addEventListener('pause', onPause);
  signal.addEventListener('abort', stop, { once: true });
  try {
    check(task);
    media.muted = settings.muted;
    if ('playsInline' in media) media.playsInline = true;
    while (!ended && !media.ended && !finished()) {
      check(task);
      if (!media.isConnected || media.error)
        throw new UserError(`${name}已更换或加载失败，请重试。`);
      if (media.currentTime !== lastTime) {
        lastTime = media.currentTime;
        lastProgress = Date.now();
      }
      if (Date.now() - lastProgress > 90000)
        throw new UserError(`${name}长时间没有进度，已暂停本章任务。`);
      if (media.paused && Date.now() >= nextPlay) {
        owned = true;
        // Don't wait indefinitely on an unresolved HTMLMediaElement.play().
        let failure = '';
        const attempt = media.play();
        void attempt?.catch((error: unknown) => {
          failure = (error as Error | undefined)?.name || 'Error';
        });
        await waitFor(() => !media.paused || !!failure || ended || finished(), signal, 10000, 150);
        check(task);
        if (ended || finished()) break;
        if (media.paused) {
          if (failure === 'NotAllowedError') {
            if (!blocked) progress.log('浏览器限制了自动播放，请点击页面或播放器。', 'warning');
            blocked = true;
          } else if (++retries >= 5) {
            throw new UserError(`${name}多次播放失败，请手动检查播放器。`);
          }
          nextPlay = Date.now() + Math.max(1500, settings.interval * 1000);
        }
      }
      if (media.paused) {
        progress.setStage({
          label: '等待播放',
          hint: blocked ? '请点击页面或播放器' : '正在等待播放器响应',
          warning: blocked,
        });
      } else {
        retries = 0;
        applyRate();
        if (!playing) progress.log(`正在播放${name}，当前速率 ${media.playbackRate} 倍。`);
        playing = true;
        const duration =
          Number.isFinite(media.duration) && media.duration >= 1
            ? Math.floor(media.duration)
            : undefined;
        progress.setStage({
          label: name + '播放中',
          hint: media.playbackRate + ' 倍速',
          elapsed: duration
            ? Math.max(0, Math.min(duration, Math.floor(media.currentTime)))
            : undefined,
          duration,
        });
      }
      await delay(500, signal);
    }
    check(task);
    progress.log(`${name}已播放完成。`, 'success');
  } finally {
    signal.removeEventListener('abort', stop);
    media.removeEventListener('ended', onEnd);
    media.removeEventListener('pause', onPause);
    stop();
  }
}
