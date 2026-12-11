import { documentText, type ActiveCorrectionBinding, type ActiveReviewBinding, type AnnotationMetadata, type DocNode, type Review } from './model.ts';

export const annotationKey = (reviewId: string, phase: 'marked' | 'reviewed'): string => `${reviewId}:${phase}`;
const validReviewId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const validCorrectionId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 1000;

export function annotationMetadata(doc: DocNode): AnnotationMetadata | null {
  const raw = doc.attrs?.annotations;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  return { version: 1, initializedReviewIds: Array.isArray(value.initializedReviewIds) ? value.initializedReviewIds.filter((id): id is string => typeof id === 'string') : [] };
}

interface CollectedBinding { kind: 'correctionAnchor' | 'reviewAnchor' | 'correctionPoint'; reviewId: string; correctionId?: string; segments: { start: number; end: number }[] }
interface Collected { text: string; bindings: CollectedBinding[]; joins: { start: number; end: number }[] }

function collectBindings(doc: DocNode): Collected {
  const groups = new Map<string, CollectedBinding>();
  const joins: { start: number; end: number }[] = [];
  let offset = 0, blocks = 0;
  function add(kind: CollectedBinding['kind'], attrs: Record<string, unknown> | undefined, start: number, end: number) {
    if (!attrs || !validReviewId(attrs.reviewId) || (kind !== 'reviewAnchor' && !validCorrectionId(attrs.correctionId))) return;
    const correctionId = kind === 'reviewAnchor' ? undefined : attrs.correctionId as string;
    const key = JSON.stringify([kind, attrs.reviewId, correctionId]);
    const group = groups.get(key) ?? { kind, reviewId: attrs.reviewId, correctionId, segments: [] };
    group.segments.push({ start, end }); groups.set(key, group);
  }
  function inline(node: DocNode) {
    if (node.type === 'correctionPoint') { add('correctionPoint', node.attrs, offset, offset); return; }
    if (node.type === 'text' || node.type === 'hardBreak' || node.type === 'image' || node.type === 'ink') {
      const length = node.type === 'text' ? (node.text ?? '').length : node.type === 'hardBreak' ? 1 : 5;
      for (const mark of node.marks ?? []) if (mark.type === 'correctionAnchor' || mark.type === 'reviewAnchor') add(mark.type, mark.attrs, offset, offset + length);
      offset += length; return;
    }
    for (const child of node.content ?? []) inline(child);
  }
  function walk(node: DocNode) {
    if (['paragraph', 'heading', 'codeBlock', 'image', 'ink'].includes(node.type)) {
      if (blocks++) { joins.push({ start: offset, end: offset + 2 }); offset += 2; }
      inline(node); return;
    }
    for (const child of node.content ?? []) walk(child);
  }
  walk(doc);
  return { text: documentText(doc), bindings: [...groups.values()], joins };
}

function bindingRange(binding: CollectedBinding, joins: Collected['joins']): { start: number; end: number } | null {
  const segments = [...binding.segments].sort((a, b) => a.start - b.start || a.end - b.end);
  if (!segments.length) return null;
  if (binding.kind === 'correctionPoint') return segments.length === 1 ? segments[0] : null;
  let end = segments[0].end;
  for (const segment of segments.slice(1)) {
    if (segment.start < end) return null;
    let cursor = end;
    for (const join of joins) {
      if (join.end <= cursor || join.start > cursor) continue;
      cursor = Math.min(segment.start, join.end);
      if (cursor === segment.start) break;
    }
    if (cursor !== segment.start) return null;
    end = segment.end;
  }
  return { start: segments[0].start, end };
}

export function activeCorrectionBindings(doc: DocNode, reviews: Review[]): ActiveCorrectionBinding[] {
  const collected = collectBindings(doc);
  const initialized = new Set(annotationMetadata(doc)?.initializedReviewIds ?? []);
  const result: ActiveCorrectionBinding[] = [];
  for (const binding of collected.bindings) {
    if (binding.kind === 'reviewAnchor' || !initialized.has(annotationKey(binding.reviewId, 'reviewed'))) continue;
    const review = reviews.find(item => item.id === binding.reviewId && item.status === 'reviewed');
    const correction = review?.corrections.find(item => item.id === binding.correctionId);
    const range = bindingRange(binding, collected.joins);
    if (!correction || !range || (binding.kind === 'correctionPoint') !== (correction.quote === '') || collected.text.slice(range.start, range.end) !== correction.quote) continue;
    result.push({ ...correction, ...range, id: `${binding.reviewId}_${correction.id}`, reviewId: binding.reviewId, correctionId: correction.id });
  }
  return result.sort((a, b) => a.start - b.start || a.end - b.end);
}

export const activeCorrections = (doc: DocNode, reviews: Review[]) => activeCorrectionBindings(doc, reviews);

export function activeReviewBindings(doc: DocNode, reviews: Review[]): ActiveReviewBinding[] {
  const collected = collectBindings(doc);
  const initialized = new Set(annotationMetadata(doc)?.initializedReviewIds ?? []);
  const result: ActiveReviewBinding[] = [];
  for (const binding of collected.bindings) {
    if (binding.kind !== 'reviewAnchor' || !initialized.has(annotationKey(binding.reviewId, 'marked'))) continue;
    const review = reviews.find(item => item.id === binding.reviewId);
    const range = bindingRange(binding, collected.joins);
    const quote = review?.target?.quote ?? review?.snapshotText;
    if (range && quote && collected.text.slice(range.start, range.end) === quote) result.push({ ...range, quote, reviewId: binding.reviewId });
  }
  return result;
}

/** Validate provenance without changing student content or teacher records. */
export function validateAnnotationReferences(doc: DocNode, reviews: Review[], options: { allowPendingReviews?: boolean } = {}): void {
  const raw = doc.attrs?.annotations;
  const metadata = annotationMetadata(doc) ?? { version: 1, initializedReviewIds: [] };
  if (raw !== undefined && raw !== null) {
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid annotation metadata.');
    const value = raw as Record<string, unknown>;
    if (value.version !== 1 || !Array.isArray(value.initializedReviewIds) || value.initializedReviewIds.length > 20000 || Object.keys(value).some(key => !['version', 'initializedReviewIds'].includes(key))) throw new Error('Invalid annotation metadata.');
    if (metadata.initializedReviewIds.length !== value.initializedReviewIds.length || new Set(metadata.initializedReviewIds).size !== metadata.initializedReviewIds.length) throw new Error('Annotation initialization keys must be unique strings.');
  }
  for (const key of metadata.initializedReviewIds) {
    const match = /^([a-zA-Z0-9_-]{1,100}):(marked|reviewed)$/.exec(key);
    if (!match) throw new Error('Invalid annotation initialization key.');
    const review = reviews.find(item => item.id === match[1]);
    if (match[2] === 'reviewed' && review?.status !== 'reviewed') throw new Error('Unknown reviewed annotation reference.');
    if (match[2] === 'marked' && !review && !options.allowPendingReviews) throw new Error('Unknown review annotation reference.');
  }
  const initialized = new Set(metadata.initializedReviewIds);
  const collected = collectBindings(doc);
  for (const binding of collected.bindings) {
    const range = bindingRange(binding, collected.joins);
    if (!range || (binding.kind !== 'correctionPoint' && range.end <= range.start)) throw new Error('Annotation anchors must form one complete contiguous passage.');
    const review = reviews.find(item => item.id === binding.reviewId);
    if (binding.kind === 'reviewAnchor') {
      if (!initialized.has(annotationKey(binding.reviewId, 'marked'))) throw new Error('Review anchor initialization is missing.');
      if (!review) { if (options.allowPendingReviews) continue; throw new Error('Unknown review anchor.'); }
      const quote = review.target?.quote ?? review.snapshotText;
      if (collected.text.slice(range.start, range.end) !== quote) throw new Error('Review anchor quote no longer matches its immutable submission.');
    } else {
      const correction = review?.status === 'reviewed' ? review.corrections.find(item => item.id === binding.correctionId) : undefined;
      if (!correction || !initialized.has(annotationKey(binding.reviewId, 'reviewed'))) throw new Error('Unknown teacher correction anchor.');
      if ((binding.kind === 'correctionPoint') !== (correction.quote === '') || collected.text.slice(range.start, range.end) !== correction.quote) throw new Error('Correction anchor quote no longer matches the teacher correction.');
    }
  }
}

/** A conflict copy is a new page, so opaque references cannot cross into it. */
export function stripAnnotationBindings(doc: DocNode): DocNode {
  function strip(node: DocNode): DocNode | null {
    if (node.type === 'correctionPoint') return null;
    let changed = false;
    const next: DocNode = { ...node };
    if (node.marks?.some(mark => mark.type === 'correctionAnchor' || mark.type === 'reviewAnchor')) {
      next.marks = node.marks.filter(mark => mark.type !== 'correctionAnchor' && mark.type !== 'reviewAnchor');
      if (!next.marks.length) delete next.marks;
      changed = true;
    }
    if (node.type === 'doc' && node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, 'annotations')) {
      next.attrs = { ...node.attrs }; delete next.attrs.annotations;
      if (!Object.keys(next.attrs).length) delete next.attrs;
      changed = true;
    }
    if (node.content) {
      const content = node.content.map(strip).filter((child): child is DocNode => child !== null);
      if (content.length !== node.content.length || content.some((child, index) => child !== node.content![index])) { next.content = content; changed = true; }
    }
    return changed ? next : node;
  }
  return strip(doc)!;
}
