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
import { Bold, Italic, Heading1, Heading2, List, ListOrdered, Quote, Undo2, Redo2, Plus, Pilcrow, Pencil, Eye } from 'lucide-react';
import { type Correction, type DocNode, type Page, type Review } from '../lib/model.ts';
import { latestCompletedReview } from '../lib/clipboard.ts';

export { copyPage } from '../lib/clipboard.ts';

export interface PageEditorProps {
  page: Page;
  readOnly: boolean;
  onChange: (doc: DocNode) => void;
  showCorrections: boolean;
  onInsertChild?: () => void;
}

const correctionKey = new PluginKey<DecorationSet>('notebook-corrections');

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
type InkInsertion = { pageId: string; src: string; strokes?: unknown; alt?: string };

function EditorSession({ page, readOnly, onChange, showCorrections, onInsertChild }: PageEditorProps) {
  const review = useMemo(() => latestCompletedReview(page), [page.reviews]);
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
  const pendingInkRef = useRef<InkInsertion | null>(null);
  editableRef.current = editable;
  const [slash, setSlash] = useState<SlashMenu | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [toolbarState, setToolbarState] = useState('');
  const toolbarStateRef = useRef('');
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

  const updateToolbar = useCallback((current: Editor) => {
    const active = ['bold', 'italic', 'bulletList', 'orderedList', 'blockquote'].filter(name => current.isActive(name)).join('|') + `|h${[1, 2, 3].find(level => current.isActive('heading', { level })) ?? 0}`;
    if (toolbarStateRef.current !== active) { toolbarStateRef.current = active; setToolbarState(active); }
  }, []);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, protocols: ['https', 'http', 'mailto'] } }),
      Placeholder.configure({ placeholder: readOnly ? 'The teacher has not written on this page yet.' : 'Start writing, or type / for a heading, list, or new page…' }),
      InkImage,
      CorrectionLayer,
    ],
    content: page.content,
    editable,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: 'notebook-writing', spellcheck: 'false', role: 'textbox', 'aria-multiline': 'true', 'aria-readonly': String(!editable), 'aria-label': readOnly ? 'Teacher’s page, read only' : 'Your page', 'data-testid': 'page-writing' },
      handlePaste(_view, event) {
        // Only PNG images created by our ink pad are accepted. Other pasted
        // images may include arbitrary remote URLs or oversized payloads.
        if (Array.from(event.clipboardData?.items ?? []).some(item => item.kind === 'file')) {
          setAnnouncement('Attach files in Sources, or use the handwriting pad for ink.');
          return true;
        }
        return false;
      },
    },
    onUpdate({ editor: current, transaction }) {
      if (!editableRef.current || !transaction.docChanged) return;
      dirtyEditor.current = current;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flush, 150);
    },
    onBlur: flush,
    onSelectionUpdate: ({ editor: current }) => updateToolbar(current),
    onTransaction: ({ editor: current }) => updateToolbar(current),
  });
  editorRef.current = editor;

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
    if (editable && pendingInkRef.current) {
      const ink = pendingInkRef.current;
      pendingInkRef.current = null;
      editor.chain().focus().insertContent({ type: 'image', attrs: { src: ink.src, alt: ink.alt || 'Handwritten note', strokes: ink.strokes ?? null } }).run();
      flush();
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
    const onInk = (event: Event) => {
      const detail = (event as CustomEvent<InkInsertion>).detail;
      const current = editorRef.current;
      if (detail?.pageId !== page.id || readOnly || !current || current.isDestroyed) return;
      if (typeof detail.src !== 'string' || detail.src.length > 3_000_000 || !/^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/.test(detail.src)) {
        setAnnouncement('This ink image could not be inserted. Try a smaller drawing.');
        return;
      }
      if (!editableRef.current) {
        pendingInkRef.current = detail;
        setRequestedSnapshot(false);
        setWritingMode(true);
        return;
      }
      current.chain().focus().insertContent({ type: 'image', attrs: { src: detail.src, alt: detail.alt || 'Handwritten note', strokes: detail.strokes ?? null } }).run();
      flush();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('notebook:flush-editor', onFlush);
    window.addEventListener('notebook:insert-ink', onInk);
    return () => {
      flush();
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('notebook:flush-editor', onFlush);
      window.removeEventListener('notebook:insert-ink', onInk);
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
    ...(onInsertChild ? [{ name: 'Page', hint: 'A page inside this page', icon: Plus, run: (_e: Editor) => { flush(); onInsertChild(); return true; } }] : []),
  ], [onInsertChild, flush]);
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

  const toolbarButton = (label: string, Icon: typeof Bold, action: (e: Editor) => unknown, active = false) => <button type="button" title={label} aria-label={label} aria-pressed={active} disabled={!editor} onMouseDown={event => event.preventDefault()} onClick={() => editor && action(editor)}><Icon size={17} strokeWidth={1.7} /></button>;

  return <div className={`page-editor${displayReview ? ' is-reviewed' : ''}${readOnly ? ' is-readonly' : ''}`} ref={rootRef}>
    {showCorrections && review && <div className="review-version-banner" role="status">
      {displayReview ? <><Eye size={15} /><span>Reviewed version · your original is preserved</span>{!readOnly && <button type="button" onClick={() => { setRequestedSnapshot(false); setWritingMode(true); }}>Edit my writing</button>}</> : <><Pencil size={15} /><span>{changedSinceReview ? 'Your writing has changed since this review.' : 'You’re editing your original writing.'}</span><button type="button" onClick={() => { flush(); setWritingMode(false); setRequestedSnapshot(true); }}>View reviewed version</button></>}
    </div>}
    {editable && <div className="editor-toolbar" role="toolbar" aria-label="Format writing" data-active-formats={toolbarState}>
      {toolbarButton('Bold (Ctrl/⌘ B)', Bold, e => e.chain().focus().toggleBold().run(), editor?.isActive('bold'))}
      {toolbarButton('Italic (Ctrl/⌘ I)', Italic, e => e.chain().focus().toggleItalic().run(), editor?.isActive('italic'))}
      <span className="toolbar-divider" aria-hidden="true" />
      {toolbarButton('Heading 1', Heading1, e => e.chain().focus().toggleHeading({ level: 1 }).run(), editor?.isActive('heading', { level: 1 }))}
      {toolbarButton('Heading 2', Heading2, e => e.chain().focus().toggleHeading({ level: 2 }).run(), editor?.isActive('heading', { level: 2 }))}
      {toolbarButton('Bullet list', List, e => e.chain().focus().toggleBulletList().run(), editor?.isActive('bulletList'))}
      {toolbarButton('Numbered list', ListOrdered, e => e.chain().focus().toggleOrderedList().run(), editor?.isActive('orderedList'))}
      {toolbarButton('Quote', Quote, e => e.chain().focus().toggleBlockquote().run(), editor?.isActive('blockquote'))}
      <span className="toolbar-divider" aria-hidden="true" />
      {toolbarButton('Undo', Undo2, e => e.chain().focus().undo().run())}
      {toolbarButton('Redo', Redo2, e => e.chain().focus().redo().run())}
    </div>}
    <div className={`editor-review-layout${displayReview ? ' has-margin' : ''}`}>
      <div className="editor-surface">
        <div hidden={displayReview}><EditorContent editor={editor} /></div>
        {displayReview && <ReviewedDocument key={review!.id} review={review!} />}
      </div>
      {displayReview && <ReviewMargin review={review!} />}
    </div>
    {slash && editable && filteredCommands.length > 0 && <div className="slash-menu" id={`slash-menu-${page.id}`} role="listbox" aria-label="Insert a block" style={{ left: slash.left, top: slash.top }}>
      <div className="slash-menu-label">Add to your page</div>
      {filteredCommands.map((command, index) => <button type="button" role="option" id={`slash-command-${page.id}-${index}`} aria-selected={index === slashIndex} key={command.name} onMouseDown={event => event.preventDefault()} onClick={() => runSlash(index)}><command.icon size={18} /><span>{command.name}<small>{command.hint}</small></span></button>)}
    </div>}
    <span className="sr-only" aria-live="polite">{announcement}</span>
  </div>;
}

/** The writer stays mounted behind this view, preserving its undo history. */
function ReviewedDocument({ review }: { review: Review }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } }), InkImage, CorrectionLayer],
    content: review.snapshot,
    editable: false,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: { attributes: { class: 'notebook-writing reviewed-writing', role: 'document', 'aria-label': 'Reviewed version with teacher corrections', spellcheck: 'false' } },
  });
  useEffect(() => {
    if (editor) editor.view.dispatch(editor.state.tr.setMeta(correctionKey, review.corrections));
  }, [editor, review]);
  return <EditorContent editor={editor} />;
}

function ReviewMargin({ review }: { review: Review }) {
  const corrections = [...review.corrections].sort((a, b) => a.start - b.start || a.end - b.end);
  return <aside className="review-margin" aria-label="Teacher’s corrections">
    <p className="review-margin-label">Teacher’s red pen</p>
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
