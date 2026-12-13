'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import type { Mark as PMMark } from '@tiptap/pm/model';
import { Bold, Italic, Underline, Strikethrough, Highlighter, Copy, Scissors, Clipboard, Flag, ScanText, ChevronDown, Clock3, CloudOff, X } from 'lucide-react';
import { clipboardContents, writeClipboard } from '../lib/clipboard.ts';
import { documentText, type Page, type Review } from '../lib/model.ts';
import { markForReview, type PendingReviewTarget } from '../lib/store.ts';
import { pendingPassageCovered } from '../lib/review-coverage.ts';
import { getNotebookObjectSelection, notebookFormattingRanges, formatNotebookObjectSelection } from '../lib/notebook-object-selection.ts';
import { COLOR_PALETTE, PENCIL_COLORS, FONT_FAMILIES, FONT_SIZES, isFontFamily, isTextColor, sameEditorSelection, selectionDocumentRange } from '../lib/editor-formatting.ts';
import { editorBindings } from '../lib/annotation-editor.ts';
import { reviewTargetForSelection } from '../lib/review-selection.ts';
import { observeInkClick, useAnchoredPanel } from './anchored-panel';

type Anchor = { left: number; right: number; top: number; bottom: number };
type SelectionState = { from: number; to: number; object?:boolean; rangeCount?:number; anchor: Anchor; active: string; color: string; fontSize: string; fontFamily: string; highlight: string; underlineColor:string; strikeColor:string };
type ContextState = { left: number; top: number };

export interface EditorMenusProps {
  editor: Editor | null;
  page: Page;
  review?: Review;
  flush: () => void;
  allowEditing: boolean;
  pendingReviewTargets?: PendingReviewTarget[];
}

function paletteLabel(kind:string | null) {
  return kind === 'text' ? 'Text color' : kind === 'highlight' ? 'Highlight color' : kind === 'underline' ? 'Underline' : 'Strikethrough';
}

function notice(message: string, error = false) {
  window.dispatchEvent(new CustomEvent('notebook:notice', { detail: { message, error } }));
}

function pendingAt(editor: Editor, range: { from:number; to:number }) {
  return editorBindings(editor.state.doc)
    .filter(binding => binding.type === 'reviewAnchor' && binding.from < range.to && binding.to > range.from)
    .map(binding => binding.reviewId);
}

function objectSelectionAppearance(editor:Editor,ranges:{from:number;to:number}[]):ReturnType<typeof selectionAppearance>{
  const samples:{marks:readonly PMMark[];from:number}[]=[];
  for(const range of ranges)editor.state.doc.nodesBetween(range.from,range.to,(node,pos)=>{if(node.isText)samples.push({marks:node.marks,from:Math.max(pos,range.from)});});
  const common=(name:string,key:string,fallback:string)=>{
    const values=samples.map(sample=>{
      const value=sample.marks.find(mark=>mark.type.name===name)?.attrs[key];
      if(value!=null)return value;
      if(name==='textStyle'&&key==='fontSize'){
        const location=editor.view.domAtPos(sample.from),element=location.node instanceof Element?location.node:location.node.parentElement;
        return element?getComputedStyle(element).fontSize:'16px';
      }
      return fallback;
    });
    return values.length&&values.every(value=>value===values[0])?String(values[0]):fallback;
  };
  return {active:['bold','italic','underline','strike','highlight'].filter(name=>samples.length&&samples.every(sample=>sample.marks.some(mark=>mark.type.name===name))).join('|'),
    color:common('textStyle','color','#4e4d47'),fontSize:common('textStyle','fontSize',''),fontFamily:common('textStyle','fontFamily','handwriting'),
    highlight:common('highlight','color','#fff2a8'),underlineColor:common('underline','color',PENCIL_COLORS[0].underline),strikeColor:common('strike','color',PENCIL_COLORS[0].strike)};
}

function selectionAppearance(editor: Editor): Pick<SelectionState, 'active' | 'color' | 'fontSize' | 'fontFamily' | 'highlight' | 'underlineColor' | 'strikeColor'> {
  const styles = editor.getAttributes('textStyle');
  const location = editor.view.domAtPos(editor.state.selection.from);
  const element = location.node instanceof Element ? location.node : location.node.parentElement;
  const renderedSize = element ? getComputedStyle(element).fontSize : '16px';
  const highlight = editor.getAttributes('highlight');
  return {
    active: ['bold', 'italic', 'underline', 'strike', 'highlight'].filter(mark => editor.isActive(mark)).join('|'),
    color: isTextColor(styles.color) ? styles.color : '#4e4d47',
    fontSize: typeof styles.fontSize === 'string' ? styles.fontSize : renderedSize,
    fontFamily: isFontFamily(styles.fontFamily) ? styles.fontFamily : 'handwriting',
    highlight: isTextColor(highlight.color) ? highlight.color : '#fff2a8',
    underlineColor: isTextColor(editor.getAttributes('underline').color) ? editor.getAttributes('underline').color : PENCIL_COLORS[0].underline,
    strikeColor: isTextColor(editor.getAttributes('strike').color) ? editor.getAttributes('strike').color : PENCIL_COLORS[0].strike,
  };
}

export default function EditorMenus({ editor, page, flush, allowEditing, pendingReviewTargets = [] }: EditorMenusProps) {
  const [portalHost,setPortalHost] = useState<HTMLElement|null>(null);
  useEffect(()=>{setPortalHost(editor?.view.dom.closest<HTMLElement>('.notebook-app') ?? document.body);},[editor]);
  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [hover, setHover] = useState<{ left: number; top: number; label: string } | null>(null);
  const selectionRef = useRef<SelectionState | null>(null);
  const [context, setContext] = useState<ContextState | null>(null);
  const contextRef = useRef<ContextState | null>(null);
  contextRef.current = context;
  const formatMenu = useRef<HTMLDivElement>(null);
  const contextMenu = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const [delivery, setDelivery] = useState<{ anchor: Anchor; from:number; to:number } | null>(null);
  const deliveryPanel = useRef<HTMLDivElement>(null);
  const typing = useRef(false);
  const [contextPosition, setContextPosition] = useState({ left: 8, top: 8 });
  const pointerSelecting = useRef(false);
  const dismissedSelection = useRef<string | null>(null);
  const dismissedObjects = useRef<ReturnType<typeof getNotebookObjectSelection> | null>(null);
  const composing = useRef(false);
  const frame = useRef(0);
  const [marking, setMarking] = useState(false);
  const [colorMenu, setColorMenu] = useState<'text' | 'highlight' | 'underline' | 'strike' | null>(null);
  const paletteMenu = useRef<HTMLDivElement>(null);
  const editable = allowEditing && page.section === 'student';
  const selectionAlreadyPending = () => {
    if (!editor || editor.isDestroyed || !selectionRef.current) return false;
    const {from,to}=selectionRef.current;
    if(from===to)return false;
    const doc=editor.getJSON(),range=selectionDocumentRange(editor.state.doc,from,to);
    return pendingPassageCovered(doc,{...range,quote:documentText(doc).slice(range.start,range.end)},[
      ...page.reviews,...pendingReviewTargets.map(item=>({id:item.reviewId,snapshot:item.snapshot,target:item.target,status:'marked' as const})),
    ]);
  };
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const flushRef = useRef(flush);
  flushRef.current = flush;

  const syncSelection = useCallback(() => {
    if (!editor || editor.isDestroyed || editor.view.composing || composing.current || pointerSelecting.current) return;
    const native = window.getSelection();
    const focusedMenu = formatMenu.current?.contains(document.activeElement) || contextMenu.current?.contains(document.activeElement) ||
      deliveryPanel.current || editor.view.dom.closest('.notebook-app')?.querySelector('.correction-explanation');
    if (focusedMenu) return;
    const objects=getNotebookObjectSelection(editor.state),ranges=notebookFormattingRanges(editor.state);
    if (dismissedObjects.current === objects) return;
    if(editableRef.current&&ranges.length&&(objects.ranges.length||objects.regionIds.length)&&
      (editor.view.dom.contains(document.activeElement)||document.activeElement===editor.view.dom.closest('.notebook-viewport'))){
      const first=ranges[0],last=ranges[ranges.length-1];
      const boxes=ranges.flatMap(range=>[editor.view.coordsAtPos(range.from),editor.view.coordsAtPos(range.to)]);
      const next:SelectionState={from:first.from,to:last.to,object:true,rangeCount:ranges.length,
        anchor:{left:Math.min(...boxes.map(box=>box.left)),right:Math.max(...boxes.map(box=>box.right)),top:Math.min(...boxes.map(box=>box.top)),bottom:Math.max(...boxes.map(box=>box.bottom))},
        ...objectSelectionAppearance(editor,ranges)};
      selectionRef.current=next;setSelection(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);return;
    }
    // A browser can retain its text range after a drawer/button takes focus.
    // That retained range must not reopen formatting over another surface.
    if (editableRef.current && !editor.view.dom.contains(document.activeElement)) {
      selectionRef.current = null; setSelection(null); return;
    }
    const { from, to, empty } = editor.state.selection;
    if (((!editableRef.current || typing.current) && empty) || !native?.rangeCount || !editor.view.dom.contains(native.anchorNode)) {
      if (!contextRef.current) { selectionRef.current = null; setSelection(null); }
      return;
    }
    if (dismissedSelection.current === `${from}:${to}`) return;
    dismissedSelection.current = null;
    const rectangle = empty ? editor.view.coordsAtPos(from) : native.getRangeAt(0).getBoundingClientRect();
    const next: SelectionState = {
      from, to, anchor: { left: rectangle.left, right: rectangle.right, top: rectangle.top, bottom: rectangle.bottom },
      ...selectionAppearance(editor),
    };
    if(!selectionRef.current || !sameEditorSelection(next, selectionRef.current)) {
      setExpanded(false); setError(''); setColorMenu(null);
    }
    selectionRef.current = next;
    setSelection(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
  }, [editor]);

  const scheduleSelection = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(syncSelection);
  }, [syncSelection]);

  const restoreSelection = useCallback(() => {
    if (!editor || editor.isDestroyed) return false;
    const range = selectionRef.current;
    if(range?.object){editor.view.dom.closest<HTMLElement>('.notebook-viewport')?.focus({preventScroll:true});return true;}
    // Re-setting an unchanged caret clears stored marks for upcoming writing.
    if (range && !sameEditorSelection(range, editor.state.selection)) editor.chain().focus(undefined, {scrollIntoView:false}).setTextSelection({ from: range.from, to: range.to }).run();
    else editor.commands.focus(undefined, {scrollIntoView:false});
    return true;
  }, [editor]);

  const payload = useCallback((withCorrections: boolean) => {
    if (!editor || editor.isDestroyed) throw new Error('This page is no longer open.');
    flush();
    const content = editor.getJSON();
    const range = !editor.state.selection.empty ? selectionDocumentRange(editor.state.doc, editor.state.selection.from, editor.state.selection.to) : undefined;
    // The editable document and its original review records are the authority.
    // Synthetic combined reviews would replace persistent annotation IDs.
    const visiblePage = { ...page, content };
    const objects=notebookFormattingRanges(editor.state);
    if(objects.length){
      const parts=objects.map(range=>clipboardContents(visiblePage,withCorrections,selectionDocumentRange(editor.state.doc,range.from,range.to)));
      return {text:parts.map(part=>part.text).join('\n'),html:parts.map(part=>part.html).join('<br>')};
    }
    return clipboardContents(visiblePage, withCorrections, range);
  }, [editor, page, flush]);
  const payloadRef = useRef(payload);
  payloadRef.current = payload;

  const copy = useCallback(async (withCorrections: boolean) => {
    try {
      restoreSelection();
      const contents = payload(withCorrections);
      await writeClipboard(contents);
      setContext(null);
    } catch (error) { notice(error instanceof Error ? error.message : 'Copy was not allowed by this browser.', true); }
  }, [payload, restoreSelection]);

  const cut = useCallback(async () => {
    if (!editor || !editable || !selectionRef.current) return;
    if(selectionRef.current.object)return;
    try {
      restoreSelection();
      const original = editor.state.doc;
      const originalSelection = { from: editor.state.selection.from, to: editor.state.selection.to };
      await writeClipboard(payload(true));
      if (editor.isDestroyed || !editor.state.doc.eq(original) || !sameEditorSelection(originalSelection, editor.state.selection)) throw new Error('The writing or selection changed before cut finished. Nothing was removed.');
      editor.chain().focus(undefined, {scrollIntoView:false}).deleteSelection().run();
      flush();
      setContext(null); setSelection(null); selectionRef.current = null;
    } catch (error) { notice(error instanceof Error ? error.message : 'Cut was not allowed. Nothing was removed.', true); }
  }, [editor, editable, restoreSelection, payload, flush]);

  const paste = useCallback(async () => {
    if (!editor || !editable) return;
    if(selectionRef.current?.object)return;
    try {
      restoreSelection();
      const original = editor.state.doc;
      const originalSelection = { from: editor.state.selection.from, to: editor.state.selection.to };
      let html = '', text = '';
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
          if (item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
          if (html || text) break;
        }
      } else if (navigator.clipboard?.readText) text = await navigator.clipboard.readText();
      else throw new Error('Clipboard reading is unavailable.');
      if (!html && !text) throw new Error('The clipboard does not contain text.');
      if (editor.isDestroyed || !editor.state.doc.eq(original) || !sameEditorSelection(originalSelection, editor.state.selection)) throw new Error('The writing or selection changed before paste finished. Use the system Paste command.');
      editor.chain().focus(undefined, {scrollIntoView:false}).setTextSelection(originalSelection).run();
      const pasted = html ? editor.view.pasteHTML(html) : editor.view.pasteText(text);
      if (!pasted) throw new Error('This clipboard content could not be pasted.');
      flush(); setContext(null);
    } catch (error) {
      const changed = error instanceof Error && error.message.startsWith('The writing or selection changed');
      notice(changed ? error.message : 'Paste is blocked or unavailable. Use Ctrl/⌘+V or your system Paste command.', true);
    }
  }, [editor, editable, restoreSelection, flush]);

  const mark = async () => {
    const saved = selectionRef.current;
    if (!editor || !editable || !saved || saved.object || marking || editor.view.composing) return;
    setMarking(true);
    setError('');
    try {
      if(!restoreSelection())return;
      if(selectionAlreadyPending())return;
      const target = reviewTargetForSelection(editor);
      if (!target) {
        setContext(null); setSelection(saved); setError('Start and end on a character.');
        return;
      }
      flush();
      setContext(null); setSelection(saved);
      await markForReview(page.id, target);
      if (editor.isDestroyed || !selectionRef.current || editor.view.composing ||
          !sameEditorSelection(saved, editor.state.selection)) return;
      // Keep the learner's next edit from inadvertently replacing the passage.
      // Never move a caret that has changed while the write was in flight.
      editor.commands.setTextSelection(saved.to);
      dismissedSelection.current = `${saved.to}:${saved.to}`;
      setDelivery(saved);
      setContext(null); setColorMenu(null);
      setSelection(null); selectionRef.current=null;
    } catch (error) {
      if (!editor.isDestroyed && selectionRef.current) {
        setContext(null); setSelection(selectionRef.current);
        setError(error instanceof Error ? error.message : 'Couldn’t save. Keep this page open.');
      }
    }
    finally { setMarking(false); }
  };

  const format = useCallback((action: (current: Editor) => void, objectMark?:{name:string;attrs:Record<string,unknown>|null;toggle?:boolean}) => {
    if (!editor || !editable || !selectionRef.current) return;
    const focused = document.activeElement instanceof HTMLElement && formatMenu.current?.contains(document.activeElement) ? document.activeElement : null;
    const returnFocus = focused && paletteMenu.current?.contains(focused)
      ? formatMenu.current?.querySelector<HTMLButtonElement>(`[aria-label="${paletteLabel(colorMenu)}"]`) : focused;
    if(selectionRef.current.object){
      if(!objectMark)return;
      const tr=formatNotebookObjectSelection(editor.state,objectMark.name,objectMark.attrs,objectMark.toggle);
      if(tr)editor.view.dispatch(tr);
    }else{restoreSelection(); action(editor);}
    flush();
    const current = selectionRef.current;
    if (current) {
      const next = { ...current, ...(current.object?objectSelectionAppearance(editor,notebookFormattingRanges(editor.state)):selectionAppearance(editor)) };
      selectionRef.current = next; setSelection(next);
    }
    scheduleSelection();
    // Keyboard activation and native selects keep their place in the toolbar;
    // mouse formatting continues to leave the caret in the writing surface.
    if (returnFocus) requestAnimationFrame(() => {
      if (!editor.isDestroyed && returnFocus.isConnected && (editor.view.dom.contains(document.activeElement) || formatMenu.current?.contains(document.activeElement))) returnFocus.focus({ preventScroll: true });
    });
  }, [editor, editable, restoreSelection, flush, scheduleSelection, colorMenu]);

  useEffect(() => {
    setHover(null); setContext(null); setSelection(null); setColorMenu(null); setDelivery(null); selectionRef.current = null;
    if (!editor) return;
    const dom = editor.view.dom;
    const resetOptions = () => { setDelivery(null); setExpanded(false); setError(''); setColorMenu(null); };
    const onPointerDown = () => { typing.current = false; pointerSelecting.current = true; dismissedSelection.current = null; setHover(null); setContext(null); setSelection(null); resetOptions(); };
    const clearHover = () => setHover(null);
    const onHover = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || pointerSelecting.current || composing.current) { clearHover(); return; }
      // Hit-test actual text, so empty paper stays quiet. Never move the selection.
      let range: Range | null = null;
      if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(event.clientX, event.clientY);
      else {
        const position = (document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }).caretPositionFromPoint?.(event.clientX, event.clientY);
        if (position) { range = document.createRange(); range.setStart(position.offsetNode, position.offset); }
      }
      const node = range?.startContainer;
      if (!range || !node || node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim() || !dom.contains(node)) { clearHover(); return; }
      const offset = Math.min(range.startOffset, node.textContent.length - 1);
      let rect: DOMRect | null = null;
      for (const index of [offset, offset - 1]) {
        if (index < 0) continue;
        range.setStart(node, index); range.setEnd(node, index + 1);
        const candidate = range.getBoundingClientRect();
        if (event.clientX >= candidate.left - 2 && event.clientX <= candidate.right + 2 && event.clientY >= candidate.top && event.clientY <= candidate.bottom) { rect = candidate; break; }
      }
      if (!rect) { clearHover(); return; }
      const style = getComputedStyle(node.parentElement!);
      const family = /Arial|Yu Gothic/i.test(style.fontFamily) ? 'Sans' : /Georgia|Yu Mincho/i.test(style.fontFamily) ? 'Serif' : 'Handwriting';
      const label = `${family} · ${parseFloat(style.fontSize)}px`;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - 180));
      const top = rect.top >= 38 ? rect.top - 32 : rect.bottom + 6;
      setHover(previous => previous?.label === label && previous.left === left && previous.top === top ? previous : { left, top, label });
    };
    const onPointerUp = () => { pointerSelecting.current = false; scheduleSelection(); };
    const onCaretActivated = () => {
      typing.current = false;
      dismissedSelection.current = null;
      pointerSelecting.current = false;
      resetOptions();
      scheduleSelection();
    };
    const hideWhileTyping = () => {
      typing.current = true;
      setHover(null); setContext(null); setSelection(null); selectionRef.current = null;
      resetOptions();
    };
    const startComposition = () => { composing.current = true; hideWhileTyping(); };
    const endComposition = () => { composing.current = false; scheduleSelection(); };
    const openContext = (event: MouseEvent) => {
      if (editor.view.composing || composing.current) return;
      event.preventDefault();
      pointerSelecting.current = false;
      const { from, to, empty } = editor.state.selection;
      const objects=notebookFormattingRanges(editor.state);
      if(objects.length){
        const start=editor.view.coordsAtPos(objects[0].from),end=editor.view.coordsAtPos(objects[objects.length-1].to);
        selectionRef.current={from:objects[0].from,to:objects[objects.length-1].to,object:true,anchor:{left:start.left,right:end.right,top:start.top,bottom:end.bottom},...objectSelectionAppearance(editor,objects)};
      }else if (!empty) {
        const start = editor.view.coordsAtPos(from), end = editor.view.coordsAtPos(to);
        selectionRef.current = { from, to, anchor: { left: start.left, right: end.right, top: start.top, bottom: end.bottom }, ...selectionAppearance(editor) };
      } else selectionRef.current = null;
      setContext({ left: event.clientX, top: event.clientY });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || editor.view.composing || event.keyCode === 229) return;
      if (event.key === 'Escape') { dismissedSelection.current = `${editor.state.selection.from}:${editor.state.selection.to}`; setContext(null); setSelection(null); resetOptions(); }
      if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') {
        typing.current = false; setDelivery(null);
      }
      if (event.key === 'F10' && event.altKey) {
        event.preventDefault(); onCaretActivated();
        requestAnimationFrame(() => formatMenu.current?.querySelector('button')?.focus({ preventScroll:true }));
      }
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        const at = editor.view.coordsAtPos(editor.state.selection.from);
        openContext({ preventDefault() {}, clientX: at.left, clientY: at.bottom } as MouseEvent);
      }
    };
    const onCopy = (event: ClipboardEvent) => {
      if (!event.clipboardData) return;
      event.preventDefault();
      try { const value = payloadRef.current(true); event.clipboardData.setData('text/plain', value.text); event.clipboardData.setData('text/html', value.html); }
      catch (error) { notice(error instanceof Error ? error.message : 'Copy failed.', true); }
    };
    const onCut = (event: ClipboardEvent) => {
      if(notebookFormattingRanges(editor.state).length){event.preventDefault();return;}
      if (!editableRef.current || editor.state.selection.empty || !event.clipboardData) return;
      event.preventDefault();
      try {
        const value = payloadRef.current(true);
        event.clipboardData.setData('text/plain', value.text); event.clipboardData.setData('text/html', value.html);
        editor.commands.deleteSelection(); flushRef.current();
      } catch (error) { notice(error instanceof Error ? error.message : 'Cut failed. Nothing was removed.', true); }
    };
    const dismissOutside = () => {
      dismissedSelection.current = `${editor.state.selection.from}:${editor.state.selection.to}`;
      setContext(null); setSelection(null); resetOptions(); selectionRef.current = null;
    };
    const outside = (event: PointerEvent | FocusEvent) => {
      const target = event.target as Node;
      if (!formatMenu.current?.contains(target) && !contextMenu.current?.contains(target) && !deliveryPanel.current?.contains(target) && !dom.contains(target)) {
        dismissOutside();
      }
    };
    const onWritingScroll = (event:Event) => {
      if (event.target !== dom.closest('.canvas-viewport') && event.target !== dom.closest('.writing-scroll') && event.target !== document) return;
      // Floating controls dismiss; writing annotations themselves scroll natively.
      dismissedSelection.current = `${editor.state.selection.from}:${editor.state.selection.to}`;
      setHover(null); dismissOutside();
    };
    const openPending = (element: Element) => {
      if (editor.view.composing || !editor.state.selection.empty || !editableRef.current) return;
      const target = element.closest<HTMLElement>('.review-pending-passage');
      if (!target || element.closest('[data-correction-id]')) return;
      const binding = editorBindings(editor.state.doc).find(item =>
        item.type === 'reviewAnchor' && item.reviewId === target.dataset.reviewId);
      if (!binding) return;
      dismissOutside();
      setDelivery({ from:binding.from, to:binding.to, anchor:target.getBoundingClientRect() });
    };
    const onEditorLayout = () => { setHover(null); if(notebookFormattingRanges(editor.state).length){dismissedSelection.current=null;scheduleSelection();}else dismissOutside(); };
    dom.addEventListener('pointerdown', onPointerDown);
    const stopInkClick = observeInkClick(dom,openPending);
    dom.addEventListener('beforeinput', hideWhileTyping);
    dom.addEventListener('notebook:hide-formatting',dismissOutside);
    dom.addEventListener('notebook:caret-activated', onCaretActivated);
    dom.addEventListener('pointermove', onHover);
    dom.addEventListener('pointerleave', clearHover);
    dom.addEventListener('keydown', clearHover);
    window.addEventListener('scroll', clearHover, true);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    dom.addEventListener('compositionstart', startComposition);
    dom.addEventListener('compositionend', endComposition);
    dom.addEventListener('contextmenu', openContext);
    dom.addEventListener('keydown', onKey);
    dom.addEventListener('copy', onCopy, true);
    dom.addEventListener('cut', onCut, true);
    document.addEventListener('selectionchange', scheduleSelection);
    window.addEventListener('resize', scheduleSelection);
    window.addEventListener('scroll', onWritingScroll, true);
    window.addEventListener('notebook:canvas-layout', onEditorLayout);
    editor.on('selectionUpdate', scheduleSelection);
    editor.on('transaction', scheduleSelection);
    return () => {
      cancelAnimationFrame(frame.current);
      dom.removeEventListener('pointerdown', onPointerDown);
      stopInkClick();
      dom.removeEventListener('beforeinput', hideWhileTyping);
      dom.removeEventListener('notebook:hide-formatting',dismissOutside);
      dom.removeEventListener('notebook:caret-activated', onCaretActivated);
      dom.removeEventListener('pointermove', onHover);
      dom.removeEventListener('pointerleave', clearHover);
      dom.removeEventListener('keydown', clearHover);
      window.removeEventListener('scroll', clearHover, true);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      dom.removeEventListener('compositionstart', startComposition);
      dom.removeEventListener('compositionend', endComposition);
      dom.removeEventListener('contextmenu', openContext);
      dom.removeEventListener('keydown', onKey);
      dom.removeEventListener('copy', onCopy, true);
      dom.removeEventListener('cut', onCut, true);
      document.removeEventListener('selectionchange', scheduleSelection);
      window.removeEventListener('resize', scheduleSelection);
      window.removeEventListener('scroll', onWritingScroll, true);
      window.removeEventListener('notebook:canvas-layout', onEditorLayout);
      editor.off('selectionUpdate', scheduleSelection);
      editor.off('transaction', scheduleSelection);
    };
  }, [editor, scheduleSelection]);

  const activeIds = delivery && editor && !editor.isDestroyed ? pendingAt(editor, delivery) : [];
  const local = pendingReviewTargets.some(item => activeIds.includes(item.reviewId));
  const delivered = page.reviews.some(item => item.status === 'marked' && activeIds.includes(item.id));
  const showDelivery = !!delivery && (local || delivered);
  const isCaret = selection?.from === selection?.to;
  const end = editor && !editor.isDestroyed && editor.state.selection.$to;
  const roomAfter = end && !selection?.object && !isCaret &&
    (end.parentOffset === end.parent.content.size || end.nodeAfter?.type.name === 'hardBreak');
  useAnchoredPanel(formatMenu, context || showDelivery ? null : selection?.anchor, !!roomAfter);
  useAnchoredPanel(deliveryPanel, showDelivery ? delivery.anchor : null, true);
  useEffect(() => {
    if (!showDelivery) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
      event.preventDefault(); event.stopPropagation();
      setDelivery(null); editor?.view.focus();
    };
    document.addEventListener('keydown', close, true);
    return () => document.removeEventListener('keydown', close, true);
  },[showDelivery,editor]);
  useLayoutEffect(() => {
    if (colorMenu) paletteMenu.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [colorMenu]);
  useLayoutEffect(() => {
    if (!context || !contextMenu.current) return;
    const rect = contextMenu.current.getBoundingClientRect();
    setContextPosition({
      left: Math.max(8, Math.min(context.left, window.innerWidth - rect.width - 8)),
      top: Math.max(8, Math.min(context.top, (window.visualViewport?.height ?? window.innerHeight) - rect.height - 8)),
    });
    contextMenu.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [context]);

  function menuKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!contextMenu.current) return;
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      if (editor) dismissedSelection.current = `${editor.state.selection.from}:${editor.state.selection.to}`;
      setContext(null); setSelection(null); restoreSelection(); return;
    }
    const buttons = Array.from(contextMenu.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? (index + 1) % buttons.length : event.key === 'ArrowUp' ? (index - 1 + buttons.length) % buttons.length : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : -1;
    if (next >= 0) { event.preventDefault(); buttons[next]?.focus(); }
  }
  function finishFormatting() {
    if (!selection || !editor || editor.isDestroyed) return;
    if (selection.object) dismissedObjects.current = getNotebookObjectSelection(editor.state);
    dismissedSelection.current = `${selection.from}:${selection.to}`;
    setColorMenu(null); setExpanded(false); setSelection(null);
    restoreSelection();
  }
  const active = (name: string) => selection?.active.split('|').includes(name) ?? false;
  const hasSelection = !!selectionRef.current && selectionRef.current.to > selectionRef.current.from;
  const alreadyPending = hasSelection && !selectionRef.current?.object && selectionAlreadyPending();
  const bold = <button type="button" className="format-toggle" aria-label="Bold" title="Bold" aria-pressed={active('bold')} onMouseDown={event => event.preventDefault()} onClick={() => format(current => { current.commands.toggleBold(); },{name:'bold',attrs:{},toggle:true})}><Bold size={18} /></button>;
  const highlight = <button type="button" className="format-color-trigger" aria-label="Highlight color" title="Highlight selected text" aria-haspopup="menu" aria-expanded={colorMenu === 'highlight'} onMouseDown={event => event.preventDefault()} onClick={() => setColorMenu(menu => menu === 'highlight' ? null : 'highlight')}><Highlighter size={18} /></button>;
  const menus = <>
    {hover && !selection && !context && !showDelivery && <div className="text-style-hint" role="tooltip" style={{ left: hover.left, top: hover.top }}>{hover.label}</div>}
    {showDelivery && <div ref={deliveryPanel} className="review-delivery" role="dialog" aria-label="Review status">
      <div className="review-heading">
        {local ? <CloudOff size={18}/> : <Clock3 size={18}/>}
        <strong role="status">{local ? 'Queued on this device' : 'Waiting for teacher'}</strong>
        <button type="button" aria-label="Close review status" onClick={() => { setDelivery(null); editor?.view.focus(); }}><X size={16}/></button>
      </div>
      <p>{local ? delivered
        ? 'Part of this selection is in the teacher’s queue. The rest will follow when this device syncs.'
        : 'This passage will join the teacher’s queue when this device syncs. You can keep writing.'
        : 'This passage is in the queue. Ask your teacher to review it when you’re ready.'}</p>
      <div className="review-actions">Already marked</div>
    </div>}
    {selection && editable && !context && !showDelivery && <div ref={formatMenu}
      className={`selection-format-menu${isCaret ? ' is-caret' : ''}${expanded ? ' is-expanded' : ''}`}
      role="toolbar" aria-label="Format writing" aria-orientation="horizontal" onKeyDown={event => {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation();
        if (colorMenu) { const kind = colorMenu; setColorMenu(null); formatMenu.current?.querySelector<HTMLButtonElement>(`[aria-label="${paletteLabel(kind)}"]`)?.focus(); }
        else if (expanded) { setExpanded(false); formatMenu.current?.querySelector<HTMLButtonElement>('.format-disclosure')?.focus(); }
        else finishFormatting();
        return;
      }
      if (event.defaultPrevented || event.target instanceof HTMLSelectElement || paletteMenu.current?.contains(event.target as Node)) return;
      const controls = Array.from(formatMenu.current?.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled)') ?? []).filter(control => control.offsetWidth && !paletteMenu.current?.contains(control));
      const index = controls.indexOf(document.activeElement as HTMLElement);
      const next = event.key === 'ArrowRight' ? (index + 1) % controls.length : event.key === 'ArrowLeft' ? (index - 1 + controls.length) % controls.length : event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1 : -1;
      if (next >= 0 && controls.length) { event.preventDefault(); event.stopPropagation(); controls[next]?.focus({ preventScroll: true }); }
    }}>
      <div className="format-primary">
        <button type="button" className="format-disclosure" aria-label="Writing style" aria-expanded={expanded}
          onMouseDown={event => event.preventDefault()} onClick={() => { setColorMenu(null); setExpanded(!expanded); }}>
          Aa <small>{selection.fontSize.replace('px','') || '–'}</small><ChevronDown size={15}/>
        </button>
        {!isCaret && <>
          <span className="format-divider"/>
          <div className="quick-bold">{bold}</div>
          {highlight}
          {!selection.object && <>
            <span className="format-divider"/>
            {alreadyPending && <button type="button" className="format-toggle" aria-label="Check review status" title="Check review status"
              onMouseDown={event => event.preventDefault()} onClick={() => setDelivery(selection)}><Clock3 size={18}/></button>}
            <button type="button" className="selection-review-action" disabled={marking || alreadyPending}
              onMouseDown={event => event.preventDefault()} onClick={() => void mark()}>
              {!alreadyPending && <Flag size={16}/>}
              {marking ? 'Saving passage…' : alreadyPending ? 'Already marked' : 'Mark for review'}
            </button>
          </>}
          {selection.object && <small className="format-count">{selection.rangeCount} {selection.rangeCount === 1 ? 'range' : 'ranges'}</small>}
          {selection.object && <button type="button" className="format-done" onClick={finishFormatting}>Done</button>}
        </>}
      </div>
      {expanded && <div className="format-extra">
        <select className="format-family-select" aria-label="Font family" value={selection.fontFamily} onChange={event => { const value = event.currentTarget.value; if (isFontFamily(value)) format(current => { current.commands.setMark('textStyle', { fontFamily: value }); },{name:'textStyle',attrs:{fontFamily:value}}); }}>{FONT_FAMILIES.map(family => <option key={family.value} value={family.value}>{family.name}</option>)}</select>
        <select className="format-size-select" aria-label="Font size" value={selection.fontSize} onChange={event => { const value = event.currentTarget.value || null; format(current => { current.commands.setMark('textStyle', { fontSize: value }); },{name:'textStyle',attrs:{fontSize:value}}); }}><option value="">Size</option>{FONT_SIZES.map(size => <option key={size} value={size}>{size.slice(0, -2)}</option>)}</select>
        {isCaret ? bold : <div className="compact-bold">{bold}</div>}
        <button type="button" className="format-toggle" aria-label="Italic" title="Italic" aria-pressed={active('italic')} onMouseDown={event => event.preventDefault()} onClick={() => format(current => { current.commands.toggleItalic(); },{name:'italic',attrs:{},toggle:true})}><Italic size={18} /></button>
        <button type="button" className="format-toggle format-color-trigger" style={{ color:active('underline') ? selection.underlineColor : undefined }} aria-label="Underline" title="Underline" aria-pressed={active('underline')} onMouseDown={event => event.preventDefault()} aria-haspopup="menu" aria-expanded={colorMenu === 'underline'} onClick={() => setColorMenu(menu => menu === 'underline' ? null : 'underline')}><Underline size={18} /><ChevronDown size={10} /></button>
        <button type="button" className="format-toggle format-color-trigger" style={{ color:active('strike') ? selection.strikeColor : undefined }} aria-label="Strikethrough" title="Strikethrough" aria-pressed={active('strike')} onMouseDown={event => event.preventDefault()} aria-haspopup="menu" aria-expanded={colorMenu === 'strike'} onClick={() => setColorMenu(menu => menu === 'strike' ? null : 'strike')}><Strikethrough size={18} /><ChevronDown size={10} /></button>
        <button type="button" className="format-color-trigger" aria-label="Text color" title="Text color" aria-haspopup="menu" aria-expanded={colorMenu === 'text'} onMouseDown={event => event.preventDefault()} onClick={() => setColorMenu(menu => menu === 'text' ? null : 'text')}><span style={{ color: selection.color }}>A</span><ChevronDown size={10} /></button>
        {isCaret && highlight}
      </div>}
      {selection.object && <small className="format-hint">Use Text to highlight one passage for review.</small>}
      {error && <div className="format-error" role="alert">{error}</div>}
      {colorMenu && <div ref={paletteMenu} className="format-color-palette" role="menu" aria-label={`${paletteLabel(colorMenu)} options`} onKeyDown={event => {
        if (!paletteMenu.current) return;
        const options = Array.from(paletteMenu.current.querySelectorAll<HTMLButtonElement>('button'));
        const index = options.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? (index + 1) % options.length : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? (index - 1 + options.length) % options.length : event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : -1;
        if (next >= 0) { event.preventDefault(); options[next]?.focus(); }
      }}>
        {(colorMenu === 'highlight'
          ? COLOR_PALETTE.map(option => ({ name:option.name, value:option.highlight }))
          : [...(colorMenu === 'underline' || colorMenu === 'strike' ? [{ name:'None', value:null }] : []), ...PENCIL_COLORS.map(option => ({ name:option.name, value:colorMenu === 'underline' ? option.underline : colorMenu === 'strike' ? option.strike : option.text }))]
        ).map(option => {
          const { value } = option;
          const mark = colorMenu === 'underline' ? 'underline' : colorMenu === 'strike' ? 'strike' : 'highlight';
          const currentColor = mark === 'underline' ? selection.underlineColor : mark === 'strike' ? selection.strikeColor : selection.highlight;
          const checked = colorMenu === 'text' ? value ? selection.color === value : selection.color === '#4e4d47' : value ? active(mark) && currentColor === value : !active(mark);
          return <button type="button" className="format-palette-option" role="menuitemradio" aria-checked={checked} aria-label={`${option.name} ${colorMenu}`} key={option.name} onMouseDown={event => event.preventDefault()} onClick={() => {
            const kind = colorMenu;
            format(current => {
              if (kind === 'text') current.commands.setMark('textStyle', { color:value });
              else if (kind) { const type = kind === 'highlight' ? 'highlight' : kind === 'underline' ? 'underline' : 'strike'; if (value) current.commands.setMark(type,{ color:value }); else current.commands.unsetMark(type); }
            },{name:kind==='text'?'textStyle':kind==='underline'?'underline':kind==='strike'?'strike':'highlight',attrs:kind==='text'?{color:value}:value?{color:value}:null});
            setColorMenu(null);
          }}><span className="format-palette-swatch" style={colorMenu === 'highlight' ? { backgroundColor:value || 'transparent' } : { color:value || 'inherit' }}>{colorMenu === 'underline' ? 'U' : colorMenu === 'strike' ? 'S' : 'A'}</span><span>{option.name}</span></button>;
        })}
      </div>}
    </div>}
    {context && <div ref={contextMenu} className="editor-context-menu" role="menu" aria-label="Writing actions" onKeyDown={menuKey} style={{ position: 'fixed', ...contextPosition }}>
      <button type="button" className="editor-context-item" role="menuitem" onClick={() => void copy(true)}><Copy size={15} /><span>Copy</span><small className="editor-menu-shortcut">Ctrl/⌘ C</small></button>
      <button type="button" className="editor-context-item" role="menuitem" onClick={() => void copy(false)}><Copy size={15} /><span>Copy without corrections</span></button>
      <button type="button" className="editor-context-item" role="menuitem" disabled={!editable || !hasSelection || selectionRef.current?.object} onClick={() => void cut()}><Scissors size={15} /><span>Cut</span><small className="editor-menu-shortcut">Ctrl/⌘ X</small></button>
      <button type="button" className="editor-context-item" role="menuitem" disabled={!editable || selectionRef.current?.object} onClick={() => void paste()}><Clipboard size={15} /><span>Paste</span><small className="editor-menu-shortcut">Ctrl/⌘ V</small></button>
      <button type="button" className="editor-context-item" role="menuitem" onClick={() => { editor?.chain().focus(undefined, {scrollIntoView:false}).selectAll().run(); setContext(null); scheduleSelection(); }}><ScanText size={15} /><span>Select all</span><small className="editor-menu-shortcut">Ctrl/⌘ A</small></button>
      <hr />
      {editable && hasSelection && <button type="button" className="editor-context-item" role="menuitem" disabled={marking || alreadyPending || selectionRef.current?.object} onClick={() => void mark()}><Flag size={15} /><span>{marking ? 'Saving passage…' : alreadyPending ? 'Already marked' : 'Mark for review'}</span></button>}
    </div>}
  </>;
  return portalHost ? createPortal(menus,portalHost) : menus;
}
