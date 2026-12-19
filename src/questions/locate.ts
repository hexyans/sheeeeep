import { questionVersion, type Layout } from './read.ts';

// A result can outlive the frame or a question reused in a single-page app.
// Keep only a weak reference to the original node, never a page controller.
export function locatorFor(root: HTMLElement, layout: Layout) {
  const ref = new WeakRef(root);
  const version = questionVersion(root, layout);
  return () => {
    try {
      const el = ref.deref();
      if (
        !el?.isConnected ||
        !el.getClientRects().length ||
        el.closest('[hidden],[aria-hidden="true"]') ||
        questionVersion(el, layout) !== version
      )
        return null;
      let view: Window | null = el.ownerDocument.defaultView;
      const parents: Element[] = [];
      while (view && view !== window) {
        const frame: Element | null = view.frameElement;
        if (!frame?.isConnected || !frame.getClientRects().length) return null;
        parents.push(frame);
        view = frame.ownerDocument.defaultView;
      }
      if (!view) return null;
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        el.animate?.(
          [
            { outline: '3px solid #3165d0', outlineOffset: '3px' },
            { outline: '3px solid transparent', outlineOffset: '3px' },
          ],
          { duration: 1600 },
        );
      }
      return parents.reduce(
        (y, frame) => y + frame.getBoundingClientRect().top + frame.clientTop,
        el.getBoundingClientRect().top,
      );
    } catch {
      return null;
    }
  };
}
