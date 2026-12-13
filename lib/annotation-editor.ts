import { Extension, Mark, Node, mergeAttributes, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { isHistoryTransaction, redo, undo } from '@tiptap/pm/history';
import { ReplaceAroundStep, type Step } from '@tiptap/pm/transform';
import type { Mark as PMMark, Node as PMNode } from '@tiptap/pm/model';
import { documentOffsetAt, editorDocumentText, positionAtDocumentOffset, resolveReviewTarget, selectionDocumentRange } from './editor-formatting.ts';
import type { Review, ReviewTarget } from './model.ts';
import { CANVAS_WIDTH, MAX_CANVAS_ROWS, MIN_REGION_WIDTH } from './canvas.ts';

export const AnnotationDocument = Extension.create({
  name: 'annotationDocument',
  addGlobalAttributes() { return [{ types: ['doc'], attributes: { annotations: { default: null, rendered: false } } }]; },
});

export const CorrectionAnchor = Mark.create({
  name: 'correctionAnchor', inclusive: false, excludes: '',
  addAttributes() { return { reviewId: { default: null }, correctionId: { default: null } }; },
  parseHTML() { return []; },
  renderHTML({ HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes, { class: 'correction-original', 'data-correction-id': `${HTMLAttributes.reviewId}_${HTMLAttributes.correctionId}` }), 0]; },
});
export const ReviewAnchor = Mark.create({
  name: 'reviewAnchor', inclusive: false, excludes: '',
  addAttributes() { return { reviewId: { default: null } }; },
  parseHTML() { return []; },
  renderHTML({ HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes, { class: 'review-anchor' }), 0]; },
});
export const CorrectionPoint = Node.create({
  name: 'correctionPoint', inline: true, group: 'inline', atom: true, selectable: false,
  addAttributes() { return { reviewId: { default: null }, correctionId: { default: null } }; },
  parseHTML() { return []; },
  renderHTML({ HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes, { class: 'correction-point', 'aria-hidden': 'true' })]; },
  renderText() { return ''; },
});

export interface EditorBinding { key: string; type: 'correctionAnchor' | 'reviewAnchor' | 'correctionPoint'; reviewId: string; correctionId?: string; from: number; to: number }
export function editorBindings(doc: PMNode): EditorBinding[] {
  const bindings = new Map<string, EditorBinding>();
  doc.descendants((node, position) => {
    if (node.type.name === 'correctionPoint') {
      const { reviewId, correctionId } = node.attrs;
      const key = `correction:${reviewId}:${correctionId}`;
      bindings.set(key, { key, type: 'correctionPoint', reviewId, correctionId, from: position, to: position + node.nodeSize });
    }
    if (!node.isText && node.type.name !== 'hardBreak') return;
    for (const mark of node.marks) {
      if (!['correctionAnchor', 'reviewAnchor'].includes(mark.type.name)) continue;
      const { reviewId, correctionId } = mark.attrs;
      const key = mark.type.name === 'reviewAnchor' ? `review:${reviewId}` : `correction:${reviewId}:${correctionId}`;
      const previous = bindings.get(key);
      if (previous) { previous.from = Math.min(previous.from, position); previous.to = Math.max(previous.to, position + node.nodeSize); }
      else bindings.set(key, { key, type: mark.type.name as EditorBinding['type'], reviewId, correctionId, from: position, to: position + node.nodeSize });
    }
  });
  return [...bindings.values()];
}

const annotationEditKey = new PluginKey<Map<string, string>>('annotation-edits');
function bindingQuotes(doc: PMNode): Map<string, string> {
  const text = editorDocumentText(doc);
  return new Map(editorBindings(doc).map(binding => [binding.key, binding.type === 'correctionPoint' ? ''
    : text.slice(documentOffsetAt(doc, binding.from), documentOffsetAt(doc, binding.to))]));
}

/** setNodeMarkup replaces a wrapper's edges, not the writing inside it. */
function preservesWritingWithRegionGeometry(step: Step, before: PMNode, after: PMNode): boolean {
  if (!(step instanceof ReplaceAroundStep) || step.toJSON().structure !== true || step.gapFrom !== step.from + 1 || step.gapTo !== step.to - 1 || step.insert !== 1 || !['canvasRegion','notebookFlow'].includes(before.nodeAt(step.from)?.type.name??'')) return false;
  let changedGeometry = false;
  const same = (a: PMNode, b: PMNode): boolean => {
    if (a === b) return true;
    if (a.type !== b.type || a.text !== b.text) return false;
    if (a.type.name === 'canvasRegion'||a.type.name==='notebookFlow') {
      const { x, row, width } = b.attrs;
      if (typeof x !== 'number' || !Number.isFinite(x) || typeof width !== 'number' || !Number.isFinite(width) || width < MIN_REGION_WIDTH || width > CANVAS_WIDTH || x < 0 || x + width > CANVAS_WIDTH + 0.000001 || !Number.isInteger(row) || row < 0 || row > MAX_CANVAS_ROWS) return false;
      // hasMarkup also checks every original mark and non-geometry attribute.
      if (!b.hasMarkup(a.type, { ...a.attrs, x, row, width }, a.marks)) return false;
      if (a.attrs.x !== x || a.attrs.row !== row || a.attrs.width !== width) changedGeometry = true;
    } else if (!a.sameMarkup(b)) return false;
    if (a.content.eq(b.content)) return true;
    if (a.childCount !== b.childCount) return false;
    for (let index = 0; index < a.childCount; index++) if (!same(a.child(index), b.child(index))) return false;
    return true;
  };
  return same(before, after) && changedGeometry;
}
export function annotationEditPlugin() {
  return new Plugin<Map<string, string>>({
    key: annotationEditKey,
    state: {
      init: (_config, state) => bindingQuotes(state.doc),
      apply(transaction, previous) {
        if (!transaction.docChanged || transaction.getMeta(annotationEditKey) || isHistoryTransaction(transaction)) return previous;
        if (!transaction.getMeta('annotation:seed') && transaction.getMeta('addToHistory') !== false) return previous;
        const next = new Map(previous);
        // Existing immutable references keep their original quote. New refs
        // arrive through validated persisted documents or teacher seeding.
        for (const [key, quote] of bindingQuotes(transaction.doc)) if (!next.has(key)) next.set(key, quote);
        return next;
      },
    },
    appendTransaction(transactions, _oldState, state) {
      const edits = transactions.filter(tr => tr.docChanged && !tr.getMeta('annotation:seed') && !tr.getMeta(annotationEditKey) && !isHistoryTransaction(tr));
      const historical = transactions.some(tr => tr.docChanged && isHistoryTransaction(tr));
      if (!edits.length && !historical) return null;
      const invalid = new Set<string>();
      for (const tr of edits) tr.steps.forEach((step, index) => {
        const after = index + 1 < tr.docs.length ? tr.docs[index + 1] : tr.doc;
        if (preservesWritingWithRegionGeometry(step, tr.docs[index], after)) return;
        const bindings = editorBindings(tr.docs[index]);
        step.getMap().forEach((oldStart, oldEnd, newStart, newEnd) => {
          for (const binding of bindings) {
            // An empty suggestion points to the position immediately before
            // its atom. Entering text there resolves just that suggestion.
            const touched = oldStart === oldEnd
              ? binding.type === 'correctionPoint'
                ? oldStart === binding.from && newEnd > newStart && !!after.textBetween(newStart, newEnd)
                : oldStart > binding.from && oldStart < binding.to
              : oldStart < binding.to && oldEnd > binding.from;
            if (touched) invalid.add(binding.key);
          }
        });
      });
      if (historical) {
        const expected = annotationEditKey.getState(state);
        for (const [key, quote] of bindingQuotes(state.doc)) if (expected?.has(key) && expected.get(key) !== quote) invalid.add(key);
      }
      if (!invalid.size) return null;
      const tr = state.tr;
      const points: EditorBinding[] = [];
      state.doc.descendants((node, pos) => {
        if (node.type.name === 'correctionPoint') {
          if (invalid.has(`correction:${node.attrs.reviewId}:${node.attrs.correctionId}`)) points.push({ key: '', type: 'correctionPoint', reviewId: node.attrs.reviewId, from: pos, to: pos + node.nodeSize });
        }
        for (const mark of node.marks) {
          const key = mark.type.name === 'reviewAnchor' ? `review:${mark.attrs.reviewId}` : mark.type.name === 'correctionAnchor' ? `correction:${mark.attrs.reviewId}:${mark.attrs.correctionId}` : '';
          if (invalid.has(key)) tr.removeMark(pos, pos + node.nodeSize, mark);
        }
      });
      for (const point of points.sort((a, b) => b.from - a.from)) tr.delete(point.from, point.to);
      if (!tr.steps.length) return null;
      tr.setMeta(annotationEditKey, true);
      // PM folds an append to a history transaction into its inverse event;
      // it does not become a separate undo step or erase the redo stack.
      return historical ? tr.setMeta('addToHistory', false) : tr;
    },
  });
}
export const AnnotationEditing = Extension.create({
  name: 'annotationEditing',
  priority: 1100,
  addProseMirrorPlugins() { return [annotationEditPlugin()]; },
  addKeyboardShortcuts() {
    return { 'Mod-z': () => undo(this.editor.state, this.editor.view.dispatch), 'Mod-Shift-z': () => redo(this.editor.state, this.editor.view.dispatch), 'Mod-y': () => redo(this.editor.state, this.editor.view.dispatch) };
  },
});

export interface PendingReview { reviewId: string; target: ReviewTarget; snapshot: import('./model.ts').DocNode }

/** A snapshot counts structural separators. Inline marks can only carry
 * separators between marked runs, never before the first or after the last. */
export function annotationRange(doc: PMNode, range: { start:number; end:number }, mark:PMMark) {
  const from = positionAtDocumentOffset(doc,range.start);
  const to = positionAtDocumentOffset(doc,range.end,true);
  let first: number | undefined, last: number | undefined;
  let complete = true;
  doc.nodesBetween(from,to,(node,pos,parent) => {
    if (node.type.name === 'image') complete = false;
    if (!node.isText && node.type.name !== 'hardBreak') return;
    if (!parent?.type.allowsMarkType(mark.type) || !mark.isInSet(mark.addToSet(node.marks))) complete = false;
    first ??= Math.max(from,pos);
    last = Math.min(to,pos+node.nodeSize);
  });
  if (!complete || first === undefined || last === undefined || first >= last) return null;
  const projected = selectionDocumentRange(doc,first,last);
  return projected.start === range.start && projected.end === range.end ? {from:first,to:last} : null;
}

function addTextAnnotation(tr: Transaction, from: number, to: number, mark: PMMark) {
  tr.doc.nodesBetween(from, to, (node, position) => {
    if (node.type.name === 'correctionPoint') return false;
    if (node.isText || node.type.name === 'hardBreak') {
      const start = Math.max(from, position), end = Math.min(to, position + node.nodeSize);
      if (end > start) tr.addMark(start, end, mark);
      return false;
    }
    return true;
  });
}
/** Bind teacher records once, with a non-history transaction; never reset writing. */
export function seedAnnotationTransaction(editor: Editor, reviews: Review[], pending: PendingReview[] = []): Transaction | null {
  const { doc, schema } = editor.state;
  const initialized = new Set<string>(doc.attrs.annotations?.initializedReviewIds ?? []);
  const text = editorDocumentText(doc);
  const tr = editor.state.tr;
  const points: { position: number; reviewId: string; correctionId: string }[] = [];
  const removedPoints = new Map<string, EditorBinding>();
  const reviewById = new Map(reviews.map(review => [review.id, review]));
  const initialSize = initialized.size;
  const markTarget = (reviewId: string, target: ReviewTarget | undefined, snapshotText: string) => {
    const key = `${reviewId}:marked`;
    if (initialized.has(key)) return;
    initialized.add(key);
    if (!target) return;
    const resolved = resolveReviewTarget(text, snapshotText, target);
    const mark = schema.marks.reviewAnchor.create({reviewId});
    const range = resolved && annotationRange(doc,resolved,mark);
    if (range) addTextAnnotation(tr, range.from, range.to, mark);
  };
  const supersedeOlder = (newer: Review, scope: {start:number;end:number}) => {
    const bindings = editorBindings(tr.doc);
    const superseded = (reviewId: string, from: number, to: number, point: boolean) => {
      const older = reviewById.get(reviewId);
      if (!older || older.id === newer.id || older.status !== 'reviewed' || older.submittedAt > newer.submittedAt || (older.submittedAt === newer.submittedAt && (older.completedAt ?? 0) > (newer.completedAt ?? 0))) return false;
      const target = older.target ?? { start: 0, end: older.snapshotText.length, quote: older.snapshotText };
      const liveScope = bindings.find(binding => binding.type === 'reviewAnchor' && binding.reviewId === older.id);
      let owner = liveScope ? selectionDocumentRange(doc,liveScope.from,liveScope.to)
        : resolveReviewTarget(text, older.snapshotText, target);
      const start = documentOffsetAt(doc, from), end = point ? start : documentOffsetAt(doc, to);
      // A nonempty surviving correction is itself a proven part of its old
      // scope. Points need that scope to avoid stealing an adjacent insertion.
      owner ??= !point ? { start, end } : null;
      if (!owner || owner.start >= scope.end || owner.end <= scope.start) return false;
      return point ? start >= scope.start && start <= scope.end : start < scope.end && end > scope.start;
    };
    for (const binding of bindings) {
      if (binding.type === 'reviewAnchor' || !superseded(binding.reviewId, binding.from, binding.to, binding.type === 'correctionPoint')) continue;
      if (binding.type === 'correctionPoint') removedPoints.set(binding.key, binding);
      else tr.removeMark(binding.from, binding.to, schema.marks.correctionAnchor.create({ reviewId: binding.reviewId, correctionId: binding.correctionId }));
    }
    for (let i = points.length - 1; i >= 0; i--) if (superseded(points[i].reviewId, points[i].position, points[i].position, true)) points.splice(i, 1);
  };
  for (const review of [...reviews].sort((a, b) => a.submittedAt - b.submittedAt)) {
    markTarget(review.id, review.target, review.snapshotText);
    const phase = `${review.id}:reviewed`;
    if (review.status !== 'reviewed' || initialized.has(phase)) continue;
    initialized.add(phase);
    // Once a pending binding has been removed, text equality is no longer
    // proof of identity. A late result still belongs to the immutable record.
    const live = review.target && editorBindings(tr.doc).find(binding =>
      binding.type === 'reviewAnchor' && binding.reviewId === review.id);
    const scope = live && selectionDocumentRange(doc,live.from,live.to);
    if (review.target && (!scope || text.slice(scope.start,scope.end) !== review.target.quote)) continue;
    if (scope) supersedeOlder(review,scope);
    const shift = scope && review.target ? scope.start - review.target.start : 0;
    for (const correction of review.corrections) {
      const attrs = { reviewId: review.id, correctionId: correction.id };
      if (correction.start === correction.end) {
        // Legacy whole-page reviews have no passage binding.
        const whole = scope ? null : resolveReviewTarget(text,review.snapshotText,
          { start:0,end:review.snapshotText.length,quote:review.snapshotText });
        if (scope || whole || text === review.snapshotText) {
          points.push({position:positionAtDocumentOffset(doc,correction.start + (whole?.start ?? shift),true),...attrs});
        }
      } else {
        const resolved = scope ? {start:correction.start+shift,end:correction.end+shift}
          : resolveReviewTarget(text,review.snapshotText,correction);
        const mark = schema.marks.correctionAnchor.create(attrs);
        const range = resolved && text.slice(resolved.start,resolved.end) === correction.quote && annotationRange(doc,resolved,mark);
        if (range) addTextAnnotation(tr,range.from,range.to,mark);
      }
    }
  }
  for (const item of pending) {
    // Pending snapshots use the same text convention, without requiring a server acknowledgement.
    const snapshot = schema.nodeFromJSON(item.snapshot);
    markTarget(item.reviewId, item.target, editorDocumentText(snapshot));
  }
  // All coordinates refer to the original document. Descending operations
  // preserve them even when a newer review replaces an existing point.
  const pointEdits = [
    ...[...removedPoints.values()].map(binding => ({ type: 'delete' as const, position: binding.from, to: binding.to, reviewId: binding.reviewId, correctionId: binding.correctionId })),
    ...points.map(point => ({ ...point, type: 'insert' as const, to: point.position })),
  ].sort((a, b) => b.position - a.position || (a.type === 'delete' ? -1 : 1));
  for (const point of pointEdits) {
    if (point.type === 'delete') tr.delete(point.position, point.to);
    else tr.insert(point.position, schema.nodes.correctionPoint.create({ reviewId: point.reviewId, correctionId: point.correctionId }));
  }
  if (initialized.size === initialSize) return null;
  tr.setDocAttribute('annotations', { version: 1, initializedReviewIds: [...initialized] });
  return tr.setMeta('annotation:seed', true).setMeta('addToHistory', false);
}
