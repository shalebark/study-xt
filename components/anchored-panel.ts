import { useLayoutEffect, type RefObject } from 'react';

type Bounds = { left: number; right: number; top: number; bottom: number };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/**
 * Select captures the pointer on the scroller to distinguish click from drag.
 * Use the actual ink beneath a captured click, but never open a note after a
 * drag, pan, modified selection or canceled gesture.
 */
export function observeInkClick(dom: HTMLElement, open: (target: Element, event: MouseEvent) => void) {
  const root = dom.closest<HTMLElement>('.notebook-viewport') ?? dom;
  let down: PointerEvent | null = null;
  const start = (event: PointerEvent) => { down = event; };
  const stop = () => { down = null; };
  const click = (event: MouseEvent) => {
    const origin = down;
    down = null;
    if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.detail && (!origin || origin.button !== 0 ||
        Math.hypot(origin.clientX - event.clientX, origin.clientY - event.clientY) > 3)) return;
    const target = event.target === root ? document.elementFromPoint(event.clientX,event.clientY) : event.target;
    if (target instanceof Element && dom.contains(target)) open(target,event);
  };
  // Capture above React's root, where Select consumes pointer-down.
  dom.ownerDocument.addEventListener('pointerdown',start,true);
  dom.ownerDocument.addEventListener('pointercancel',stop,true);
  root.addEventListener('click',click);
  return () => {
    dom.ownerDocument.removeEventListener('pointerdown',start,true);
    dom.ownerDocument.removeEventListener('pointercancel',stop,true);
    root.removeEventListener('click',click);
  };
}

/**
 * The anchors are already in client coordinates. Only the paper is zoomed.
 * Leave the docked player out of the usable width, and follow the visual
 * viewport when the software keyboard changes it without resizing the page.
 */
export function useAnchoredPanel(
  panel: RefObject<HTMLElement | null>,
  anchor: Bounds | undefined | null,
  preferSide = false,
) {
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || !anchor) return;
    const viewport = window.visualViewport;
    const paper = el.closest('.notebook-app')?.querySelector('.notebook-viewport');
    const update = () => {
      const phone = matchMedia('(max-width:719px)').matches;
      const clip = paper?.getBoundingClientRect();
      const x = viewport?.offsetLeft ?? 0, y = viewport?.offsetTop ?? 0;
      const left = Math.max(x, clip?.left ?? 0) + 8;
      const right = Math.min(x + (viewport?.width ?? innerWidth), clip?.right ?? innerWidth) - 8;
      const top = y + 9, bottom = y + (viewport?.height ?? innerHeight) - (phone ? 16 : 9);
      el.style.maxHeight = Math.max(44, bottom - top) + 'px';
      el.style.maxWidth = Math.max(44, right - left) + 'px';
      const { width, height } = el.getBoundingClientRect();
      const gap = el.classList.contains('selection-format-menu') ? 16 : 24;
      const side = preferSide && !phone && anchor.right + gap + width <= right;
      const across = side ? anchor.right + gap : (anchor.left + anchor.right - width) / 2;
      const above = anchor.top - height - 10;
      const vertical = side ? (anchor.top + anchor.bottom - height) / 2 :
        above >= top ? above : anchor.bottom + 10;
      const panelTop = phone ? bottom - height : clamp(vertical, top, bottom - height);
      el.style.left = (phone ? (left + right - width) / 2 : clamp(across, left, right - width)) + 'px';
      el.style.top = panelTop + 'px';
      el.classList.toggle('is-beside-writing', side && el.scrollHeight <= el.clientHeight);
      el.style.setProperty('--arrow-y', clamp((anchor.top + anchor.bottom) / 2 - panelTop, 18, height - 18) + 'px');
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
    };
  }, [panel, anchor, preferSide]);
}
