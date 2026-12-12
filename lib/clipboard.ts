import { documentText, type Correction, type DocNode, type Page, type Review } from './model.ts';
import { activeCorrections } from './annotations.ts';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export interface CopyRange { start: number; end: number }
export interface ClipboardContents { text: string; html: string }

export function latestCompletedReview(page: Page): Review | undefined {
  return [...page.reviews]
    .filter(review => review.status === 'reviewed')
    .sort((a, b) => b.submittedAt - a.submittedAt || (b.completedAt ?? 0) - (a.completedAt ?? 0))[0];
}

/** Combine compatible passage reviews. Newer reviews win overlapping edits. */
export function combinedCompletedReview(page: Page): Review | undefined {
  const latest = latestCompletedReview(page);
  if (!latest) return undefined;
  if (!latest.target) return latest;
  const compatible = page.reviews.filter(r => r.status === 'reviewed' && r.target && r.snapshotHash === latest.snapshotHash && JSON.stringify(r.snapshot) === JSON.stringify(latest.snapshot))
    .sort((a, b) => b.submittedAt - a.submittedAt || (b.completedAt ?? 0) - (a.completedAt ?? 0));
  if (compatible.length === 1) return latest;
  const corrections: Correction[] = [];
  const newerTargets: CopyRange[] = [];
  const effective: Review[] = [];
  for (const review of compatible) {
    const target = review.target!;
    let coveredUntil = target.start;
    for (const newer of [...newerTargets].sort((a,b) => a.start-b.start)) if (newer.start <= coveredUntil) coveredUntil = Math.max(coveredUntil,newer.end);
    if (coveredUntil >= target.end) continue;
    effective.push(review);
    for (const correction of review.corrections) {
      const superseded = newerTargets.some(t => correction.start === correction.end
        // A shared endpoint does not transfer an insertion to the adjacent
        // passage. Its owning review scope must overlap the newer scope.
        ? t.start < target.end && t.end > target.start && correction.start >= t.start && correction.start <= t.end
        : correction.start < t.end && correction.end > t.start);
      const overlaps = corrections.some(c => (c.start < correction.end && c.end > correction.start) || (c.start === c.end && correction.start === correction.end && c.start === correction.start));
      if (!superseded && !overlaps) corrections.push({ ...correction, id: `${review.id}_${correction.id}` });
    }
    newerTargets.push(target);
  }
  return { ...latest, id: `combined:${compatible.map(r => r.id).join(':')}`, corrections: corrections.sort((a, b) => a.start - b.start || a.end - b.end), summary: [...new Set(effective.map(r => r.summary).filter(Boolean))].join('\n\n') || undefined };
}

function normalizedRange(text: string, range?: CopyRange): CopyRange {
  if (!range) return { start: 0, end: text.length };
  if (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < 0 || range.end < range.start || range.end > text.length) throw new Error('The selected text range is invalid. Select the passage again.');
  return range;
}

function selectedCorrections(corrections: Correction[], range: CopyRange, _full: boolean): Correction[] {
  return corrections.filter(c => c.start === c.end ? c.start >= range.start && c.start <= range.end && range.end > range.start : c.start < range.end && c.end > range.start)
    .map(c => ({ ...c, start: Math.max(range.start, c.start), end: Math.min(range.end, c.end) }));
}

export function annotatedText(text: string, corrections: Correction[]): string {
  let cursor = 0;
  let output = '';
  [...corrections].sort((a, b) => a.start - b.start || a.end - b.end).forEach((correction, index) => {
    output += text.slice(cursor, correction.start);
    output += correction.quote ? `${correction.quote} → ${correction.replacement || '[delete]'}` : `[insert: ${correction.replacement}]`;
    output += ` [${index + 1}]`;
    cursor = correction.end;
  });
  return output + text.slice(cursor);
}

/** Render only the document nodes we support. Pasted HTML is never reused. */
export function documentHtml(doc: DocNode, corrections: Correction[] = [], requestedRange?: CopyRange): string {
  const text = documentText(doc);
  const range = normalizedRange(text, requestedRange);
  const sorted = selectedCorrections(corrections, range, !requestedRange).sort((a, b) => a.start - b.start || a.end - b.end);
  const inserted = new Set<string>();
  let offset = 0;
  let blockCount = 0;
  const replacementAt = (position: number): string => sorted.map((c, index) => {
    if (position < range.start || position > range.end || c.end > position || inserted.has(c.id)) return '';
    inserted.add(c.id);
    return `${c.replacement ? `<ins style="color:#a93b35;text-decoration:none">${escapeHtml(c.replacement)}</ins>` : ''}<sup style="color:#a93b35">[${index + 1}]</sup>`;
  }).join('');
  const textHtml = (text: string): string => {
    const start = offset;
    const end = offset + text.length;
    offset = end;
    const from = Math.max(start, range.start), to = Math.min(end, range.end);
    if (to <= from) return replacementAt(Math.max(start, Math.min(end, range.start)));
    const boundaries = new Set([from, to]);
    for (const c of sorted) {
      if (c.start > from && c.start < to) boundaries.add(c.start);
      if (c.end > from && c.end < to) boundaries.add(c.end);
    }
    const positions = [...boundaries].sort((a, b) => a - b);
    let html = replacementAt(from);
    for (let index = 0; index < positions.length - 1; index++) {
      const a = positions[index];
      const b = positions[index + 1];
      const original = escapeHtml(text.slice(a - start, b - start));
      const corrected = sorted.some(c => c.start < b && c.end > a);
      html += corrected ? `<del style="text-decoration-color:#b4483c">${original}</del>` : original;
      html += replacementAt(b);
    }
    return html;
  };
  const inline = (node: DocNode): string => {
    if (node.type === 'hardBreak') return textHtml('\n').replace(/\n/g, '<br>');
    if (node.type !== 'text') return (node.content ?? []).map(inline).join('');
    let html = textHtml(node.text ?? '');
    if (!html) return '';
    for (const mark of node.marks ?? []) {
      if (mark.type === 'bold') html = `<strong>${html}</strong>`;
      if (mark.type === 'italic') html = `<em>${html}</em>`;
      if (mark.type === 'strike' || mark.type === 'underline') {
        const tag = mark.type === 'strike' ? 's' : 'u';
        const color = mark.attrs?.color;
        const style = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? ` style="text-decoration-color:${color}"` : '';
        html = `<${tag}${style}>${html}</${tag}>`;
      }
      if (mark.type === 'code') html = `<code>${html}</code>`;
      if (mark.type === 'textStyle') {
        const styles: string[] = [];
        const color = mark.attrs?.color, size = mark.attrs?.fontSize, family = mark.attrs?.fontFamily;
        if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) styles.push(`color:${color}`);
        if (typeof size === 'string' && /^(?:[89]|[12][0-9]|3[0-6])px$/.test(size)) styles.push(`font-size:${size}`);
        if (family === 'handwriting') styles.push('font-family:Caveat,Zen Kurenaido,cursive');
        if (family === 'serif') styles.push('font-family:Georgia,Yu Mincho,serif');
        if (family === 'sans') styles.push('font-family:Arial,Yu Gothic,sans-serif');
        if (styles.length) html = `<span style="${styles.join(';')}">${html}</span>`;
      }
      if (mark.type === 'highlight') {
        const color = mark.attrs?.color;
        if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) html = `<mark style="background-color:${color};color:inherit">${html}</mark>`;
      }
      if (mark.type === 'link') {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
        if (/^(https?:|mailto:|#)/i.test(href)) html = `<a href="${escapeHtml(href)}">${html}</a>`;
      }
    }
    return html;
  };
  const block = (node: DocNode): string => {
    // Spatial layout is app state. Clipboard prose retains document order and
    // rich writing without absolute positioning or rectangle decorations.
    if (node.type === 'canvasRegion'||node.type==='notebookFlow') return (node.content ?? []).map(block).join('');
    if (['paragraph', 'heading', 'codeBlock', 'image', 'ink'].includes(node.type)) {
      if (blockCount++) offset += 2;
      const start = offset;
      if (node.type === 'image' || node.type === 'ink') {
        const before = replacementAt(offset);
        offset += '[Ink]'.length;
        if (requestedRange && (offset <= range.start || start >= range.end)) return '';
        const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
        return `${before}${/^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/.test(src) ? `<p><img src="${escapeHtml(src)}" alt="Handwritten note" style="max-width:100%"></p>` : '<p>[Ink]</p>'}${replacementAt(offset)}`;
      }
      const content = (node.content ?? []).map(inline).join('') + replacementAt(offset);
      if (requestedRange && !content && !(start >= range.start && start < range.end && start === offset)) return '';
      if (node.type === 'heading') {
        const level = Math.max(1, Math.min(6, Number(node.attrs?.level) || 1));
        return `<h${level}>${content}</h${level}>`;
      }
      if (node.type === 'codeBlock') return `<pre><code>${content}</code></pre>`;
      return `<p>${content || '<br>'}</p>`;
    }
    const content = (node.content ?? []).map(block).join('');
    if (requestedRange && !content && node.type !== 'horizontalRule') return '';
    if (node.type === 'bulletList') return `<ul>${content}</ul>`;
    if (node.type === 'orderedList') return `<ol>${content}</ol>`;
    if (node.type === 'listItem') return `<li>${content}</li>`;
    if (node.type === 'blockquote') return `<blockquote>${content}</blockquote>`;
    if (node.type === 'horizontalRule') return !requestedRange || (offset > range.start && offset < range.end) ? '<hr>' : '';
    return content;
  };
  return block(doc);
}

export function clipboardContents(page: Page, withCorrections: boolean, requestedRange?: CopyRange): ClipboardContents {
  const currentText = documentText(page.content);
  const range = normalizedRange(currentText, requestedRange);
  const currentHtml = documentHtml(page.content, [], requestedRange);
  if (page.content.attrs?.annotations) {
    const corrections = withCorrections ? selectedCorrections(activeCorrections(page.content, page.reviews), range, !requestedRange) : [];
    const selectedText = currentText.slice(range.start, range.end);
    const relative = corrections.map(c => ({ ...c, start: c.start - range.start, end: c.end - range.start, quote: currentText.slice(c.start, c.end) }));
    const notesText = corrections.map((c, i) => `[${i + 1}] ${c.explanation}`).join('\n');
    const notesHtml = corrections.length ? `<aside style="color:#b4483c"><ol>${corrections.map(c => `<li>${escapeHtml(c.explanation)}</li>`).join('')}</ol></aside>` : '';
    return {
      text: annotatedText(selectedText, relative) + (notesText ? `\n\nTeacher’s corrections\n${notesText}` : ''),
      html: documentHtml(page.content, corrections, requestedRange) + notesHtml,
    };
  }
  const review = withCorrections ? combinedCompletedReview(page) : undefined;
  if (!review) return { text: currentText.slice(range.start, range.end), html: currentHtml };
  const changed = JSON.stringify(page.content) !== JSON.stringify(review.snapshot);
  if (requestedRange && changed) return { text: currentText.slice(range.start, range.end), html: currentHtml };
  const reviewRange = requestedRange ?? { start: 0, end: review.snapshotText.length };
  const corrections = selectedCorrections(review.corrections, reviewRange, !requestedRange).sort((a, b) => a.start - b.start || a.end - b.end);
  const notesText = corrections.map((c, i) => `[${i + 1}] ${c.explanation}`).join('\n');
  const notesHtml = corrections.length ? `<aside style="color:#a93b35"><ol>${corrections.map(c => `<li>${escapeHtml(c.explanation)}</li>`).join('')}</ol></aside>` : '';
  const summary = requestedRange ? undefined : review.summary;
  const summaryText = summary ? `\n\nTeacher’s note\n${summary}` : '';
  const summaryHtml = summary ? `<aside style="color:#a93b35"><p><strong>Teacher’s note</strong></p><p>${escapeHtml(summary).replace(/\n/g, '<br>')}</p></aside>` : '';
  const selectedText = review.snapshotText.slice(reviewRange.start, reviewRange.end);
  const relativeCorrections = corrections.map(c => ({...c,start:c.start-reviewRange.start,end:c.end-reviewRange.start,quote:selectedText.slice(c.start-reviewRange.start,c.end-reviewRange.start)}));
  const reviewedText = annotatedText(selectedText, relativeCorrections) + (notesText ? `\n\nTeacher’s corrections\n${notesText}` : '') + summaryText;
  const reviewedHtml = documentHtml(review.snapshot, corrections, requestedRange) + notesHtml + summaryHtml;
  if (!changed) return { text: reviewedText, html: reviewedHtml };
  return {
    text: `Current writing\n${currentText}\n\nReviewed version\n${reviewedText}`,
    html: `<section><h2>Current writing</h2>${currentHtml}</section><section><h2>Reviewed version</h2>${reviewedHtml}</section>`,
  };
}

export async function copyPage(page: Page, withCorrections: boolean, range?: CopyRange): Promise<void> {
  const detail: { pageId: string; content?: DocNode } = { pageId: page.id };
  window.dispatchEvent(new CustomEvent('notebook:flush-editor', { detail }));
  const contents = clipboardContents(detail.content ? { ...page, content: detail.content } : page, withCorrections, range);
  await writeClipboard(contents);
}

export async function writeClipboard(contents: ClipboardContents): Promise<void> {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([contents.text], { type: 'text/plain' }),
        'text/html': new Blob([contents.html], { type: 'text/html' }),
      })]);
      return;
    } catch (error) {
      // Some mobile browsers permit text writes but not HTML clipboard content.
      if (!(error instanceof DOMException) || !['NotAllowedError', 'NotSupportedError', 'DataError'].includes(error.name)) throw error;
    }
  }
  if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(contents.text); return; }
  throw new Error('Clipboard access is unavailable in this browser. Open the app over HTTPS to copy.');
}
