'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { X } from 'lucide-react';
import { annotationRect, layoutCorrectionAnnotations, type AnnotationPlacement, type AnnotationRect, type MeasuredAnnotation } from '../lib/correction-layout.ts';

export interface AnchoredCorrection {
  id: string;
  from: number;
  to: number;
  replacement: string;
  explanation: string;
  quote?: string;
  category?: string;
}

export interface CorrectionOverlayProps {
  editor: Editor | null;
  corrections: AnchoredCorrection[];
}

const LABEL_SIZE = 15;
const LABEL_LINE = 19;
const LABEL_PADDING = 6;
const rectFromDOM = (rect: DOMRect | DOMRectReadOnly): AnnotationRect => annotationRect(rect.left, rect.top, rect.width, rect.height);

function rangeFor(editor: Editor, from: number, to: number): Range | null {
  try {
    const size = editor.state.doc.content.size;
    const start = editor.view.domAtPos(Math.max(0, Math.min(from, size)));
    const end = editor.view.domAtPos(Math.max(0, Math.min(to, size)));
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return range;
  } catch { return null; }
}

function viewportBounds(): AnnotationRect {
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  return annotationRect(left + 9, top + 9, Math.max(10, (viewport?.width ?? window.innerWidth) - 18), Math.max(10, (viewport?.height ?? window.innerHeight) - 18));
}

function occupiedInk(root: HTMLElement, bounds: AnnotationRect): AnnotationRect[] {
  const occupied: AnnotationRect[] = [];
  const range = document.createRange();
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.nodeValue?.trim()) return;
      range.selectNodeContents(node);
      for (const rect of Array.from(range.getClientRects())) if (rect.width > 0 && rect.height > 0 && rect.bottom >= bounds.top - 70 && rect.top <= bounds.bottom + 70) occupied.push(rectFromDOM(rect));
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.hidden || node.getAttribute('aria-hidden') === 'true') return;
    if (node.matches('.review-selection-check')) { const rect = node.getBoundingClientRect(); if (rect.width && rect.height) occupied.push({ ...rectFromDOM(rect), kind: 'decoration' }); return; }
    if (node.matches('p,h1,h2,h3,li,pre,blockquote,img,hr')) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom < bounds.top - 70 || rect.top > bounds.bottom + 70) return;
      if (node.matches('img,hr')) { if (rect.width && rect.height) occupied.push(rectFromDOM(rect)); return; }
    }
    for (const child of Array.from(node.childNodes)) visit(child);
  };
  visit(root);
  return occupied;
}

/** Match CSS normal wrapping, including Japanese and long unbroken words. */
function wrappedLineCount(text: string, available: number, context: CanvasRenderingContext2D): number {
  const width = Math.max(1, available);
  let count = 1;
  let lineWidth = 0;
  for (const token of text.split(/(\n|[^\S\n]+|[^\s]+)/).filter(Boolean)) {
    if (token === '\n') { count++; lineWidth = 0; continue; }
    const tokenWidth = context.measureText(token).width;
    if (/^\s+$/.test(token)) { if (lineWidth + tokenWidth <= width) lineWidth += tokenWidth; continue; }
    if (tokenWidth <= width) {
      if (lineWidth && lineWidth + tokenWidth > width) { count++; lineWidth = 0; }
      lineWidth += tokenWidth;
    } else {
      for (const character of Array.from(token)) {
        const characterWidth = context.measureText(character).width;
        if (lineWidth && lineWidth + characterWidth > width) { count++; lineWidth = 0; }
        lineWidth += characterWidth;
      }
    }
  }
  return count;
}

function placementSignature(placements: AnnotationPlacement[]): string {
  return placements.map(item => [item.id, item.placement, item.compact, ...[item.rect.left, item.rect.top, item.rect.width, item.rect.height, item.anchor.left, item.anchor.top, item.anchor.right, item.anchor.bottom, ...item.leader.flatMap(point => [point.x, point.y])].map(value => Math.round(value * 2) / 2)].join(':')).join('|');
}

export default function CorrectionOverlay({ editor, corrections }: CorrectionOverlayProps) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [placements, setPlacements] = useState<AnnotationPlacement[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const correctionsRef = useRef(corrections);
  correctionsRef.current = corrections;
  const frame = useRef(0);
  const scheduleRef = useRef<() => void>(() => {});
  const anchors = useRef(new Map<string, AnnotationRect>());
  const labelButtons = useRef(new Map<string, HTMLButtonElement>());
  const explanation = useRef<HTMLDivElement>(null);
  const measureContext = useRef<CanvasRenderingContext2D | null>(null);

  useEffect(() => {
    if (!editor || editor.isDestroyed) { setHost(null); setPlacements([]); return; }
    const dom = editor.view.dom;
    setHost(dom.closest<HTMLElement>('.notebook-app') ?? document.body);
    let disposed = false;
    const measure = () => {
      frame.current = 0;
      if (disposed || editor.isDestroyed) return;
      const current = correctionsRef.current;
      if (!current.length) { anchors.current.clear(); setPlacements(previous => previous.length ? [] : previous); return; }
      const bounds = viewportBounds();
      const writing = rectFromDOM(dom.getBoundingClientRect());
      const context = measureContext.current ?? document.createElement('canvas').getContext('2d');
      measureContext.current = context;
      if (!context) return;
      const teacherFamily = getComputedStyle(dom).getPropertyValue('--font-teacher').trim() || '"Klee One","Zen Kurenaido",cursive';
      context.font = `400 ${LABEL_SIZE}px ${teacherFamily}`;
      const measured: MeasuredAnnotation[] = [];
      const nextAnchors = new Map<string, AnnotationRect>();
      for (const correction of current) {
        const range = rangeFor(editor, correction.from, correction.to);
        let fragments = range ? Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0).map(rectFromDOM) : [];
        if (!fragments.length) {
          try { const point = editor.view.coordsAtPos(Math.min(correction.from, editor.state.doc.content.size)); fragments = [annotationRect(point.left, point.top, 2, point.bottom - point.top)]; } catch { continue; }
        }
        fragments.sort((a, b) => a.top - b.top || a.left - b.left);
        if (fragments.at(-1)!.bottom < bounds.top || fragments[0].top > bounds.bottom) continue;
        nextAnchors.set(correction.id, fragments.at(-1)!);
        const node = range?.startContainer;
        const element = node instanceof HTMLElement ? node : node?.parentElement ?? dom;
        const fontSize = Number.parseFloat(getComputedStyle(element).fontSize) || 18;
        const text = correction.replacement || 'delete';
        const naturalWidth = Math.ceil(Math.max(...text.split('\n').map(line => context.measureText(line).width))) + LABEL_PADDING;
        measured.push({ id: correction.id, fragments, fontSize, naturalWidth, lineHeight: LABEL_LINE, heightAtWidth: width => wrappedLineCount(text, width - LABEL_PADDING, context) * LABEL_LINE });
      }
      anchors.current = nextAnchors;
      const next = layoutCorrectionAnnotations(measured, occupiedInk(dom, bounds), bounds, writing);
      setPlacements(previous => placementSignature(previous) === placementSignature(next) ? previous : next);
    };
    const schedule = () => { if (!disposed && !frame.current) frame.current = requestAnimationFrame(measure); };
    scheduleRef.current = schedule;
    const transaction = ({ transaction }: { transaction: { docChanged: boolean } }) => { if (transaction.docChanged) schedule(); };
    const scroll = (event: Event) => { const target = event.target; if (!(target instanceof Element) || target.contains(dom)) schedule(); };
    const openFromWriting = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-correction-id]') : null;
      if (target && correctionsRef.current.some(item => item.id === target.dataset.correctionId)) setActiveId(target.dataset.correctionId!);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(dom);
    editor.on('transaction', transaction);
    dom.addEventListener('click', openFromWriting);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    document.fonts?.addEventListener('loadingdone', schedule);
    void document.fonts?.ready.then(schedule);
    schedule();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame.current); frame.current = 0;
      scheduleRef.current = () => {};
      resize.disconnect();
      editor.off('transaction', transaction);
      dom.removeEventListener('click', openFromWriting);
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
      document.fonts?.removeEventListener('loadingdone', schedule);
    };
  }, [editor]);

  useEffect(() => { scheduleRef.current(); if (activeId && !corrections.some(item => item.id === activeId)) setActiveId(null); }, [corrections, activeId]);
  useEffect(() => {
    if (!activeId) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest('[data-correction-overlay]') && !event.target.closest('[data-correction-id]')) setActiveId(null); };
    const keyboard = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('dialog[open]')) { event.preventDefault(); event.stopPropagation(); setActiveId(null); labelButtons.current.get(activeId)?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keyboard, true);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', keyboard, true); };
  }, [activeId]);

  if (!host) return null;
  const active = corrections.find(item => item.id === activeId);
  const activeAnchor = placements.find(item => item.id === activeId)?.rect ?? (activeId ? anchors.current.get(activeId) : undefined);
  const bounds = viewportBounds();
  const popoverWidth = Math.min(290, bounds.width);
  const popoverLeft = activeAnchor ? Math.max(bounds.left, Math.min(activeAnchor.left, bounds.right - popoverWidth)) : 0;
  const popoverTop = activeAnchor ? Math.max(bounds.top, Math.min(activeAnchor.bottom + 8, bounds.bottom - 150)) : 0;
  return createPortal(<div className="correction-overlay" data-correction-overlay="true">
    <svg className="correction-leaders" aria-hidden="true">{placements.filter(item => item.leader.length).map(item => <polyline key={item.id} points={item.leader.map(point => `${point.x},${point.y}`).join(' ')} />)}</svg>
    {placements.map(item => {
      const correction = corrections.find(candidate => candidate.id === item.id);
      if (!correction) return null;
      const text = correction.replacement || 'delete';
      return <button key={item.id} ref={button => { if (button) labelButtons.current.set(item.id, button); else labelButtons.current.delete(item.id); }} type="button" className={`correction-handwriting ${item.placement === 'above' ? 'is-above' : 'is-beside'} ${item.compact ? 'is-compact' : ''}`} style={{ left: item.rect.left, top: item.rect.top, width: item.rect.width, height: item.rect.height }} aria-expanded={activeId === item.id} aria-controls={activeId === item.id ? 'correction-explanation' : undefined} aria-label={`Teacher correction: ${text}. ${correction.explanation}`} title={correction.explanation} onMouseDown={event => event.preventDefault()} onClick={() => setActiveId(current => current === item.id ? null : item.id)}>{item.compact ? '…' : text}</button>;
    })}
    {active && activeAnchor && <div ref={explanation} className="correction-explanation" id="correction-explanation" role="dialog" aria-label="Teacher explanation" style={{ left: popoverLeft, top: popoverTop, width: popoverWidth, maxHeight: bounds.bottom - popoverTop }}>
      <button className="correction-explanation-close" type="button" aria-label="Close teacher explanation" onClick={() => { setActiveId(null); labelButtons.current.get(active.id)?.focus(); }}><X size={14} /></button>
      {active.category && <span className="correction-category">{active.category}</span>}
      <p className="correction-explanation-replacement">{active.replacement || 'Delete this text'}</p>
      <p>{active.explanation}</p>
    </div>}
  </div>, host);
}
