import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { canSplit } from '@tiptap/pm/transform';
import { headingPrefix } from './editor-formatting.ts';

export interface WritingEnterEvent {
  key: string;
  isComposing?: boolean;
  keyCode?: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
}
type Dispatch = (transaction: Transaction) => void;

interface WritingLine {
  from: number;
  to: number;
  text: string;
  precedingBreak?: { from: number; to: number };
  followingBreak?: { from: number; to: number };
}
function writingLine(state: EditorState): WritingLine | null {
  const { $from, empty } = state.selection;
  if (!empty || !['paragraph', 'heading'].includes($from.parent.type.name)) return null;
  let offset = 0;
  let precedingBreak: WritingLine['precedingBreak'];
  let followingBreak: WritingLine['followingBreak'];
  $from.parent.forEach((node, at) => {
    if (node.type.name !== 'hardBreak') return;
    const range = { from: $from.start() + at, to: $from.start() + at + node.nodeSize };
    if (at < $from.parentOffset) { offset = at + node.nodeSize; precedingBreak = range; }
    else if (!followingBreak) followingBreak = range;
  });
  return { from: $from.start() + offset, to: $from.pos, text: $from.parent.textBetween(offset, $from.parentOffset, '', ''), precedingBreak, followingBreak };
}

export function slashQueryAtSelection(state: EditorState): { from: number; to: number; query: string } | null {
  const line = writingLine(state);
  if (!line || line.text.length > 40) return null;
  const match = /^\/([a-zA-Z\s]*)$/.exec(line.text);
  return match ? { from: line.from, to: line.to, query: match[1].toLowerCase() } : null;
}

/** Remove a slash query and isolate only its line before a semantic command. */
export function prepareSlashCommand(state: EditorState, range: { from: number; to: number }, dispatch?: Dispatch, isolate = true): boolean {
  const line = writingLine(state), query = slashQueryAtSelection(state);
  if (!line || !query || query.from !== range.from || query.to !== range.to) return false;
  const tr = state.tr.delete(range.from, range.to);
  let currentStart = range.from;
  if (isolate && line.followingBreak) {
    const from = tr.mapping.map(line.followingBreak.from), to = tr.mapping.map(line.followingBreak.to);
    tr.delete(from, to);
    if (!canSplit(tr.doc, from)) return false;
    tr.split(from);
  }
  if (isolate && line.precedingBreak) {
    const from = tr.mapping.map(line.precedingBreak.from), to = tr.mapping.map(line.precedingBreak.to, -1);
    tr.delete(from, to);
    const splitAt = currentStart - (to - from);
    if (!canSplit(tr.doc, splitAt)) return false;
    tr.split(splitAt);
    currentStart = splitAt + 2;
  }
  tr.setSelection(TextSelection.create(tr.doc, currentStart));
  dispatch?.(tr.scrollIntoView());
  return true;
}

function ordinaryParagraph(state: EditorState): boolean {
  const { $from, $to } = state.selection;
  if (!$from.sameParent($to) || $from.parent.type.name !== 'paragraph') return false;
  for (let depth = 0; depth < $from.depth; depth++) {
    if (['listItem', 'taskItem', 'blockquote', 'codeBlock'].includes($from.node(depth).type.name)) return false;
  }
  return true;
}

/** Convert only the current final line; earlier hard-break lines stay intact. */
function commitHeadingLine(state: EditorState, dispatch?: Dispatch): boolean {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== $from.parent.content.size) return false;
  let lineOffset = 0;
  let precedingBreak: { from: number; to: number } | undefined;
  $from.parent.forEach((node, offset) => {
    if (node.type.name === 'hardBreak' && offset < $from.parentOffset) {
      lineOffset = offset + node.nodeSize;
      precedingBreak = { from: $from.start() + offset, to: $from.start() + offset + node.nodeSize };
    }
  });
  const lineText = $from.parent.textBetween(lineOffset, $from.parentOffset, '', '');
  const heading = headingPrefix(lineText);
  const headingType = state.schema.nodes.heading, paragraphType = state.schema.nodes.paragraph;
  if (!heading || !headingType || !paragraphType) return false;
  const tr = state.tr;
  const lineStart = $from.start() + lineOffset;
  if (precedingBreak) {
    tr.delete(precedingBreak.from, precedingBreak.to);
    const splitAt = tr.mapping.map(lineStart);
    if (!canSplit(tr.doc, splitAt)) return false;
    tr.split(splitAt);
  }
  const prefixFrom = tr.mapping.map(lineStart);
  tr.delete(prefixFrom, prefixFrom + heading.prefixLength);
  tr.setBlockType(tr.selection.from, tr.selection.to, headingType, { level: heading.level });
  const splitAt = tr.selection.from;
  if (!canSplit(tr.doc, splitAt, 1, [{ type: paragraphType }])) return false;
  tr.split(splitAt, 1, [{ type: paragraphType }]);
  tr.setSelection(TextSelection.create(tr.doc, splitAt + 2));
  dispatch?.(tr.scrollIntoView());
  return true;
}

/** Ordinary writing gets one newline. Semantic containers keep native Enter. */
export function handlePlainWritingEnter(state: EditorState, event: WritingEnterEvent, dispatch?: Dispatch, composing = false): boolean {
  if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing || composing || event.keyCode === 229 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || !ordinaryParagraph(state)) return false;
  if (commitHeadingLine(state, dispatch)) return true;
  const hardBreak = state.schema.nodes.hardBreak;
  if (!hardBreak) return false;
  dispatch?.(state.tr.replaceSelectionWith(hardBreak.create(), true).scrollIntoView());
  return true;
}
