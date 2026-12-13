'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Image from '@tiptap/extension-image';
import { Heading1, Heading2, List, ListOrdered, Quote, Pilcrow } from 'lucide-react';
import type { DocNode, Page, ReviewTarget } from '../lib/model.ts';
import { Highlight, TextStyle, PencilColors } from '../lib/editor-formatting.ts';
import { handlePlainWritingEnter, prepareSlashCommand, slashQueryAtSelection } from '../lib/plain-writing.ts';
import { AnnotationDocument, AnnotationEditing, CorrectionAnchor, CorrectionPoint, ReviewAnchor, editorBindings, seedAnnotationTransaction, type EditorBinding } from '../lib/annotation-editor.ts';
import EditorMenus from './editor-menus';
import WritingCaret from './writing-caret';
import CorrectionOverlay from './correction-overlay';
import PencilStrokeLayer from './pencil-stroke-layer';
import CanvasSurface from './canvas-surface';
import { CanvasRegion, CanvasDocument, NotebookFlow, NotebookDocument } from './canvas-region';
import { ensureCanvasDocument, flattenCanvasDocument, ensureNotebookDocument, flattenNotebookDocument } from '../lib/canvas.ts';
import { editorScale } from '../lib/editor-coordinates.ts';
import { handleNotebookVerticalNavigation, type NotebookVerticalNavigationMemory } from '../lib/notebook-vertical-navigation.ts';

export { copyPage } from '../lib/clipboard.ts';

export interface PageEditorProps {
  page: Page;
  canvas?: boolean;
  onEditor?: (editor:Editor|null) => void;
  readOnly: boolean;
  onChange: (doc: DocNode) => void;
  showCorrections: boolean;
  onInsertChild?: () => void;
  pendingReviewTargets?: { pageId: string; reviewId: string; target: ReviewTarget; snapshot: DocNode }[];
}

type MarkedTarget = { reviewId: string; reviewed: boolean; local?: boolean };
type ReviewMarkerState = { targets: MarkedTarget[]; decorations: DecorationSet };
const reviewMarkerKey = new PluginKey<ReviewMarkerState>('notebook-review-targets');

function reviewCheckDecorations(doc: ProseMirrorNode, targets: MarkedTarget[]): DecorationSet {
  const pending = new Map(targets.filter(target => !target.reviewed).map(target => [target.reviewId,target]));
  const passages: Decoration[] = [];
  doc.descendants((node, position) => {
    if (!node.isText && node.type.name !== 'hardBreak') return;
    for (const mark of node.marks) {
      if (mark.type.name === 'reviewAnchor' && pending.has(mark.attrs.reviewId)) {
        passages.push(Decoration.inline(position, position + node.nodeSize, {
          class: 'review-pending-passage', title: pending.get(mark.attrs.reviewId)?.local ? 'Queued on this device' : 'Waiting for teacher',
          'data-review-id': mark.attrs.reviewId,
        }));
      }
    }
  });
  const positions = new Map<number, MarkedTarget>();
  const bindings = editorBindings(doc);
  const withCorrections = new Set(bindings.filter(item => item.type !== 'reviewAnchor').map(item => item.reviewId));
  for (const binding of bindings) {
    if (binding.type !== 'reviewAnchor') continue;
    const target = targets.find(target => target.reviewId === binding.reviewId);
    if (target?.reviewed) positions.set(binding.to, target);
  }
  return DecorationSet.create(doc, [...passages, ...[...positions].map(([position, target]) => Decoration.widget(position, () => {
    const interactive = withCorrections.has(target.reviewId);
    const check = document.createElement(interactive ? 'button' : 'span');
    if (check instanceof HTMLButtonElement) check.type = 'button';
    check.className = `review-selection-check${target.reviewed ? ' is-reviewed' : ''}`;
    check.textContent = '✓';
    check.contentEditable = 'false';
    check.title = interactive ? 'Reviewed passage. Open teacher’s note' : 'Reviewed passage. No changes';
    if (!interactive) check.setAttribute('role', 'img');
    const next = doc.resolve(position).nodeAfter;
    if (!next || next.type.name === 'hardBreak') check.classList.add('at-line-end');
    check.setAttribute('aria-label', check.title);
    check.setAttribute('data-review-id', target.reviewId);
    return check;
  }, {
    side: 1,
    key: target.reviewId + ':' + withCorrections.has(target.reviewId) + ':' + doc.resolve(position).nodeAfter?.type.name,
    // Enter on a keyboard-focused check must never insert a newline in the draft.
    stopEvent: event => event.target instanceof HTMLButtonElement,
    ignoreSelection: true,
  }))]);
}

const ReviewChecks = Extension.create({
  name: 'notebookReviewChecks',
  addProseMirrorPlugins() {
    return [new Plugin<ReviewMarkerState>({
      key: reviewMarkerKey,
      state: {
        init: () => ({ targets: [], decorations: DecorationSet.empty }),
        apply(transaction, previous) {
          const targets = transaction.getMeta(reviewMarkerKey) as MarkedTarget[] | undefined;
          if (targets !== undefined) return { targets, decorations: reviewCheckDecorations(transaction.doc, targets) };
          return transaction.docChanged ? { targets: previous.targets, decorations: reviewCheckDecorations(transaction.doc, previous.targets) } : previous;
        },
      },
      props: { decorations(state) { return reviewMarkerKey.getState(state)?.decorations; } },
    })];
  },
});

const InkImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      strokes: { default: null, rendered: false },
    };
  },
  parseHTML() { return [{ tag: 'img[src^="data:image/png;base64,"]' }]; },
}).configure({ allowBase64: true, HTMLAttributes: { class: 'ink-block' } });

type SlashMenu = { from: number; to: number; query: string; left: number; top: number };

function EditorSession({ page, readOnly, onChange, showCorrections, pendingReviewTargets = [], canvas = false, onEditor }: PageEditorProps) {
  const markedTargets = useMemo(() => {
    const targets = new Map<string, MarkedTarget>();
    for (const item of pendingReviewTargets) targets.set(item.reviewId, { reviewId:item.reviewId, reviewed:false, local:true });
    for (const item of page.reviews) if (item.target) targets.set(item.id, { reviewId:item.id, reviewed:item.status === 'reviewed' });
    return [...targets.values()];
  }, [page.reviews, pendingReviewTargets]);
  const editable = !readOnly;
  const legacyRegionId = useRef(crypto.randomUUID());
  const canvasMode = useRef(canvas); canvasMode.current = canvas;
  const userEdited = useRef(false);
  const contentForView = useCallback((doc:DocNode) => canvas ? ensureCanvasDocument(doc,{regionId:legacyRegionId.current}) : ensureNotebookDocument(doc),[canvas]);
  const callbackRef = useRef(onChange);
  callbackRef.current = onChange;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyEditor = useRef<Editor | null>(null);
  const lastEmittedDocument = useRef(JSON.stringify(page.content));
  const editorRef = useRef<Editor | null>(null);
  const verticalNavigation = useRef<NotebookVerticalNavigationMemory>({goal:null});
  const rootRef = useRef<HTMLDivElement>(null);
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const [slash, setSlash] = useState<SlashMenu | null>(null);
  const slashMenuActive = useRef(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [bindings, setBindings] = useState<EditorBinding[]>([]);
  const [announcement, setAnnouncement] = useState('');

  const flush = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const pending = dirtyEditor.current;
    dirtyEditor.current = null;
    if (pending && !pending.isDestroyed) {
      const doc = pending.getJSON() as DocNode;
      const serialized = JSON.stringify(doc);
      if (serialized !== lastEmittedDocument.current) {
        lastEmittedDocument.current = serialized;
        callbackRef.current(canvasMode.current ? flattenCanvasDocument(doc) : flattenNotebookDocument(doc));
      }
    }
  }, []);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ document:false,trailingNode:false, heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, protocols: ['https', 'http', 'mailto'] } }),
      Placeholder.configure({ placeholder: readOnly || canvas ? '' : 'Write here…' }),
      InkImage,
      AnnotationDocument,
      CanvasRegion,
      ...(canvas ? [CanvasDocument] : [NotebookDocument,NotebookFlow]),
      CorrectionAnchor,
      CorrectionPoint,
      ReviewAnchor,
      AnnotationEditing,
      ReviewChecks,
      TextStyle,
      PencilColors,
      Highlight,
    ],
    content: contentForView(page.content),
    editable,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: 'notebook-writing', spellcheck: 'false', role: 'textbox', 'aria-multiline': 'true', 'aria-readonly': String(!editable), 'aria-label': readOnly ? 'Teacher’s page, read only' : 'Your page', 'data-testid': 'page-writing' },
      handlePaste(_view, event) {
        // Files belong in Sources. Existing ink blocks still render, while
        // new handwriting input is deferred for this browser iteration.
        if (Array.from(event.clipboardData?.items ?? []).some(item => item.kind === 'file')) {
          setAnnouncement('Attach files in Sources.');
          return true;
        }
        return false;
      },
      handleKeyDown(view, event) {
        if (!editableRef.current) return false;
        if(slashMenuActive.current&&['ArrowUp','ArrowDown'].includes(event.key)){verticalNavigation.current.goal=null;return false;}
        if(editorRef.current&&handleNotebookVerticalNavigation(editorRef.current,event,verticalNavigation.current))return true;
        return handlePlainWritingEnter(view.state, event, view.dispatch, view.composing);
      },
    },
    onUpdate({ editor: current, transaction }) {
      if (!editableRef.current || !transaction.docChanged) return;
      if (!userEdited.current && transaction.getMeta('annotation:seed')) return;
      userEdited.current = true;
      dirtyEditor.current = current;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flush, 150);
    },
    onBlur: flush,
  });
  editorRef.current = editor;
  useEffect(()=>{
    if(!editor)return;
    const reset=()=>{verticalNavigation.current.goal=null;};
    const dom=editor.view.dom,owner=dom.ownerDocument;
    owner.addEventListener('pointerdown',reset,true);
    dom.addEventListener('notebook:caret-activated',reset);
    dom.addEventListener('compositionstart',reset);
    dom.addEventListener('blur',reset);
    return()=>{owner.removeEventListener('pointerdown',reset,true);dom.removeEventListener('notebook:caret-activated',reset);dom.removeEventListener('compositionstart',reset);dom.removeEventListener('blur',reset);};
  },[editor]);
  useEffect(()=>{onEditor?.(editor);return()=>onEditor?.(null);},[editor,onEditor]);

  useEffect(() => {
    if (editor) editor.view.dispatch(editor.state.tr.setMeta(reviewMarkerKey, markedTargets));
  }, [editor, markedTargets]);

  useEffect(() => {
    if (!editor) return;
    const update = (event?: { transaction: { docChanged: boolean } }) => {
      if (event && !event.transaction.docChanged) return;
      const next = editorBindings(editor.state.doc);
      setBindings(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    update();
    editor.on('transaction', update);
    return () => { editor.off('transaction', update); };
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const hadPendingWriting = !!dirtyEditor.current;
    flush();
    editor.setEditable(editable, false);
    editor.view.dom.setAttribute('aria-readonly', String(!editable));
    const desiredContent = contentForView(page.content);
    const desired = JSON.stringify(desiredContent);
    // An unrelated parent render can arrive before our deferred save. The
    // just-flushed editor is then newer than the captured page prop.
    if (!hadPendingWriting || readOnly) {
      if (JSON.stringify(editor.getJSON()) !== desired) editor.chain().setMeta('annotation:seed', true).setMeta('addToHistory', false).setContent(desiredContent, { emitUpdate: false }).run();
      lastEmittedDocument.current = JSON.stringify(editor.getJSON());
    }
    if (!editable) setSlash(null);
  }, [editor, editable, page.content, readOnly, flush, contentForView]);

  useEffect(() => {
    if (!editor || readOnly) return;
    const tr = seedAnnotationTransaction(editor, page.reviews, pendingReviewTargets);
    if (tr) editor.view.dispatch(tr);
  }, [editor, page.reviews, pendingReviewTargets, readOnly]);

  useEffect(() => {
    const onPageHide = () => flush();
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    const onFlush = (event: Event) => {
      const detail = (event as CustomEvent<{ pageId?: string; content?: DocNode }>).detail;
      if (detail?.pageId && detail.pageId !== page.id) return;
      flush();
      if (detail && editableRef.current && editorRef.current && !editorRef.current.isDestroyed) detail.content = canvasMode.current ? flattenCanvasDocument(editorRef.current.getJSON() as DocNode) : flattenNotebookDocument(editorRef.current.getJSON() as DocNode);
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('notebook:flush-editor', onFlush);
    return () => {
      flush();
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('notebook:flush-editor', onFlush);
    };
  }, [page.id, readOnly, flush]);

  useEffect(() => {
    if (!editor || !editable) return;
    let frame = 0;
    const updateMenu = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!editor.isFocused || editor.view.composing || !editor.state.selection.empty) { setSlash(null); return; }
        const query = slashQueryAtSelection(editor.state);
        if (!query) { setSlash(null); return; }
        const coords = editor.view.coordsAtPos(editor.state.selection.from);
        const root = rootRef.current?.getBoundingClientRect();
        if (!root) return;
        setSlash(previous => {
          const next = { ...query, left: Math.max(0, Math.min((coords.left - root.left)/editorScale(editor.view.dom), root.width/editorScale(editor.view.dom) - 240)), top: (coords.bottom - root.top)/editorScale(editor.view.dom) + 8 };
          return previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
        });
      });
    };
    editor.on('selectionUpdate', updateMenu);
    editor.on('update', updateMenu);
    const dom = editor.view.dom;
    dom.addEventListener('compositionend', updateMenu);
    const hideMenu = () => setSlash(null);
    dom.addEventListener('compositionstart', hideMenu);
    dom.addEventListener('blur', hideMenu);
    return () => {
      cancelAnimationFrame(frame);
      editor.off('selectionUpdate', updateMenu);
      editor.off('update', updateMenu);
      dom.removeEventListener('compositionend', updateMenu);
      dom.removeEventListener('compositionstart', hideMenu);
      dom.removeEventListener('blur', hideMenu);
    };
  }, [editor, editable]);

  const commands = useMemo(() => [
    { name: 'Text', hint: 'Plain paragraph', icon: Pilcrow, run: (e: Editor) => e.chain().focus().setParagraph().run() },
    { name: 'Heading 1', hint: '# + space', icon: Heading1, run: (e: Editor) => e.chain().focus().setHeading({ level: 1 }).run() },
    { name: 'Heading 2', hint: '## + space', icon: Heading2, run: (e: Editor) => e.chain().focus().setHeading({ level: 2 }).run() },
    { name: 'Bullet list', hint: '- + space', icon: List, run: (e: Editor) => e.chain().focus().toggleBulletList().run() },
    { name: 'Numbered list', hint: '1. + space', icon: ListOrdered, run: (e: Editor) => e.chain().focus().toggleOrderedList().run() },
    { name: 'Quote', hint: '> + space', icon: Quote, run: (e: Editor) => e.chain().focus().toggleBlockquote().run() },
  ], []);
  const filteredCommands = commands.filter(command => !slash?.query || command.name.toLowerCase().includes(slash.query));
  slashMenuActive.current=!!slash&&filteredCommands.length>0;
  useEffect(() => { setSlashIndex(0); }, [slash?.query]);

  const runSlash = useCallback((index: number) => {
    const command = filteredCommands[index];
    if (!editor || !slash || !command || editor.view.composing) return;
    const isolate = command.name !== 'Text' || editor.state.selection.$from.parent.type.name !== 'paragraph';
    if (!prepareSlashCommand(editor.state, slash, editor.view.dispatch, isolate)) return;
    setSlash(null);
    command.run(editor);
  }, [editor, slash, filteredCommands]);

  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    if (slash && filteredCommands.length) {
      dom.setAttribute('aria-autocomplete', 'list');
      dom.setAttribute('aria-controls', `slash-menu-${page.id}`);
      dom.setAttribute('aria-activedescendant', `slash-command-${page.id}-${Math.min(slashIndex, filteredCommands.length - 1)}`);
    } else {
      dom.removeAttribute('aria-autocomplete');
      dom.removeAttribute('aria-controls');
      dom.removeAttribute('aria-activedescendant');
    }
  }, [editor, slash, slashIndex, filteredCommands.length, page.id]);

  useEffect(() => {
    if (!editor || !slash) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing || editor.view.composing || event.keyCode === 229) return;
      if (event.key === 'Escape') { event.preventDefault(); setSlash(null); }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setSlashIndex(index => Math.max(0, (index + (event.key === 'ArrowDown' ? 1 : -1) + filteredCommands.length) % Math.max(1, filteredCommands.length)));
      }
      if (event.key === 'Enter' && filteredCommands.length) { event.preventDefault(); event.stopPropagation(); runSlash(Math.min(slashIndex, filteredCommands.length - 1)); }
    };
    editor.view.dom.addEventListener('keydown', keydown, true);
    return () => editor.view.dom.removeEventListener('keydown', keydown, true);
  }, [editor, slash, slashIndex, filteredCommands.length, runSlash]);

  const corrections = bindings.flatMap(binding => {
    if (binding.type === 'reviewAnchor') return [];
    const review = page.reviews.find(review => review.id === binding.reviewId && review.status === 'reviewed');
    const correction = review?.corrections.find(correction => correction.id === binding.correctionId);
    return correction ? [{ ...correction, id: `${binding.reviewId}_${correction.id}`, reviewId:binding.reviewId, from: binding.from, to: binding.type === 'correctionPoint' ? binding.from : binding.to }] : [];
  });

  const body = <div className={`page-editor${readOnly ? ' is-readonly' : ''}${canvas ? ' canvas-editor' : ''}`} ref={rootRef}>
    <div className="editor-surface"><EditorContent editor={editor} /></div>
    {editable && <WritingCaret editor={editor} />}
    <PencilStrokeLayer editor={editor} />
    {showCorrections && <CorrectionOverlay editor={editor} corrections={corrections} />}
    <EditorMenus editor={editor} page={page} pendingReviewTargets={pendingReviewTargets} flush={flush} allowEditing={editable} />
    {slash && editable && filteredCommands.length > 0 && <div className="slash-menu" id={`slash-menu-${page.id}`} role="listbox" aria-label="Insert text" style={{ left: slash.left, top: slash.top }}>
      {filteredCommands.map((command, index) => <button type="button" role="option" id={`slash-command-${page.id}-${index}`} aria-selected={index === slashIndex} key={command.name} onMouseDown={event => event.preventDefault()} onClick={() => runSlash(index)}><command.icon size={18} /><span>{command.name}<small>{command.hint}</small></span></button>)}
    </div>}
    <span className="sr-only" aria-live="polite">{announcement}</span>
  </div>;
  return canvas ? <CanvasSurface editor={editor} readOnly={readOnly} pageId={page.id}>{body}</CanvasSurface> : body;
}

export const PageEditor = memo(function PageEditor(props: PageEditorProps) {
  return <EditorSession key={props.page.id} {...props} />;
});

export default PageEditor;
