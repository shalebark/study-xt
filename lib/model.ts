export type Section = 'student' | 'teacher';
export interface DocNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: DocNode[];
}
export interface AnnotationMetadata { version: 1; initializedReviewIds: string[] }
export interface CorrectionReference { reviewId: string; correctionId: string }
export interface ActiveCorrectionBinding extends Correction, CorrectionReference {}
export interface ActiveReviewBinding extends ReviewTarget { reviewId: string }
export interface Source {
  id: string;
  title: string;
  type: 'text' | 'audio' | 'pdf' | 'image';
  text?: string;
  url?: string;
  mime?: string;
  localBlobId?: string;
  segments?: { start: number; end: number; text: string }[];
  provenance?: string;
}
export interface Correction {
  id: string;
  start: number;
  end: number;
  quote: string;
  replacement: string;
  explanation: string;
  category?: string;
}
export interface ReviewTarget {
  start: number;
  end: number;
  quote: string;
}
export interface Review {
  id: string;
  status: 'marked' | 'reviewed';
  submittedAt: number;
  completedAt?: number;
  snapshot: DocNode;
  snapshotText: string;
  snapshotHash: string;
  sources: Source[];
  target?: ReviewTarget;
  corrections: Correction[];
  summary?: string;
}
export interface Page {
  id: string;
  parentId: string | null;
  section: Section;
  title: string;
  content: DocNode;
  sources: Source[];
  reviews: Review[];
  revision: number;
  updatedAt: number;
  archived: boolean;
}
export const emptyDocument = (): DocNode => ({ type: 'doc', content: [{ type: 'paragraph' }] });
export function documentText(doc: DocNode): string {
  const blocks: string[] = [];
  function inline(node: DocNode): string {
    if (node.type === 'text') return node.text ?? '';
    if (node.type === 'hardBreak') return '\n';
    if (node.type === 'image' || node.type === 'ink') return '[Ink]';
    return (node.content ?? []).map(inline).join('');
  }
  function walk(node: DocNode) {
    if (['paragraph', 'heading', 'codeBlock', 'image', 'ink'].includes(node.type)) blocks.push(inline(node));
    else for (const child of node.content ?? []) walk(child);
  }
  walk(doc);
  return blocks.join('\n\n');
}
export async function hashDocument(doc: DocNode): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(doc)));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
export function textDocument(text: string): DocNode {
  return { type: 'doc', content: text.split(/\n\n/).map(t => ({ type: 'paragraph', ...(t ? { content: [{ type: 'text', text: t }] } : {}) })) };
}
export function newPage(section: Section = 'student', parentId: string | null = null): Page {
  return { id: crypto.randomUUID(), section, parentId, title: 'Untitled', content: emptyDocument(), sources: [], reviews: [], revision: 0, updatedAt: Date.now(), archived: false };
}
export function validateReviewTarget(text: string, value: unknown): ReviewTarget {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Select a passage to mark for review.');
  const target = value as Record<string, unknown>;
  if (Object.keys(target).some(key => !['start', 'end', 'quote'].includes(key))) throw new Error('Review targets contain only start, end, and quote.');
  const { start, end, quote } = target;
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > text.length) throw new Error('Review selection offsets are invalid. Use UTF-16 offsets.');
  if (typeof quote !== 'string' || !quote.trim() || text.slice(start, end) !== quote) throw new Error('Review selection does not match the submitted writing. Select the passage again.');
  const splitsSurrogate = (at: number) => at > 0 && at < text.length && /[\uD800-\uDBFF]/.test(text.charAt(at - 1)) && /[\uDC00-\uDFFF]/.test(text.charAt(at));
  if (splitsSurrogate(start) || splitsSurrogate(end)) throw new Error('Review selection must contain complete characters.');
  return { start, end, quote };
}
export function validateCorrections(text: string, corrections: Correction[], target?: ReviewTarget): void {
  if (target) validateReviewTarget(text, target);
  if (corrections.length > 250) throw new Error('Too many corrections in one review.');
  if (corrections.some(c => !c || typeof c !== 'object')) throw new Error('Corrections must be objects.');
  let previousEnd = -1;
  const ids = new Set<string>();
  for (const c of [...corrections].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(c.id) || ids.has(c.id)) throw new Error('Correction IDs must be unique, bounded strings.');
    if (typeof c.quote !== 'string' || (c.category !== undefined && (typeof c.category !== 'string' || c.category.length > 100))) throw new Error('Correction quote and category must be strings.');
    ids.add(c.id);
    if (!Number.isInteger(c.start) || !Number.isInteger(c.end) || c.start < 0 || c.end < c.start || c.end > text.length) throw new Error('Correction offsets are invalid. Use UTF-16 offsets.');
    if (text.slice(c.start, c.end) !== c.quote) throw new Error('Correction quote does not match the submitted snapshot.');
    if (target && (c.start < target.start || c.end > target.end)) throw new Error('Corrections must stay within the selected review passage.');
    if (c.start < previousEnd) throw new Error('Corrections must not overlap.');
    if (typeof c.replacement !== 'string' || typeof c.explanation !== 'string') throw new Error('A correction needs a replacement and explanation.');
    if (c.replacement.length > 10000 || c.explanation.length > 20000) throw new Error('Correction text is too long.');
    previousEnd = c.end;
  }
}
export function validateParent(page: Pick<Page, 'id' | 'parentId' | 'section'>, pages: Pick<Page, 'id' | 'parentId' | 'section' | 'archived'>[]): void {
  const seen = new Set([page.id]);
  let id = page.parentId;
  while (id) {
    if (seen.has(id)) throw new Error('A page cannot contain itself.');
    seen.add(id);
    const parent = pages.find(p => p.id === id && !p.archived);
    if (!parent || parent.section !== page.section) throw new Error('Parent must be an active page in the same section.');
    id = parent.parentId;
  }
}
