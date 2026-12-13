'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { ChevronLeft, ChevronRight, Feather, Pencil, X } from 'lucide-react';
import { annotationRect, layoutCorrectionAnnotations, type AnnotationPlacement, type AnnotationRect, type MeasuredAnnotation } from '../lib/correction-layout.ts';
import { clientDOMRect, editorCoordinateFrame, localDOMRect, type EditorCoordinateFrame } from '../lib/editor-coordinates.ts';
import { observeInkClick, useAnchoredPanel } from './anchored-panel';
import { editorBindings } from '../lib/annotation-editor.ts';
import { setNotebookObjectSelection } from '../lib/notebook-object-selection.ts';
import { TextSelection } from '@tiptap/pm/state';

export interface AnchoredCorrection {
  id: string;
  reviewId: string;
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
const rectFromDOM = (rect: DOMRect | DOMRectReadOnly, origin?: EditorCoordinateFrame): AnnotationRect => origin ? localDOMRect(rect, origin) : annotationRect(rect.left, rect.top, rect.width, rect.height);

function documentGeometry(host: HTMLElement, writingDOM: HTMLElement): { origin: EditorCoordinateFrame; bounds: AnnotationRect; writing: AnnotationRect } {
  const origin = editorCoordinateFrame(host), writing = rectFromDOM(writingDOM.getBoundingClientRect(), origin);
  const world = writingDOM.closest<HTMLElement>('[data-canvas-zoom]');
  if (world) {
    const page = rectFromDOM(world.getBoundingClientRect(), origin);
    const top = writing.top - LABEL_LINE - 8;
    const bottom = Math.max(writing.bottom, writing.top + writingDOM.scrollHeight, page.bottom) + LABEL_LINE * 4;
    // The continuous notebook's world includes margin whitespace outside the
    // text body. Keep it available at every zoom, independent of the viewport.
    return { origin, writing, bounds: annotationRect(page.left + world.clientLeft + 9, top, Math.max(10, world.clientWidth - 18), bottom - top) };
  }
  const scrollport = writingDOM.closest<HTMLElement>('.writing-scroll') ?? document.documentElement;
  const clipping = scrollport.getBoundingClientRect();
  const left = (clipping.left - origin.left) / origin.scale + scrollport.clientLeft - scrollport.scrollLeft + 9;
  const top = writing.top - LABEL_LINE - 8;
  const bottom = Math.max(writing.bottom, writing.top + writingDOM.scrollHeight) + LABEL_LINE * 4;
  // Horizontal page margins remain available, while vertical bounds encompass
  // the complete writing. A viewport edge never relocates a scrolling label.
  return { origin, writing, bounds: annotationRect(left, top, Math.max(10, scrollport.clientWidth - 18), bottom - top) };
}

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

function occupiedInk(root: HTMLElement, origin: EditorCoordinateFrame, regions: Map<HTMLElement,string>): AnnotationRect[] {
  const occupied: AnnotationRect[] = [];
  const range = document.createRange();
  const visit = (node: Node, owner = 'document') => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.nodeValue?.trim()) return;
      range.selectNodeContents(node);
      for (const rect of Array.from(range.getClientRects())) if (rect.width > 0 && rect.height > 0) occupied.push({ ...rectFromDOM(rect, origin), regionId: owner });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.hidden || node.getAttribute('aria-hidden') === 'true') return;
    owner = regions.get(node) ?? owner;
    if (node.matches('.review-selection-check')) { const rect = node.getBoundingClientRect(); if (rect.width && rect.height) occupied.push({ ...rectFromDOM(rect, origin), kind: 'decoration', regionId: owner }); return; }
    if (node.matches('p,h1,h2,h3,li,pre,blockquote,img,hr')) {
      const rect = node.getBoundingClientRect();
      if (node.matches('img,hr')) { if (rect.width && rect.height) occupied.push({ ...rectFromDOM(rect, origin), regionId: owner }); return; }
    }
    for (const child of Array.from(node.childNodes)) visit(child, owner);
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
  const hostRef = useRef<HTMLElement | null>(null);
  const [popoverHost, setPopoverHost] = useState<HTMLElement | null>(null);
  const [placements, setPlacements] = useState<AnnotationPlacement[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const [popoverAnchor, setPopoverAnchor] = useState<AnnotationRect | null>(null);
  const correctionsRef = useRef(corrections);
  correctionsRef.current = corrections;
  const frame = useRef(0);
  const scheduleRef = useRef<() => void>(() => {});
  const anchors = useRef(new Map<string, AnnotationRect>());
  const labelButtons = useRef(new Map<string, HTMLButtonElement>());
  const explanation = useRef<HTMLDivElement>(null);
  const lastViewed = useRef<string | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const autoScroll = useRef<{left:number; top:number} | null>(null);
  const measureContext = useRef<CanvasRenderingContext2D | null>(null);
  const closeExplanation = useCallback(() => {
    if (activeIdRef.current === null) return;
    activeIdRef.current = null;
    setActiveId(null);
  }, []);
  const showExplanation = useCallback((id: string, toggle = false, keyboard = false) => {
    if (!editor || editor.isDestroyed || editor.view.composing) return;
    if (toggle && activeIdRef.current === id) { closeExplanation(); return; }
    const button = labelButtons.current.get(id);
    const anchor = anchors.current.get(id), localHost = hostRef.current;
    const point = anchor && localHost ? clientDOMRect(anchor, editorCoordinateFrame(localHost)) :
      button ? rectFromDOM(button.getBoundingClientRect()) : null;
    if (!point) return;
    if (!activeIdRef.current) returnFocus.current = document.activeElement as HTMLElement;
    editor.view.dom.dispatchEvent(new Event('notebook:hide-formatting'));
    const scroller = editor.view.dom.closest<HTMLElement>('.writing-scroll');
    if (scroller) {
      const viewport = scroller.getBoundingClientRect();
      const bottom = Math.min(viewport.bottom, window.visualViewport?.height ?? innerHeight);
      const phone = matchMedia('(max-width:719px)').matches;
      const {scrollTop, scrollLeft} = scroller;
      if (point.top < viewport.top + 55 || point.bottom > bottom - (phone ? 295 : 80)) {
        scroller.scrollTop += point.top - viewport.top - (bottom - viewport.top) * (phone ? .32 : .4);
      }
      if (point.left < viewport.left + 12 || point.left > viewport.right - 36) {
        scroller.scrollLeft += point.left - viewport.left - viewport.width * .3;
      }
      // A queued scroll notification may also be from focusing the trigger.
      autoScroll.current = {left:scroller.scrollLeft,top:scroller.scrollTop};
      setPopoverAnchor(annotationRect(point.left + scrollLeft - scroller.scrollLeft,
        point.top + scrollTop - scroller.scrollTop, point.width, point.height));
    } else setPopoverAnchor(point);
    lastViewed.current = id;
    activeIdRef.current = id;
    setActiveId(id);
    if (keyboard) requestAnimationFrame(() => explanation.current?.focus({preventScroll:true}));
  }, [closeExplanation, editor]);

  const move = useCallback((delta:number) => {
    const list = correctionsRef.current;
    if (!list.length) return;
    const index = list.findIndex(item => item.id === lastViewed.current);
    showExplanation(list[(index + delta + list.length) % list.length].id, false, true);
  },[showExplanation]);

  useEffect(() => {
    const visit = () => move(1);
    window.addEventListener('notebook:next-correction', visit);
    return () => window.removeEventListener('notebook:next-correction', visit);
  },[move]);

  const closeAndRestore = useCallback(() => {
    const button = activeIdRef.current && labelButtons.current.get(activeIdRef.current);
    closeExplanation();
    const origin = returnFocus.current;
    if (origin && origin.isConnected && origin !== document.body) origin.focus({preventScroll:true});
    else if (button) button.focus({preventScroll:true});
    else if (editor && !editor.isDestroyed) editor.view.focus();
  },[closeExplanation,editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) { hostRef.current = null; setHost(null); setPopoverHost(null); setPlacements([]); return; }
    const dom = editor.view.dom;
    const localHost = dom.closest<HTMLElement>('.editor-surface') ?? dom.parentElement;
    if (!localHost) return;
    hostRef.current = localHost;
    setHost(localHost);
    setPopoverHost(dom.closest<HTMLElement>('.notebook-app') ?? document.body);
    let disposed = false;
    const measure = () => {
      frame.current = 0;
      if (disposed || editor.isDestroyed) return;
      const current = correctionsRef.current;
      if (!current.length) { anchors.current.clear(); setPlacements(previous => previous.length ? [] : previous); return; }
      const { origin, bounds, writing } = documentGeometry(localHost, dom);
      const context = measureContext.current ?? document.createElement('canvas').getContext('2d');
      measureContext.current = context;
      if (!context) return;
      const teacherFamily = getComputedStyle(dom).getPropertyValue('--font-teacher').trim() || '"Klee One","Zen Kurenaido",cursive';
      context.font = `400 ${LABEL_SIZE}px ${teacherFamily}`;
      const measured: MeasuredAnnotation[] = [];
      const regionElements = new Map<HTMLElement,string>();
      const regionRanges: {id:string;from:number;to:number}[] = [];
      editor.state.doc.forEach((node,pos) => {
        if(!['notebookFlow','canvasRegion'].includes(node.type.name))return;
        const id=node.type.name==='notebookFlow'?'flow':String(node.attrs.id);
        const element=editor.view.nodeDOM(pos);
        if(element instanceof HTMLElement)regionElements.set(element,id);
        regionRanges.push({id,from:pos+1,to:pos+node.nodeSize-1});
      });
      const nextAnchors = new Map<string, AnnotationRect>();
      for (const correction of current) {
        const range = rangeFor(editor, correction.from, correction.to);
        let fragments = range ? Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0).map(rect => rectFromDOM(rect, origin)) : [];
        if (!fragments.length) {
          try { const point = editor.view.coordsAtPos(Math.min(correction.from, editor.state.doc.content.size)); fragments = [localDOMRect({ left: point.left, top: point.top, width: 2 * origin.scale, height: point.bottom - point.top }, origin)]; } catch { continue; }
        }
        fragments.sort((a, b) => a.top - b.top || a.left - b.left);
        nextAnchors.set(correction.id, fragments.at(-1)!);
        const node = range?.startContainer;
        const element = node instanceof HTMLElement ? node : node?.parentElement ?? dom;
        const fontSize = Number.parseFloat(getComputedStyle(element).fontSize) || 18;
        const text = correction.replacement || 'delete';
        const naturalWidth = Math.ceil(Math.max(...text.split('\n').map(line => context.measureText(line).width))) + LABEL_PADDING;
        const regionIds=regionRanges.filter(region=>correction.from===correction.to
          ?correction.from>=region.from&&correction.from<=region.to
          :correction.from<region.to&&correction.to>region.from).map(region=>region.id);
        measured.push({ id: correction.id, fragments, fontSize, naturalWidth, lineHeight: LABEL_LINE, heightAtWidth: width => wrappedLineCount(text, width - LABEL_PADDING, context) * LABEL_LINE, regionIds: regionIds.length?regionIds:['document'] });
      }
      const ink = occupiedInk(dom, origin, regionElements);
      const next = layoutCorrectionAnnotations(measured, ink, bounds, writing);
      // Keep the note next to the visual line, even if no replacement label
      // fits. Another area may overlap but must never move this annotation.
      for (const item of measured) {
        const point = nextAnchors.get(item.id)!;
        let right = point.right;
        for (const rect of ink) {
          if (rect.regionId && !item.regionIds?.includes(rect.regionId)) continue;
          if (rect.top < point.bottom && rect.bottom > point.top) right = Math.max(right, rect.right);
        }
        const placed = next.find(label => label.id === item.id);
        if (placed) right = Math.max(right, placed.rect.right);
        nextAnchors.set(item.id, annotationRect(point.left,point.top,right - point.left,point.height));
      }
      anchors.current = nextAnchors;
      setPlacements(previous => placementSignature(previous) === placementSignature(next) ? previous : next);
    };
    const schedule = () => { if (!disposed && !frame.current) frame.current = requestAnimationFrame(measure); };
    const canvasLayout = () => { closeExplanation(); schedule(); };
    scheduleRef.current = schedule;
    const transaction = ({ transaction }: { transaction: { docChanged: boolean } }) => { if (transaction.docChanged) { closeExplanation(); schedule(); } };
    const openFromWriting = (element: Element, event: MouseEvent) => {
      if (editor.view.composing) return;
      const check = element.closest<HTMLElement>('button.review-selection-check');
      const target = element.closest<HTMLElement>('[data-correction-id]');
      if (!check && !target) return;
      const item = correctionsRef.current.find(item => check ? item.reviewId === check.dataset.reviewId :
        editor.state.selection.empty && item.id === target?.dataset.correctionId);
      if (item) showExplanation(item.id, !!check, event.detail === 0);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(dom);
    const zoomHost = dom.closest<HTMLElement>('[data-canvas-zoom]');
    const zoom = zoomHost ? new MutationObserver(() => { closeExplanation(); schedule(); }) : null;
    if (zoomHost) zoom?.observe(zoomHost, { attributes: true, attributeFilter: ['data-canvas-zoom'] });
    editor.on('transaction', transaction);
    const stopInkClick = observeInkClick(dom,openFromWriting);
    window.addEventListener('resize', schedule);
    window.addEventListener('notebook:canvas-layout', canvasLayout);
    document.fonts?.addEventListener('loadingdone', schedule);
    void document.fonts?.ready.then(schedule);
    schedule();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame.current); frame.current = 0;
      scheduleRef.current = () => {};
      resize.disconnect();
      zoom?.disconnect();
      editor.off('transaction', transaction);
      stopInkClick();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('notebook:canvas-layout', canvasLayout);
      document.fonts?.removeEventListener('loadingdone', schedule);
    };
  }, [editor, closeExplanation, showExplanation]);

  useEffect(() => { scheduleRef.current(); }, [corrections]);
  useEffect(() => { if (activeId && !corrections.some(item => item.id === activeId)) closeExplanation(); }, [corrections, activeId, closeExplanation]);
  useEffect(() => {
    if (!activeId) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest('[data-correction-overlay],.review-selection-check')) closeExplanation(); };
    const keyboard = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || editor?.view.composing) return;
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        event.preventDefault(); event.stopPropagation(); closeAndRestore();
      }
    };
    const scroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && !target.contains(editor?.view.dom ?? null)) return;
      if (target instanceof HTMLElement && autoScroll.current) {
        const {left,top} = autoScroll.current;
        autoScroll.current=null;
        if (target.scrollLeft===left && target.scrollTop===top) return;
      }
      closeExplanation();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keyboard, true);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', closeExplanation);
    return () => {
      document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', keyboard, true);
      document.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', closeExplanation);
    };
  }, [activeId, editor, closeExplanation, closeAndRestore]);

  const active = corrections.find(item => item.id === activeId);
  useAnchoredPanel(explanation, active && popoverAnchor, true);

  function editInPlace() {
    if (!editor || editor.isDestroyed || !editor.isEditable || editor.view.composing || !active) return;
    // Re-read opaque bindings at activation. Never search by quote or trust
    // positions remembered when the note first opened.
    const {state,view} = editor;
    const binding = editorBindings(state.doc).find(item => item.type !== 'reviewAnchor' &&
      `${item.reviewId}_${item.correctionId}` === active.id);
    closeExplanation();
    if (!binding) return;
    const end = binding.type === 'correctionPoint' ? binding.from : binding.to;
    const tr = setNotebookObjectSelection(state.tr,null).setSelection(TextSelection.create(state.doc,binding.from,end));
    view.dispatch(tr.scrollIntoView());
    view.focus();
  }

  if (!host) return null;
  return <>{createPortal(<div className="correction-overlay" data-correction-overlay="true">
    <svg className="correction-leaders" aria-hidden="true">{placements.filter(item => item.leader.length).map(item => <polyline key={item.id} points={item.leader.map(point => `${point.x},${point.y}`).join(' ')} />)}</svg>
    {placements.map(item => {
      const correction = corrections.find(candidate => candidate.id === item.id);
      if (!correction) return null;
      const text = correction.replacement || 'Delete this text';
      const description = correction.quote ? `${correction.quote} → ${text}` : `Insert ${text}`;
      return <button key={item.id}
        ref={button => { if (button) labelButtons.current.set(item.id,button); else labelButtons.current.delete(item.id); }}
        type="button" className={`correction-handwriting is-${item.placement === 'above' ? 'above' : 'beside'}${item.compact ? ' is-compact' : ''}`}
        style={{left:item.rect.left,top:item.rect.top,width:item.rect.width,height:item.rect.height}}
        aria-expanded={activeId===item.id} aria-controls={activeId===item.id ? 'correction-explanation' : undefined}
        aria-label={`Teacher correction. ${description}. ${correction.explanation}`}
        onMouseDown={event => event.preventDefault()} onClick={event => showExplanation(item.id,true,event.detail===0)}>
        {item.compact ? '…' : correction.replacement || 'delete'}
      </button>;
    })}
  </div>, host)}
    {active && popoverAnchor && popoverHost && createPortal(<div className="correction-popover-layer" data-correction-overlay="true">
      <div ref={explanation} className="correction-explanation" id="correction-explanation"
        role="dialog" aria-label="Teacher’s note" tabIndex={-1} aria-describedby="teacher-explanation-content">
        <div className="review-heading">
          <Feather size={18}/><strong>Teacher’s note</strong>
          {corrections.length > 1 && <div className="review-navigation">
            <button type="button" aria-label="Previous correction" onClick={() => move(-1)}><ChevronLeft size={16}/></button>
            <span aria-live="polite">{corrections.indexOf(active)+1} of {corrections.length}</span>
            <button type="button" aria-label="Next correction" onClick={() => move(1)}><ChevronRight size={16}/></button>
          </div>}
          <button type="button" aria-label="Close teacher explanation" onClick={closeAndRestore}><X size={16}/></button>
        </div>
        <div id="teacher-explanation-content">
          <p className="correction-explanation-replacement">
            {active.quote && <><span>{active.quote}</span> → </>}
            {active.replacement || 'Delete this text'}
          </p>
          <p>{active.explanation}</p>
        </div>
        <div className="review-actions">
          {editor?.isEditable && <button type="button" className="edit-passage" onClick={editInPlace}><Pencil size={15}/>
            <span>{active.quote ? active.quote.length <= 10 ? <>Edit <b>{active.quote}</b> in my sentence</> : 'Edit this passage' : 'Write here'}</span>
          </button>}
          {active.category && <span className="correction-category">{active.category}</span>}
        </div>
      </div>
    </div>, popoverHost)}
  </>;
}
