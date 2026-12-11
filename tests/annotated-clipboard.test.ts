import test from 'node:test';
import assert from 'node:assert/strict';
import { clipboardContents, documentHtml } from '../lib/clipboard.ts';
import { textDocument, type Page } from '../lib/model.ts';

function sample(): Page {
  return {
    id: 'sample', parentId: null, section: 'student', title: 'Sample', sources: [], revision: 1, updatedAt: 1, archived: false,
    content: { type: 'doc', attrs: { annotations: { version: 1, initializedReviewIds: ['review:marked', 'review:reviewed'] } }, content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'New words. ' },
      { type: 'text', text: '猫', marks: [{ type: 'textStyle', attrs: { color: '#337ea9', fontFamily: 'serif' } }, { type: 'correctionAnchor', attrs: { reviewId: 'review', correctionId: 'animal' } }] },
      { type: 'text', text: 'が好き。' },
    ] }] },
    reviews: [{ id: 'review', status: 'reviewed', submittedAt: 1, completedAt: 2, snapshot: textDocument('猫が好き。'), snapshotText: '猫が好き。', snapshotHash: 'sample', sources: [], corrections: [{ id: 'animal', start: 0, end: 1, quote: '猫', replacement: '犬', explanation: 'Fictional sample correction.' }] }],
  };
}

test('a single editable page copies current writing and its shifted active corrections', () => {
  const page = sample();
  const copied = clipboardContents(page, true);
  assert.match(copied.text, /^New words\. 猫 → 犬 \[1\]が好き。/);
  assert.doesNotMatch(copied.text, /Current writing|Reviewed version/);
  assert.match(copied.html, /color:#337ea9/);
  assert.match(copied.html, /<del style="text-decoration-color:#b4483c">猫<\/del>/);
  assert.doesNotMatch(copied.html, /<del[^>]*style="color:/);
  assert.match(clipboardContents(page, true, { start: 11, end: 12 }).text, /^猫 → 犬/);
});

test('removed annotation anchors do not export stale reviews, even when words are retyped', () => {
  const page = sample();
  page.content.content![0].content![1].marks = [{ type: 'textStyle', attrs: { color: '#337ea9' } }];
  const copied = clipboardContents(page, true);
  assert.equal(copied.text, 'New words. 猫が好き。');
  assert.doesNotMatch(copied.html, /<ins|<del|Fictional sample correction/);
  const plain = clipboardContents(sample(), false);
  assert.equal(plain.text, 'New words. 猫が好き。');
  assert.doesNotMatch(plain.html, /correctionAnchor|reviewId|<ins|<del/);
});

test('clipboard font families serialize only safe choices', () => {
  const doc = textDocument('sample');
  doc.content![0].content![0].marks = [{ type: 'textStyle', attrs: { fontFamily: 'sans' } }];
  assert.match(documentHtml(doc), /font-family:Arial,Yu Gothic,sans-serif/);
  doc.content![0].content![0].marks![0].attrs!.fontFamily = 'url(https://example.test/tracker)';
  assert.doesNotMatch(documentHtml(doc), /font-family|tracker/);
});
