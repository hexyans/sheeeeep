import { useLayoutEffect, useRef } from 'preact/hooks';
import type { TargetedPointerEvent, TargetedKeyboardEvent, HeaderHTMLAttributes } from 'preact';
import type { PanelState } from '../core/config.ts';

function bound(value: number, space: number, inset: number) {
  const edge = Math.min(inset, Math.max(0, space / 2));
  return Math.max(edge, Math.min(space - edge, value));
}

type Drag = {
  id: number;
  startX: number;
  startY: number;
  left: number;
  top: number;
  position?: { x: number; y: number };
  limits: { x: number; y: number; inset: number; right: number; top: number };
};

export function usePosition(panel: PanelState, save: (next: PanelState) => void) {
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<Drag | null>(null);

  function limits() {
    const el = ref.current!;
    const style = getComputedStyle(el);
    // Reserve the tallest tab so the header stays anchored when switching views.
    const height = panel.minimized
      ? el.offsetHeight
      : parseFloat(style.maxHeight) || el.offsetHeight;
    return {
      x: window.innerWidth - el.offsetWidth,
      y: window.innerHeight - height,
      inset: parseFloat(style.getPropertyValue('--viewport-inset')),
      right: parseFloat(style.getPropertyValue('--dock-right')),
      top: parseFloat(style.getPropertyValue('--dock-top')),
    };
  }

  function move(x: number | null, y: number | null, space = limits()) {
    const el = ref.current!;
    const left = bound(x ?? space.x - space.right, space.x, space.inset);
    const top = bound(y ?? space.top, space.y, space.inset);
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    return { x: left, y: top };
  }

  useLayoutEffect(() => {
    function reposition() {
      if (ref.current && !drag.current) move(panel.x, panel.y);
    }
    reposition();
    const observer = new ResizeObserver(reposition);
    observer.observe(ref.current!);
    window.addEventListener('resize', reposition);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', reposition);
    };
  }, [panel]);

  function finish(e: TargetedPointerEvent<HTMLElement>) {
    const state = drag.current;
    if (!state || e.pointerId !== state.id) return;
    drag.current = null;
    delete ref.current!.dataset.dragging;
    const position = state.position;
    if (!position || (position.x === state.left && position.y === state.top)) return;
    save({ ...panel, x: Math.round(position.x), y: Math.round(position.y) });
  }

  const header: HeaderHTMLAttributes<HTMLElement> = {
    onPointerDown(e) {
      const target = e.target as Element;
      if (e.button !== 0 || !e.isPrimary || target.closest('button:not(.grip),select,label'))
        return;
      const { left, top } = ref.current!.getBoundingClientRect();
      // Preserve the grip's double-click target when capturing the pointer.
      (target.closest('.grip') ?? e.currentTarget).setPointerCapture(e.pointerId);
      drag.current = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        left,
        top,
        limits: limits(),
      };
    },
    onPointerMove(e) {
      const state = drag.current;
      if (!state || e.pointerId !== state.id) return;
      const dx = e.clientX - state.startX,
        dy = e.clientY - state.startY;
      if (!state.position) {
        if (Math.hypot(dx, dy) < 3) return;
        ref.current!.dataset.dragging = 'true';
      }
      state.position = move(state.left + dx, state.top + dy, state.limits);
    },
    onLostPointerCapture: finish,
    onPointerUp: finish,
    onPointerCancel: finish,
  };
  function reset() {
    save({ ...panel, x: null, y: null });
  }
  function moveWithKey(e: TargetedKeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'Home') {
      e.preventDefault();
      reset();
      return;
    }
    const step =
      parseFloat(getComputedStyle(ref.current!).getPropertyValue('--move-step')) *
      (e.shiftKey ? 4 : 1);
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    const { left, top } = ref.current!.getBoundingClientRect();
    save({ ...panel, ...move(left + dx, top + dy) });
  }
  return { ref, header, moveWithKey, reset };
}
