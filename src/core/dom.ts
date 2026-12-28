export function isVisible(el: Element) {
  if (!el.isConnected || el.closest('[hidden],[aria-hidden="true"]') || !el.getClientRects().length)
    return false;
  // visibility:hidden still has layout boxes. Check opacity on ancestors where supported.
  if (el.checkVisibility)
    return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return style?.visibility === 'visible' && style.opacity !== '0';
}
