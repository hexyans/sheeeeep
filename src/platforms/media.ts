import { rates } from '../core/config.ts';
import { abortable, UserError, waitFor } from '../core/async.ts';
import { check, type Task } from '../core/progress.ts';

// play() can settle after cancellation. A newer run may already be using
// the same element when the previous request finally starts playing.
const activePlayers = new WeakMap<HTMLMediaElement, AbortSignal>();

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
  const candidates = rates.filter((rate) => rate <= settings.rate).reverse();
  let rateIndex = 0;
  let attempted = false;
  let lastTime = media.currentTime;
  let lastProgress = Date.now();
  let nextPlay = 0;
  const onEnd = () => {
    ended = true;
  };
  const complete = () => {
    if (finished()) return true;
    if (!media.isConnected || media.error) throw new UserError(`${name}已更换或加载失败，请重试。`);
    return ended || media.ended;
  };
  const pauseIfInactive = () => {
    if (owned && !activePlayers.has(media) && !media.paused) media.pause();
  };
  const stop = () => {
    if (activePlayers.get(media) === signal) activePlayers.delete(media);
    pauseIfInactive();
  };
  const applyRate = () => {
    // A player may throw, clamp the value, or reset it after the setter returns.
    while (rateIndex < candidates.length) {
      const rate = candidates[rateIndex]!;
      // A reset can arrive several polling ticks after the setter succeeded.
      if (media.playbackRate === rate) return;
      if (!attempted) {
        try {
          media.playbackRate = rate;
          if (media.playbackRate === rate) {
            attempted = true;
            return;
          }
        } catch {
          // Try the next lower speed.
        }
      }
      attempted = false;
      rateIndex++;
    }
  };
  // Wake the same loop on pause, so cancellation and retry checks still apply.
  const waitForUpdate = () =>
    abortable<void>(signal, (resolve) => {
      const wake = () => resolve();
      const timer = setTimeout(wake, media.paused ? Math.min(500, nextPlay - Date.now()) : 500);
      media.addEventListener('pause', wake);
      return () => {
        clearTimeout(timer);
        media.removeEventListener('pause', wake);
      };
    });
  media.addEventListener('ended', onEnd);
  signal.addEventListener('abort', stop, { once: true });
  try {
    check(task);
    activePlayers.set(media, signal);
    media.muted = settings.muted;
    if ('playsInline' in media) media.playsInline = true;
    while (!complete()) {
      check(task);
      if (media.currentTime !== lastTime) {
        lastTime = media.currentTime;
        lastProgress = Date.now();
      }
      if (Date.now() - lastProgress > 90000)
        throw new UserError(`${name}长时间没有进度，已暂停本章任务。`);
      if (media.paused && Date.now() >= nextPlay) {
        // Limit repeated play/pause cycles if the platform keeps pausing.
        nextPlay = Date.now() + 150;
        owned = true;
        // Don't wait indefinitely on an unresolved HTMLMediaElement.play().
        let failure = '';
        const attempt = media.play();
        void attempt?.then(pauseIfInactive).catch((error: unknown) => {
          failure = (error as Error | undefined)?.name || 'Error';
        });
        await waitFor(() => !media.paused || !!failure || complete(), signal, 10000, 150);
        check(task);
        if (complete()) break;
        if (media.paused) {
          if (failure === 'NotAllowedError') {
            if (!blocked) progress.log('浏览器限制了自动播放，请点击页面或播放器。', 'warning');
            blocked = true;
          } else if (++retries >= 5) {
            throw new UserError(`${name}多次播放失败，请手动检查播放器。`);
          }
          nextPlay = Date.now() + 1500;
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
      if (media.paused && Date.now() >= nextPlay) continue;
      await waitForUpdate();
    }
    check(task);
    progress.log(`${name}已播放完成。`, 'success');
  } finally {
    signal.removeEventListener('abort', stop);
    media.removeEventListener('ended', onEnd);
    stop();
  }
}
