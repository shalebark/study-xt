import { documentText, type Correction, type DocNode, type Page, type Review } from './model.ts';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function latestCompletedReview(page: Page): Review | undefined {
  return [...page.reviews]
    .filter(review => review.status === 'reviewed')
    .sort((a, b) => b.submittedAt - a.submittedAt || (b.completedAt ?? 0) - (a.completedAt ?? 0))[0];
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
export function documentHtml(doc: DocNode, corrections: Correction[] = []): string {
  const sorted = [...corrections].sort((a, b) => a.start - b.start || a.end - b.end);
  const inserted = new Set<string>();
  let offset = 0;
  let blockCount = 0;
  const replacementAt = (position: number): string => sorted.map((c, index) => {
    if (c.end > position || inserted.has(c.id)) return '';
    inserted.add(c.id);
    return `${c.replacement ? `<ins style="color:#a93b35;text-decoration:none">${escapeHtml(c.replacement)}</ins>` : ''}<sup style="color:#a93b35">[${index + 1}]</sup>`;
  }).join('');
  const textHtml = (text: string): string => {
    const start = offset;
    const end = offset + text.length;
    const boundaries = new Set([start, end]);
    for (const c of sorted) {
      if (c.start > start && c.start < end) boundaries.add(c.start);
      if (c.end > start && c.end < end) boundaries.add(c.end);
    }
    const positions = [...boundaries].sort((a, b) => a - b);
    let html = replacementAt(start);
    for (let index = 0; index < positions.length - 1; index++) {
      const a = positions[index];
      const b = positions[index + 1];
      const original = escapeHtml(text.slice(a - start, b - start));
      const corrected = sorted.some(c => c.start < b && c.end > a);
      html += corrected ? `<del style="color:#a93b35">${original}</del>` : original;
      html += replacementAt(b);
    }
    offset = end;
    return html;
  };
  const inline = (node: DocNode): string => {
    if (node.type === 'hardBreak') return textHtml('\n').replace(/\n/g, '<br>');
    if (node.type !== 'text') return (node.content ?? []).map(inline).join('');
    let html = textHtml(node.text ?? '');
    for (const mark of node.marks ?? []) {
      if (mark.type === 'bold') html = `<strong>${html}</strong>`;
      if (mark.type === 'italic') html = `<em>${html}</em>`;
      if (mark.type === 'strike') html = `<s>${html}</s>`;
      if (mark.type === 'underline') html = `<u>${html}</u>`;
      if (mark.type === 'code') html = `<code>${html}</code>`;
      if (mark.type === 'link') {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
        if (/^(https?:|mailto:|#)/i.test(href)) html = `<a href="${escapeHtml(href)}">${html}</a>`;
      }
    }
    return html;
  };
  const block = (node: DocNode): string => {
    if (['paragraph', 'heading', 'codeBlock', 'image', 'ink'].includes(node.type)) {
      if (blockCount++) offset += 2;
      if (node.type === 'image' || node.type === 'ink') {
        const before = replacementAt(offset);
        offset += '[Ink]'.length;
        const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
        return `${before}${/^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/.test(src) ? `<p><img src="${escapeHtml(src)}" alt="Handwritten note" style="max-width:100%"></p>` : '<p>[Ink]</p>'}${replacementAt(offset)}`;
      }
      const content = (node.content ?? []).map(inline).join('') + replacementAt(offset);
      if (node.type === 'heading') {
        const level = Math.max(1, Math.min(6, Number(node.attrs?.level) || 1));
        return `<h${level}>${content}</h${level}>`;
      }
      if (node.type === 'codeBlock') return `<pre><code>${content}</code></pre>`;
      return `<p>${content || '<br>'}</p>`;
    }
    const content = (node.content ?? []).map(block).join('');
    if (node.type === 'bulletList') return `<ul>${content}</ul>`;
    if (node.type === 'orderedList') return `<ol>${content}</ol>`;
    if (node.type === 'listItem') return `<li>${content}</li>`;
    if (node.type === 'blockquote') return `<blockquote>${content}</blockquote>`;
    if (node.type === 'horizontalRule') return '<hr>';
    return content;
  };
  return block(doc);
}

export function clipboardContents(page: Page, withCorrections: boolean): { text: string; html: string } {
  const currentText = documentText(page.content);
  const currentHtml = documentHtml(page.content);
  const review = withCorrections ? latestCompletedReview(page) : undefined;
  if (!review) return { text: currentText, html: currentHtml };
  const corrections = [...review.corrections].sort((a, b) => a.start - b.start || a.end - b.end);
  const notesText = corrections.map((c, i) => `[${i + 1}] ${c.explanation}`).join('\n');
  const notesHtml = corrections.length ? `<aside style="color:#a93b35"><ol>${corrections.map(c => `<li>${escapeHtml(c.explanation)}</li>`).join('')}</ol></aside>` : '';
  const summaryText = review.summary ? `\n\nTeacher’s note\n${review.summary}` : '';
  const summaryHtml = review.summary ? `<aside style="color:#a93b35"><p><strong>Teacher’s note</strong></p><p>${escapeHtml(review.summary).replace(/\n/g, '<br>')}</p></aside>` : '';
  const reviewedText = annotatedText(review.snapshotText, corrections) + (notesText ? `\n\nTeacher’s corrections\n${notesText}` : '') + summaryText;
  const reviewedHtml = documentHtml(review.snapshot, corrections) + notesHtml + summaryHtml;
  const changed = JSON.stringify(page.content) !== JSON.stringify(review.snapshot);
  if (!changed) return { text: reviewedText, html: reviewedHtml };
  return {
    text: `Current writing\n${currentText}\n\nReviewed version\n${reviewedText}`,
    html: `<section><h2>Current writing</h2>${currentHtml}</section><section><h2>Reviewed version</h2>${reviewedHtml}</section>`,
  };
}

export async function copyPage(page: Page, withCorrections: boolean): Promise<void> {
  const detail: { pageId: string; content?: DocNode } = { pageId: page.id };
  window.dispatchEvent(new CustomEvent('notebook:flush-editor', { detail }));
  const contents = clipboardContents(detail.content ? { ...page, content: detail.content } : page, withCorrections);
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
