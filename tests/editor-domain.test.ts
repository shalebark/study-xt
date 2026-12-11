import test from 'node:test';
import assert from 'node:assert/strict';
import { clipboardContents, documentHtml, latestCompletedReview } from '../lib/clipboard.ts';
import { documentText, textDocument, type Correction, type Page } from '../lib/model.ts';

function reviewedPage(text: string, corrections: Correction[]): Page {
  const content = textDocument(text);
  return {
    id: 'page-1', parentId: null, section: 'student', title: 'My writing', content, sources: [], revision: 1, updatedAt: 1, archived: false,
    reviews: [{ id: 'review-1', status: 'reviewed', submittedAt: 1, snapshot: content, snapshotText: documentText(content), snapshotHash: 'test-hash', sources: [], corrections, summary: 'Review of the submitted writing.' }],
  };
}

test('copy without corrections contains only the learner’s current writing', () => {
  const page = reviewedPage('私は猫が好き。', [{ id: 'c1', start: 2, end: 3, quote: '猫', replacement: '犬', explanation: 'An example explanation.' }]);
  const result = clipboardContents(page, false);
  assert.equal(result.text, '私は猫が好き。');
  assert.doesNotMatch(result.html, /<del|<ins|Teacher|explanation/);
});

test('copy with corrections preserves both the original and the teacher’s changes', () => {
  const page = reviewedPage('猫が好き。', [{ id: 'c1', start: 0, end: 1, quote: '猫', replacement: '犬', explanation: 'An example explanation.' }]);
  const result = clipboardContents(page, true);
  assert.match(result.text, /猫 → 犬 \[1\]/);
  assert.match(result.text, /\[1\] An example explanation\./);
  assert.match(result.html, /<del[^>]*>猫<\/del><ins[^>]*>犬<\/ins>/);
  assert.match(result.html, /An example explanation\./);
});

test('a newer version is never discarded by an annotated export', () => {
  const page = reviewedPage('First draft.', []);
  page.content = textDocument('A later draft.');
  const result = clipboardContents(page, true);
  assert.match(result.text, /Current writing\nA later draft\./);
  assert.match(result.text, /Reviewed version\nFirst draft\./);
});

test('rich exports escape learner text and teacher explanations', () => {
  const page = reviewedPage('<script>', [{ id: 'c1', start: 0, end: 8, quote: '<script>', replacement: '<img onerror="bad()">', explanation: '<script>bad()</script>' }]);
  const result = clipboardContents(page, true);
  assert.doesNotMatch(result.html, /<script>|<img onerror/);
  assert.match(result.html, /&lt;script&gt;/);
  assert.match(result.html, /&lt;img onerror=&quot;bad\(\)&quot;&gt;/);
});

test('UTF-16 offsets preserve emoji, insertions and block-boundary annotations', () => {
  const page = reviewedPage('🙂猫\n\n犬', [
    { id: 'c1', start: 2, end: 3, quote: '猫', replacement: 'ねこ', explanation: 'Reading.' },
    { id: 'c2', start: 4, end: 4, quote: '', replacement: 'そして', explanation: 'Connect the ideas.' },
  ]);
  const result = clipboardContents(page, true);
  assert.match(result.text, /🙂猫 → ねこ/);
  assert.match(result.html, /🙂<del[^>]*>猫<\/del>/);
  assert.match(result.html, /そして/);
});

test('original rich formatting is preserved without unsafe image or link URLs', () => {
  const html = documentHtml({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Heading' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Strong', marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'javascript:bad()' } }] }] },
    { type: 'image', attrs: { src: 'https://example.test/tracker.png' } },
  ] });
  assert.match(html, /<h2>Heading<\/h2>/);
  assert.match(html, /<strong>Strong<\/strong>/);
  assert.doesNotMatch(html, /javascript:|tracker/);
});

test('the latest submitted completed review is selected regardless of server array order', () => {
  const page = reviewedPage('Latest submission.', []);
  const newest = { ...page.reviews[0], id: 'newest', submittedAt: 30, completedAt: 40, summary: 'Newest submission review.' };
  const older = { ...page.reviews[0], id: 'older', submittedAt: 10, completedAt: 50, summary: 'An older review finished later.' };
  const marked = { ...page.reviews[0], id: 'marked', status: 'marked' as const, submittedAt: 60, summary: 'Not reviewed yet.' };
  for (const reviews of [[newest, older, marked], [older, marked, newest]]) {
    page.reviews = reviews;
    assert.equal(latestCompletedReview(page)?.id, 'newest');
    const copied = clipboardContents(page, true);
    assert.match(copied.text, /Newest submission review\./);
    assert.doesNotMatch(copied.text, /An older review finished later|Not reviewed yet/);
  }
});
