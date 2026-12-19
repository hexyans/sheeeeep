import { questionVersion, type Layout } from './read.ts';

function shown(el: Element) {
  if (!el.isConnected || el.closest('[hidden],[aria-hidden="true"]') || !el.getClientRects().length)
    return false;
  // visibility:hidden still has layout boxes. Check opacity on ancestors where supported.
  if (el.checkVisibility)
    return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return style?.visibility === 'visible' && style.opacity !== '0';
}

// A result can outlive the frame or a question reused in a single-page app.
// Keep only a weak reference to the original node, never a page controller.
export function locatorFor(root: HTMLElement, layout: Layout) {
  const ref = new WeakRef(root);
  const version = questionVersion(root, layout);
  return () => {
    try {
      const el = ref.deref();
      if (!el || !shown(el) || questionVersion(el, layout) !== version) return null;
      // The userscript's window can be a wrapper around the page's window.
      let doc = el.ownerDocument;
      const parents: Element[] = [];
      while (doc !== document) {
        const frame: Element | null | undefined = doc.defaultView?.frameElement;
        if (!frame || !shown(frame)) return null;
        parents.push(frame);
        doc = frame.ownerDocument;
      }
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
