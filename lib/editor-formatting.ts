import { Mark, mergeAttributes } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { ReviewTarget } from './model.ts';

export const FONT_SIZES = ['16px', '18px', '20px', '22px', '24px', '28px', '32px'] as const;
export const COLOR_PALETTE = [
  { name: 'Default', text: null, highlight: null },
  { name: 'Gray', text: '#787774', highlight: '#e9e9e7' },
  { name: 'Brown', text: '#9f6b53', highlight: '#eee0da' },
  { name: 'Orange', text: '#d9730d', highlight: '#fadec9' },
  { name: 'Yellow', text: '#b89b35', highlight: '#fdecc8' },
  { name: 'Green', text: '#448361', highlight: '#dbeddb' },
  { name: 'Blue', text: '#337ea9', highlight: '#d3e5ef' },
  { name: 'Purple', text: '#9065b0', highlight: '#e8deee' },
  { name: 'Pink', text: '#c14c8a', highlight: '#f5e0e9' },
  { name: 'Red', text: '#d44c47', highlight: '#ffe2dd' },
] as const;
export const isTextColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
export const isFontSize = (value: unknown): value is typeof FONT_SIZES[number] => typeof value === 'string' && (FONT_SIZES as readonly string[]).includes(value);

function parsedColor(value: string): string | null {
  if (isTextColor(value)) return value.toLowerCase();
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(value);
  if (!rgb || rgb.slice(1).some(component => Number(component) > 255)) return null;
  return '#' + rgb.slice(1).map(component => Number(component).toString(16).padStart(2, '0')).join('');
}

export const TextStyle = Mark.create({
  name: 'textStyle',
  addAttributes() {
    return {
      color: { default: null, parseHTML: element => parsedColor(element.style.color), renderHTML: attributes => isTextColor(attributes.color) ? { style: `color:${attributes.color}` } : {} },
      fontSize: { default: null, parseHTML: element => isFontSize(element.style.fontSize) ? element.style.fontSize : null, renderHTML: attributes => isFontSize(attributes.fontSize) ? { style: `font-size:${attributes.fontSize}` } : {} },
    };
  },
  parseHTML() { return [{ tag: 'span[style]', getAttrs: element => parsedColor(element.style.color) || isFontSize(element.style.fontSize) ? null : false }]; },
  renderHTML({ HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes), 0]; },
});

export const Highlight = Mark.create({
  name: 'highlight',
  addAttributes() {
    return { color: { default: null, parseHTML: element => parsedColor(element.style.backgroundColor), renderHTML: attributes => ({ style: `background-color:${isTextColor(attributes.color) ? attributes.color : '#fff2a8'};color:inherit` }) } };
  },
  parseHTML() { return [{ tag: 'mark' }, { tag: 'span[style]', getAttrs: element => parsedColor(element.style.backgroundColor) ? null : false }]; },
  renderHTML({ HTMLAttributes }) { return ['mark', mergeAttributes(HTMLAttributes), 0]; },
});

export function headingPrefix(text: string): { level: 1 | 2 | 3; prefixLength: number; text: string } | null {
  const match = /^(#{1,3})(?!#)[ \t]*(\S[\s\S]*)$/.exec(text);
  if (!match) return null;
  return { level: match[1].length as 1 | 2 | 3, prefixLength: text.length - match[2].length, text: match[2] };
}

interface TextBlock { start: number; end: number; from: number; to: number; ink: boolean }
export function editorDocumentText(doc: ProseMirrorNode): string {
  const blocks: string[] = [];
  doc.descendants(node => {
    if (node.type.name === 'image') { blocks.push('[Ink]'); return false; }
    if (node.isTextblock) { blocks.push(node.textBetween(0, node.content.size, '', '\n')); return false; }
    return true;
  });
  return blocks.join('\n\n');
}

/** Keep a mark only when its location is provable, never pick a duplicate. */
export function resolveReviewTarget(currentText: string, snapshotText: string, target: ReviewTarget): { start: number; end: number } | null {
  if (!target.quote || snapshotText.slice(target.start, target.end) !== target.quote) return null;
  if (currentText.slice(0, target.end) === snapshotText.slice(0, target.end)) return { start: target.start, end: target.end };
  // A unique matching quote elsewhere is not enough: it may have been deleted
  // and retyped. Only a shared suffix covering the full target can shift it.
  const occurrence = currentText.indexOf(target.quote);
  if (occurrence < 0 || currentText.indexOf(target.quote, occurrence + 1) >= 0) return null;
  let prefix = 0;
  const shortest = Math.min(currentText.length, snapshotText.length);
  while (prefix < shortest && currentText[prefix] === snapshotText[prefix]) prefix++;
  let suffix = 0;
  while (suffix < shortest - prefix && currentText[currentText.length - suffix - 1] === snapshotText[snapshotText.length - suffix - 1]) suffix++;
  if (target.start < snapshotText.length - suffix) return null;
  const shift = currentText.length - snapshotText.length;
  const start = target.start + shift, end = target.end + shift;
  return start >= 0 && currentText.slice(start, end) === target.quote ? { start, end } : null;
}

export function sameEditorSelection(expected: { from: number; to: number }, current: { from: number; to: number }): boolean {
  return expected.from === current.from && expected.to === current.to;
}
export function documentTextBlocks(doc: ProseMirrorNode): TextBlock[] {
  const blocks: TextBlock[] = [];
  let offset = 0;
  doc.descendants((node, position) => {
    const ink = node.type.name === 'image';
    if (!node.isTextblock && !ink) return true;
    if (blocks.length) offset += 2;
    const length = ink ? 5 : node.textBetween(0, node.content.size, '', '\n').length;
    blocks.push({ start: offset, end: offset + length, from: ink ? position : position + 1, to: ink ? position + node.nodeSize : position + 1 + node.content.size, ink });
    offset += length;
    return false;
  });
  return blocks;
}

/** The same UTF-16, two-newline block convention as model.documentText. */
export function documentOffsetAt(doc: ProseMirrorNode, position: number): number {
  const blocks = documentTextBlocks(doc);
  let previous: TextBlock | undefined;
  for (const block of blocks) {
    if (position < block.from) return previous ? Math.min(block.start, previous.end + Math.max(0, position - previous.to)) : 0;
    if (position <= block.to) return block.ink ? (position > block.from ? block.end : block.start) : block.start + Math.min(position - block.from, block.end - block.start);
    previous = block;
  }
  return previous?.end ?? 0;
}

export function selectionDocumentRange(doc: ProseMirrorNode, from: number, to: number): { start: number; end: number } {
  return { start: documentOffsetAt(doc, Math.min(from, to)), end: documentOffsetAt(doc, Math.max(from, to)) };
}

export function positionAtDocumentOffset(doc: ProseMirrorNode, offset: number, end = false): number {
  const blocks = documentTextBlocks(doc);
  const exact = blocks.find(block => offset >= block.start && offset <= block.end);
  if (exact) return exact.ink ? (end ? exact.to : exact.from) : exact.from + Math.min(offset - exact.start, exact.to - exact.from);
  return blocks.find(block => block.start > offset)?.from ?? Math.max(0, doc.content.size - 1);
}

export function floatingPosition(anchor: { left: number; right: number; top: number; bottom: number }, width: number, height: number, viewportWidth: number, viewportHeight: number): { left: number; top: number } {
  const margin = 8;
  const left = (anchor.left + anchor.right - width) / 2;
  const above = anchor.top - height - margin;
  const top = above >= margin ? above : anchor.bottom + margin;
  return {
    left: Math.max(margin, Math.min(left, Math.max(margin, viewportWidth - width - margin))),
    top: Math.max(margin, Math.min(top, Math.max(margin, viewportHeight - height - margin))),
  };
}
