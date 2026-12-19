import { useLayoutEffect, useRef } from 'preact/hooks';
import type { TargetedPointerEvent, HeaderHTMLAttributes } from 'preact';
import type { PanelState } from '../core/config.ts';

function bound(value: number, space: number) {
  const edge = Math.min(8, Math.max(0, space / 2));
  return Math.max(edge, Math.min(space - edge, value));
}

export function usePosition(panel: PanelState, save: (next: PanelState) => void) {
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; dx: number; dy: number; x: number; y: number } | null>(null);

  function move(x: number | null, y: number | null) {
    const el = ref.current!;
    const left = bound(
      x ?? window.innerWidth - el.offsetWidth - 24,
      window.innerWidth - el.offsetWidth,
    );
    const top = bound(y ?? 76, window.innerHeight - el.offsetHeight);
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
    save({ ...panel, x: Math.round(state.x), y: Math.round(state.y) });
  }
  const header: HeaderHTMLAttributes<HTMLElement> = {
    onPointerDown(e) {
      if (e.button !== 0 || !e.isPrimary || (e.target as Element).closest('button')) return;
      const { left, top } = ref.current!.getBoundingClientRect();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = {
        id: e.pointerId,
        dx: e.clientX - left,
        dy: e.clientY - top,
        x: left,
        y: top,
      };
      ref.current!.dataset.dragging = 'true';
    },
    onPointerMove(e) {
      const state = drag.current;
      if (!state || e.pointerId !== state.id) return;
      Object.assign(state, move(e.clientX - state.dx, e.clientY - state.dy));
    },
    onLostPointerCapture: finish,
    onPointerUp: finish,
    onPointerCancel: finish,
  };
  return { ref, header };
}
