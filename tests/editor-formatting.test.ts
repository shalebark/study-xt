import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { COLOR_PALETTE, FONT_SIZES, Highlight, TextStyle, documentOffsetAt, documentTextBlocks, editorDocumentText, effectiveFontSize, floatingPosition, headingPrefix, isFontSize, isTextColor, positionAtDocumentOffset, resolveReviewTarget, sameEditorSelection, selectionDocumentRange } from '../lib/editor-formatting.ts';
import { documentText } from '../lib/model.ts';
import { AnnotationDocument, CorrectionAnchor, CorrectionPoint, ReviewAnchor } from '../lib/annotation-editor.ts';

test('heading prefixes accept compact Japanese/English forms and preserve the text', () => {
  assert.deepEqual(headingPrefix('#asdf'), { level: 1, prefixLength: 1, text: 'asdf' });
  assert.deepEqual(headingPrefix('##日本語のメモ'), { level: 2, prefixLength: 2, text: '日本語のメモ' });
  assert.deepEqual(headingPrefix('### A heading'), { level: 3, prefixLength: 4, text: 'A heading' });
  for (const text of ['####too deep', '#', '# ', 'word #heading', '＃日本語']) assert.equal(headingPrefix(text), null);
});

test('selection offsets match documentText for nested lists, Unicode, breaks and ink', () => {
  const schema = getSchema([StarterKit, Image, TextStyle, Highlight]);
  const doc = schema.nodeFromJSON({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Hi' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '日本' }, { type: 'hardBreak' }, { type: 'text', text: '語😀' }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }] },
    { type: 'image', attrs: { src: 'data:image/png;base64,AA==' } },
    { type: 'paragraph' },
  ] });
  const plain = documentText(doc.toJSON());
  assert.equal(editorDocumentText(doc), plain);
  assert.equal(plain, 'Hi\n\n日本\n語😀\n\nx\n\n[Ink]\n\n');
  const blocks = documentTextBlocks(doc);
  assert.deepEqual(blocks.map(block => [block.start, block.end]), [[0, 2], [4, 10], [12, 13], [15, 20], [22, 22]]);
  for (const block of blocks) {
    assert.equal(documentOffsetAt(doc, block.from), block.start);
    assert.equal(documentOffsetAt(doc, block.to), block.end);
    assert.equal(positionAtDocumentOffset(doc, block.start), block.from);
  }
  assert.deepEqual(selectionDocumentRange(doc, blocks[1].from + 1, blocks[2].to), { start: 5, end: 13 });
  assert.equal(plain.slice(5, 13), '本\n語😀\n\nx');
});

test('review checks survive appended writing and uniquely shifted targets without guessing duplicates', () => {
  const snapshot = '前の文。\n\n猫が好き。';
  const target = { start: 6, end: 11, quote: '猫が好き。' };
  assert.deepEqual(resolveReviewTarget(snapshot + '\n\n次の文。', snapshot, target), { start: 6, end: 11 });
  assert.deepEqual(resolveReviewTarget('追加。' + snapshot, snapshot, target), { start: 9, end: 14 });
  assert.equal(resolveReviewTarget('追加。' + snapshot + '猫が好き。', snapshot, target), null);
  assert.equal(resolveReviewTarget('前の文。\n\n犬が好き。', snapshot, target), null);
});

test('review checks do not move to uniquely retyped words elsewhere', () => {
  const snapshot = '猫が好き。別の文。';
  const target = { start: 0, end: 5, quote: '猫が好き。' };
  assert.equal(resolveReviewTarget('別の文。新しい猫が好き。', snapshot, target), null);
  assert.equal(resolveReviewTarget('前に追加。猫が好き。後ろも変更。', snapshot, target), null);
});

test('async clipboard guards reject selection movement even when the document is unchanged', () => {
  const captured = { from: 4, to: 10 };
  assert.equal(sameEditorSelection(captured, { from: 4, to: 10 }), true);
  assert.equal(sameEditorSelection(captured, { from: 11, to: 15 }), false);
  assert.equal(sameEditorSelection(captured, { from: 10, to: 10 }), false);
});

test('dropdown palettes contain only canonical safe colors and an explicit default', () => {
  assert.equal(COLOR_PALETTE.length, 10);
  assert.equal(COLOR_PALETTE[0].text, null);
  assert.equal(COLOR_PALETTE[0].highlight, null);
  for (const choice of COLOR_PALETTE.slice(1)) {
    assert.equal(isTextColor(choice.text), true);
    assert.equal(isTextColor(choice.highlight), true);
  }
});

test('floating menus stay inside a narrow or short viewport', () => {
  const position = floatingPosition({ left: 290, right: 315, top: 590, bottom: 615 }, 280, 180, 320, 640);
  assert.ok(position.left >= 14 && position.left + 280 <= 306);
  assert.ok(position.top >= 14 && position.top + 180 <= 626);
  assert.deepEqual(floatingPosition({ left: 0, right: 1, top: 0, bottom: 10 }, 280, 180, 320, 640), { left: 14, top: 24 });
});

test('formatting marks use only safe inline colors and supported font sizes', () => {
  assert.equal(isTextColor('#b3483a'), true);
  assert.equal(isTextColor('red;position:fixed'), false);
  assert.equal(isTextColor('url(https://example.test)'), false);
  assert.equal(isFontSize('20px'), true);
  assert.equal(isFontSize('calc(100vw)'), false);
  const schema = getSchema([StarterKit, TextStyle, Highlight]);
  const marks = [schema.marks.textStyle.create({ color: '#b3483a', fontSize: '20px' }), schema.marks.highlight.create({ color: '#fff2a8' })];
  assert.deepEqual(JSON.parse(JSON.stringify(marks.map(mark => mark.toJSON()))), [{ type: 'textStyle', attrs: { color: '#b3483a', fontSize: '20px', fontSizeVersion: null, fontFamily: null } }, { type: 'highlight', attrs: { color: '#fff2a8' } }]);
});

test('native choices are 14px–63px while safe legacy and imported quarter-pixel sizes remain readable', () => {
  assert.deepEqual(FONT_SIZES, Array.from({ length: 50 }, (_, index) => `${index + 14}px`));
  for (let quarter = 32; quarter <= 252; quarter++) assert.equal(isFontSize(`${quarter / 4}px`), true);
  for (const size of ['7px','64px','63.25px','08px','8.3px','8pt','16px;position:fixed','calc(16px)',16,null]) assert.equal(isFontSize(size), false);
});

test('legacy font pixels scale once without changing saved attributes; version 2 stays native', () => {
  for (const [raw,expected] of [['12px','21px'],['16px','28px'],['36px','63px'],['9px','15.75px']]) {
    const attrs={fontSize:raw};const original=JSON.stringify(attrs);
    assert.equal(effectiveFontSize(attrs),expected);
    assert.equal(effectiveFontSize({...attrs,fontSizeVersion:null}),expected);
    assert.equal(JSON.stringify(attrs),original);
  }
  assert.equal(effectiveFontSize({fontSize:'28px',fontSizeVersion:2}),'28px');
  assert.equal(effectiveFontSize({fontSize:'63px'}),'63px');
  assert.equal(effectiveFontSize({fontSize:'15.75px'}),'15.75px');
  assert.equal(effectiveFontSize({fontSize:'28px',fontSizeVersion:1}),null);
  assert.equal(effectiveFontSize({fontSize:'64px',fontSizeVersion:2}),null);
});

test('HTML font-size parsing records native version 2 so copied pixels never scale twice', () => {
  const definitions=TextStyle.config.addAttributes!.call({name:'textStyle',options:TextStyle.options,storage:TextStyle.storage,parent:undefined}) as Record<string,{parseHTML?:(element:HTMLElement)=>unknown;renderHTML?:(attrs:Record<string,unknown>)=>Record<string,string>}>;
  const element={style:{fontSize:'28px'}} as unknown as HTMLElement;
  const fontSize=definitions.fontSize.parseHTML!(element);
  const fontSizeVersion=definitions.fontSizeVersion.parseHTML!(element);
  assert.equal(fontSize,'28px');assert.equal(fontSizeVersion,2);
  assert.equal(effectiveFontSize({fontSize,fontSizeVersion}),'28px');
  assert.deepEqual(definitions.fontSize.renderHTML!({fontSize,fontSizeVersion}),{style:'font-size:28px'});
  assert.deepEqual(definitions.fontSize.renderHTML!({fontSize:'16px'}),{style:'font-size:28px'});
  const copied={style:{fontSize:'35px'}} as unknown as HTMLElement;
  const imported={fontSize:definitions.fontSize.parseHTML!(copied),fontSizeVersion:definitions.fontSizeVersion.parseHTML!(copied)};
  assert.equal(effectiveFontSize({fontSize:'20px'}),'35px');
  assert.equal(effectiveFontSize(imported),'35px');
});

test('zero-width teacher insertion anchors never change text or selection offsets', () => {
  const schema = getSchema([StarterKit, AnnotationDocument, CorrectionAnchor, ReviewAnchor, CorrectionPoint]);
  const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'A' },
    { type: 'correctionPoint', attrs: { reviewId: 'review', correctionId: 'point' } },
    { type: 'text', text: '😀B' },
  ] }] });
  assert.equal(editorDocumentText(doc), 'A😀B');
  assert.equal(documentText(doc.toJSON()), 'A😀B');
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(position => documentOffsetAt(doc, position)), [0, 1, 1, 2, 3, 4]);
  for (let offset = 0; offset <= 4; offset++) assert.equal(documentOffsetAt(doc, positionAtDocumentOffset(doc, offset)), offset);
  assert.deepEqual(selectionDocumentRange(doc, 3, 6), { start: 1, end: 4 });
});
