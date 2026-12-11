'use client';

import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/react';

// A measured slanted caret preserves the original handwriting shapes and spacing.
export default function WritingCaret({ editor }: { editor: Editor | null }) {
  const [point, setPoint] = useState<{ left: number; top: number; height: number; revision: number } | null>(null);
  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    const root = dom.closest<HTMLElement>('.page-editor');
    if (!root) return;
    let frame = 0, composing = false, revision = 0;
    const hide = () => { dom.classList.remove('has-writing-caret'); setPoint(null); };
    const update = () => {
      if (editor.isDestroyed || !editor.isEditable || !dom.contains(document.activeElement) || !document.hasFocus() || composing || editor.view.composing || !editor.state.selection.empty || !editor.state.selection.$from.parent.isTextblock) { hide(); return; }
      try {
        const rect = editor.view.coordsAtPos(editor.state.selection.from);
        const origin = root.getBoundingClientRect();
        const location = editor.view.domAtPos(editor.state.selection.from);
        const element = location.node instanceof Element ? location.node : location.node.parentElement;
        const size = element ? parseFloat(getComputedStyle(element).fontSize) : 28;
        dom.classList.add('has-writing-caret');
        const height = Math.max(14, Math.min(rect.bottom - rect.top, size * 1.15));
        setPoint({ left: rect.left - origin.left, top: rect.bottom - height - origin.top, height, revision: ++revision });
      } catch { hide(); }
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); };
    const start = () => { composing = true; hide(); };
    const end = () => { composing = false; schedule(); };
    editor.on('transaction', schedule);
    const listeners: [EventTarget, string, EventListener, boolean?][] = [
      [document, 'selectionchange', schedule], [document, 'focusin', schedule], [document, 'focusout', schedule],
      [window, 'blur', hide], [window, 'focus', schedule], [window, 'resize', schedule],
      [dom, 'compositionstart', start], [dom, 'compositionend', end],
    ];
    if (window.visualViewport) listeners.push([window.visualViewport, 'resize', schedule]);
    for (const [target, name, listener, capture] of listeners) target.addEventListener(name, listener, capture);
    const resize = new ResizeObserver(schedule);
    resize.observe(dom);
    schedule();
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame); dom.classList.remove('has-writing-caret');
      editor.off('transaction', schedule);
      for (const [target, name, listener, capture] of listeners) target.removeEventListener(name, listener, capture);
    };
  }, [editor]);
  return point && <span key={point.revision} aria-hidden="true" className="writing-caret" style={{ left: point.left, top: point.top, height: point.height }} />;
}
