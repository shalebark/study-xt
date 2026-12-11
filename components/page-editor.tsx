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
import { Heading1, Heading2, List, ListOrdered, Quote, Pilcrow, Pencil, Eye } from 'lucide-react';
import { documentText, type Correction, type DocNode, type Page, type Review, type ReviewTarget } from '../lib/model.ts';
import { combinedCompletedReview } from '../lib/clipboard.ts';
import { Highlight, TextStyle, editorDocumentText, headingPrefix, positionAtDocumentOffset, resolveReviewTarget } from '../lib/editor-formatting.ts';
import EditorMenus from './editor-menus';

export { copyPage } from '../lib/clipboard.ts';

export interface PageEditorProps {
  page: Page;
  readOnly: boolean;
  onChange: (doc: DocNode) => void;
  showCorrections: boolean;
  onInsertChild?: () => void;
  pendingReviewTargets?: { pageId: string; reviewId: string; target: ReviewTarget; snapshot: DocNode }[];
}

const correctionKey = new PluginKey<DecorationSet>('notebook-corrections');
type MarkedTarget = { reviewId: string; target: ReviewTarget; snapshotText: string; reviewed: boolean };
type ReviewMarkerState = { targets: MarkedTarget[]; decorations: DecorationSet };
const reviewMarkerKey = new PluginKey<ReviewMarkerState>('notebook-review-targets');

function reviewCheckDecorations(doc: ProseMirrorNode, targets: MarkedTarget[]): DecorationSet {
  const text = editorDocumentText(doc);
  const positions = new Map<number, MarkedTarget>();
  for (const target of targets) {
    const resolved = resolveReviewTarget(text, target.snapshotText, target.target);
    if (resolved) positions.set(positionAtDocumentOffset(doc, resolved.end, true), target);
  }
  return DecorationSet.create(doc, [...positions].map(([position, target]) => Decoration.widget(position, () => {
    const check = document.createElement('span');
    check.className = 'review-selection-check';
    check.textContent = '✓';
    check.contentEditable = 'false';
    check.title = target.reviewed ? 'Reviewed passage' : 'Marked for review';
    check.setAttribute('role', 'img');
    check.setAttribute('aria-label', check.title);
    check.setAttribute('data-review-id', target.reviewId);
    return check;
  }, { side: 1, key: target.reviewId })));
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

function correctionDecorations(doc: ProseMirrorNode, corrections: Correction[]): DecorationSet {
  const blocks: { start: number; end: number; from: number; to: number; ink: boolean }[] = [];
  let textOffset = 0;
  doc.descendants((node, position) => {
    const ink = node.type.name === 'image';
    if (!node.isTextblock && !ink) return true;
    if (blocks.length) textOffset += 2;
    const length = ink ? '[Ink]'.length : node.textBetween(0, node.content.size, '', '\n').length;
    blocks.push({ start: textOffset, end: textOffset + length, from: ink ? position : position + 1, to: ink ? position + node.nodeSize : position + 1 + node.content.size, ink });
    textOffset += length;
    return false;
  });
  const positionAt = (offset: number, end = false) => {
    const exact = blocks.find(block => offset >= block.start && offset <= block.end);
    if (exact) return exact.ink ? (end ? exact.to : exact.from) : exact.from + Math.min(offset - exact.start, exact.to - exact.from);
    const next = blocks.find(block => block.start > offset);
    return next?.from ?? Math.max(0, doc.content.size - 1);
  };
  const decorations: Decoration[] = [];
  [...corrections].sort((a, b) => a.start - b.start || a.end - b.end).forEach((correction, index) => {
    const from = positionAt(correction.start);
    const to = positionAt(correction.end, true);
    if (to > from) decorations.push(Decoration.inline(from, to, {
      class: 'correction-original', 'data-correction-id': correction.id, title: correction.explanation,
    }));
    decorations.push(Decoration.widget(to, () => {
      const span = document.createElement('span');
      span.className = 'correction-replacement';
      span.contentEditable = 'false';
      if (correction.replacement) {
        const replacement = document.createElement('span');
        replacement.textContent = correction.replacement;
        span.appendChild(replacement);
      }
      const reference = document.createElement('a');
      reference.className = 'correction-reference';
      reference.href = `#review-note-${encodeURIComponent(correction.id)}`;
      reference.textContent = `[${index + 1}]`;
      reference.title = correction.explanation;
      reference.setAttribute('aria-label', `Correction ${index + 1}: ${correction.explanation}`);
      span.appendChild(reference);
      return span;
    }, { side: 1, key: correction.id }));
  });
  return DecorationSet.create(doc, decorations);
}

const CorrectionLayer = Extension.create({
  name: 'notebookCorrections',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: correctionKey,
      state: {
        init: () => DecorationSet.empty,
        apply(transaction, previous) {
          const corrections = transaction.getMeta(correctionKey) as Correction[] | undefined;
          if (corrections !== undefined) return correctionDecorations(transaction.doc, corrections);
          return transaction.docChanged ? previous.map(transaction.mapping, transaction.doc) : previous;
        },
      },
      props: { decorations(state) { return correctionKey.getState(state); } },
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

function EditorSession({ page, readOnly, onChange, showCorrections, pendingReviewTargets = [] }: PageEditorProps) {
  const review = useMemo(() => combinedCompletedReview(page), [page.reviews]);
  const markedTargets = useMemo(() => {
    const targets = new Map<string, MarkedTarget>();
    for (const item of page.reviews) if (item.target) targets.set(item.id, { reviewId: item.id, target: item.target, snapshotText: item.snapshotText, reviewed: item.status === 'reviewed' });
    for (const item of pendingReviewTargets) targets.set(item.reviewId, { reviewId: item.reviewId, target: item.target, snapshotText: documentText(item.snapshot), reviewed: false });
    return [...targets.values()];
  }, [page.reviews, pendingReviewTargets]);
  const changedSinceReview = !!review && JSON.stringify(page.content) !== JSON.stringify(review.snapshot);
  const [requestedSnapshot, setRequestedSnapshot] = useState(false);
  const [writingMode, setWritingMode] = useState(false);
  const displayReview = !!(showCorrections && review && !writingMode && (!changedSinceReview || requestedSnapshot));
  const editable = !readOnly && !displayReview;
  const callbackRef = useRef(onChange);
  callbackRef.current = onChange;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyEditor = useRef<Editor | null>(null);
  const lastEmittedDocument = useRef(JSON.stringify(page.content));
  const editorRef = useRef<Editor | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const [slash, setSlash] = useState<SlashMenu | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [reviewEditor, setReviewEditor] = useState<Editor | null>(null);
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
        callbackRef.current(doc);
      }
    }
  }, []);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, protocols: ['https', 'http', 'mailto'] } }),
      Placeholder.configure({ placeholder: readOnly ? '' : 'Write here…' }),
      InkImage,
      CorrectionLayer,
      ReviewChecks,
      TextStyle,
      Highlight,
    ],
    content: page.content,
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
        if (event.key !== 'Enter' || event.isComposing || view.composing || event.keyCode === 229 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
        const { $from, empty } = view.state.selection;
        const current = editorRef.current;
        if (!current || !editableRef.current || !empty || $from.parent.type.name !== 'paragraph' || $from.parentOffset !== $from.parent.content.size) return false;
        const heading = headingPrefix($from.parent.textContent);
        if (!heading || !current.can().setHeading({ level: heading.level })) return false;
        return current.chain().deleteRange({ from: $from.start(), to: $from.start() + heading.prefixLength }).setHeading({ level: heading.level }).splitBlock().run();
      },
    },
    onUpdate({ editor: current, transaction }) {
      if (!editableRef.current || !transaction.docChanged) return;
      dirtyEditor.current = current;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flush, 150);
    },
    onBlur: flush,
  });
  editorRef.current = editor;

  useEffect(() => {
    if (editor) editor.view.dispatch(editor.state.tr.setMeta(reviewMarkerKey, markedTargets));
  }, [editor, markedTargets]);

  useEffect(() => {
    setRequestedSnapshot(false);
    // A newly returned review must not interrupt an active writing session.
    setWritingMode(editorRef.current?.isFocused ?? false);
  }, [review?.id, showCorrections]);

  useEffect(() => {
    if (!editor) return;
    const hadPendingWriting = !!dirtyEditor.current;
    flush();
    editor.setEditable(editable, false);
    editor.view.dom.setAttribute('aria-readonly', String(!editable));
    const desired = JSON.stringify(page.content);
    // An unrelated parent render can arrive before our deferred save. The
    // just-flushed editor is then newer than the captured page prop.
    if (!hadPendingWriting || readOnly) {
      if (JSON.stringify(editor.getJSON()) !== desired) editor.chain().setMeta('addToHistory', false).setContent(page.content, { emitUpdate: false }).run();
      lastEmittedDocument.current = JSON.stringify(editor.getJSON());
    }
    if (!editable) setSlash(null);
  }, [editor, editable, page.content, readOnly, flush]);

  useEffect(() => {
    const onPageHide = () => flush();
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    const onFlush = (event: Event) => {
      const detail = (event as CustomEvent<{ pageId?: string; content?: DocNode }>).detail;
      if (detail?.pageId && detail.pageId !== page.id) return;
      flush();
      if (detail && editableRef.current && editorRef.current && !editorRef.current.isDestroyed) detail.content = editorRef.current.getJSON() as DocNode;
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
        const { $from } = editor.state.selection;
        if ($from.parentOffset > 40) { setSlash(null); return; }
        const text = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
        const match = /^\/([a-zA-Z\s]*)$/.exec(text);
        if (!match || !['paragraph', 'heading'].includes($from.parent.type.name)) { setSlash(null); return; }
        const coords = editor.view.coordsAtPos($from.pos);
        const root = rootRef.current?.getBoundingClientRect();
        if (!root) return;
        setSlash(previous => {
          const next = { from: $from.start(), to: $from.pos, query: match[1].toLowerCase(), left: Math.max(0, Math.min(coords.left - root.left, root.width - 240)), top: coords.bottom - root.top + 8 };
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
  useEffect(() => { setSlashIndex(0); }, [slash?.query]);

  const runSlash = useCallback((index: number) => {
    const command = filteredCommands[index];
    if (!editor || !slash || !command || editor.view.composing) return;
    editor.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();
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

  return <div className={`page-editor${displayReview ? ' is-reviewed' : ''}${readOnly ? ' is-readonly' : ''}`} ref={rootRef}>
    {showCorrections && review && <div className="review-version-banner" role="status">
      {displayReview ? <><Eye size={14} /><span>Reviewed copy</span>{!readOnly && <button type="button" onClick={() => { setRequestedSnapshot(false); setWritingMode(true); }}>Edit original</button>}</> : <><Pencil size={14} /><span>{changedSinceReview ? 'Original · edited since review' : 'Original'}</span><button type="button" onClick={() => { flush(); setWritingMode(false); setRequestedSnapshot(true); }}>View corrections</button></>}
    </div>}
    <div className={`editor-review-layout${displayReview ? ' has-margin' : ''}`}>
      <div className="editor-surface">
        <div hidden={displayReview}><EditorContent editor={editor} /></div>
        {displayReview && <ReviewedDocument key={review!.id} review={review!} targets={markedTargets} onReady={setReviewEditor} />}
      </div>
      {displayReview && <ReviewMargin review={review!} />}
    </div>
    <EditorMenus editor={displayReview ? reviewEditor : editor} page={page} review={displayReview ? review : undefined} flush={flush} allowEditing={editable} />
    {slash && editable && filteredCommands.length > 0 && <div className="slash-menu" id={`slash-menu-${page.id}`} role="listbox" aria-label="Insert text" style={{ left: slash.left, top: slash.top }}>
      {filteredCommands.map((command, index) => <button type="button" role="option" id={`slash-command-${page.id}-${index}`} aria-selected={index === slashIndex} key={command.name} onMouseDown={event => event.preventDefault()} onClick={() => runSlash(index)}><command.icon size={18} /><span>{command.name}<small>{command.hint}</small></span></button>)}
    </div>}
    <span className="sr-only" aria-live="polite">{announcement}</span>
  </div>;
}

/** The writer stays mounted behind this view, preserving its undo history. */
function ReviewedDocument({ review, targets, onReady }: { review: Review; targets: MarkedTarget[]; onReady: (editor: Editor | null) => void }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } }), InkImage, CorrectionLayer, ReviewChecks, TextStyle, Highlight],
    content: review.snapshot,
    editable: false,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: { attributes: { class: 'notebook-writing reviewed-writing', role: 'document', 'aria-label': 'Reviewed version with teacher corrections', spellcheck: 'false' } },
  });
  useEffect(() => {
    if (editor) editor.view.dispatch(editor.state.tr.setMeta(correctionKey, review.corrections));
  }, [editor, review]);
  useEffect(() => { if (editor) editor.view.dispatch(editor.state.tr.setMeta(reviewMarkerKey, targets)); }, [editor, targets]);
  useEffect(() => { onReady(editor); return () => onReady(null); }, [editor, onReady]);
  return <EditorContent editor={editor} />;
}

function ReviewMargin({ review }: { review: Review }) {
  const corrections = [...review.corrections].sort((a, b) => a.start - b.start || a.end - b.end);
  return <aside className="review-margin" aria-label="Teacher’s corrections">
    <p className="review-margin-label">Corrections</p>
    {review.summary && <p className="review-summary">{review.summary}</p>}
    {corrections.map((correction, index) => <div className="review-note" id={`review-note-${correction.id}`} tabIndex={-1} key={correction.id}>
      <span className="review-note-number">{index + 1}</span>
      <div>{correction.category && <small>{correction.category}</small>}<p>{correction.explanation}</p></div>
    </div>)}
    {!corrections.length && !review.summary && <p>No corrections on this review.</p>}
  </aside>;
}

export const PageEditor = memo(function PageEditor(props: PageEditorProps) {
  return <EditorSession key={props.page.id} {...props} />;
});

export default PageEditor;
