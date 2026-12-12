import type { Editor } from '@tiptap/core';
import { editorScale } from './editor-coordinates.ts';

export interface NotebookWritingContinuationHit {
  position: number;
  region: HTMLElement;
}

interface VisualRow {
  region: HTMLElement;
  left: number;
  right: number;
  top: number;
  bottom: number;
  position: number;
  continuationDistance: number;
}

const rightContinuationWorldPixels = 48;
const excluded = '[contenteditable="false"],[aria-hidden="true"],[data-correction-overlay],.review-selection-check,.correction-point,.ProseMirror-widget,button,input,textarea,select';
const textBlocks = 'p,h1,h2,h3,pre';
const finiteRect = (rect: DOMRect | DOMRectReadOnly) => [rect.left, rect.right, rect.top, rect.bottom].every(Number.isFinite) && rect.height > 0;

/**
 * Match right-side whitespace to real writing rows, never to the primary
 * container's empty min-height. All measurements are viewport/client pixels.
 */
export function notebookWritingContinuationHit(editor: Editor, clientX: number, clientY: number, preferredRegion: HTMLElement | null): NotebookWritingContinuationHit | null {
  if (editor.isDestroyed || editor.view.composing || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
  const dom = editor.view.dom;
  const owner = dom.ownerDocument;
  const browser = owner.defaultView;
  if (!browser) return null;
  const regions = Array.from(dom.querySelectorAll<HTMLElement>('.notebook-flow,.canvas-region'));
  if (!regions.length) regions.push(dom);
  const rows: VisualRow[] = [];

  for (const region of regions) {
    const blocks = new Map<HTMLElement, Map<number, VisualRow>>();
    const walker = owner.createTreeWalker(region, 4 /* SHOW_TEXT */);
    const range = owner.createRange();
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = node.textContent ?? '';
      const parent = node.parentElement;
      if (!text.trim() || !parent || parent.closest(excluded)) continue;
      const block = parent.closest<HTMLElement>(textBlocks);
      if (!block || !region.contains(block)) continue;
      const style = browser.getComputedStyle(block);
      const inlineStyle = browser.getComputedStyle(parent);
      if (inlineStyle.visibility === 'hidden' || inlineStyle.visibility === 'collapse') continue;
      const scale = editorScale(block);
      const blockRect = block.getBoundingClientRect();
      const fontSize = Number.parseFloat(style.fontSize) || 16;
      const pitch = (Number.parseFloat(style.lineHeight) || fontSize * 1.2) * scale;
      if (!(pitch > 0) || !Number.isFinite(pitch)) continue;
      const rowAt = (rect: DOMRect | DOMRectReadOnly) => Math.max(0, Math.round(((rect.top + rect.bottom) / 2 - blockRect.top - pitch / 2) / pitch));
      const rowMap = blocks.get(block) ?? new Map<number, VisualRow>();
      blocks.set(block, rowMap);
      range.selectNodeContents(node);
      const fragments = Array.from(range.getClientRects()).filter(rect => finiteRect(rect) && rect.width > 0);

      for (const rect of fragments) {
        const row = rowAt(rect);
        const top = blockRect.top + row * pitch;
        if (clientY < top || clientY >= top + pitch) continue;
        let end = text.length;
        if (fragments.length > 1) {
          // A DOM text node may wrap across many rows. Find the first character
          // after this row without assuming one PM node per visible line.
          let low = 0, high = text.length;
          while (low < high) {
            const middle = Math.floor((low + high) / 2);
            let start = middle;
            if (start > 0 && /[\uDC00-\uDFFF]/.test(text[start]) && /[\uD800-\uDBFF]/.test(text[start - 1])) start--;
            const length = /[\uD800-\uDBFF]/.test(text[start]) && /[\uDC00-\uDFFF]/.test(text[start + 1] ?? '') ? 2 : 1;
            range.setStart(node, start); range.setEnd(node, start + length);
            const character = Array.from(range.getClientRects()).filter(finiteRect).at(-1);
            if (!character) { high = middle; continue; }
            if (rowAt(character) <= row) low = middle + 1; else high = middle;
          }
          end = low;
          if (end > 0 && /[\uDC00-\uDFFF]/.test(text[end] ?? '') && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
        }
        // A literal newline in code is a separator, not the row's end caret.
        while (end > 0 && /[\r\n]/.test(text[end - 1])) end--;
        if (!end) continue;
        let position: number;
        try { position = editor.view.posAtDOM(node, end); } catch { continue; }
        if (!Number.isInteger(position) || position < 0 || position > editor.state.doc.content.size) continue;
        const previous = rowMap.get(row);
        if (!previous) rowMap.set(row, { region, left: rect.left, right: rect.right, top, bottom: top + pitch, position, continuationDistance: rightContinuationWorldPixels * scale });
        else {
          previous.left = Math.min(previous.left, rect.left);
          if (rect.right > previous.right || (rect.right === previous.right && position > previous.position)) {
            previous.right = rect.right; previous.position = position;
          }
        }
      }
    }
    for (const blockRows of blocks.values()) rows.push(...blockRows.values());
  }

  // Nearby whitespace continues writing; farther blank space remains available
  // for an independent text section, even inside a full-width existing region.
  const matching = rows.filter(row => clientX >= row.right && clientX - row.right <= row.continuationDistance && clientY >= row.top && clientY < row.bottom);
  matching.sort((a, b) => Number(b.region === preferredRegion) - Number(a.region === preferredRegion)
    || clientX - a.right - (clientX - b.right)
    || Math.abs(clientY - (a.top + a.bottom) / 2) - Math.abs(clientY - (b.top + b.bottom) / 2));
  const found = matching[0];
  return found ? { position: found.position, region: found.region } : null;
}
