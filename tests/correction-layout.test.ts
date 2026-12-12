import assert from 'node:assert/strict';
import test from 'node:test';
import { annotationRect as rect, layoutCorrectionAnnotations, type AnnotationRect, type MeasuredAnnotation } from '../lib/correction-layout.ts';

const bounds = rect(0, 0, 500, 400);
const writing = rect(50, 40, 350, 300);
const measured = (id: string, anchor: AnnotationRect, naturalWidth = 55, fontSize = 18): MeasuredAnnotation => ({ id, fragments: [anchor], fontSize, naturalWidth, lineHeight: 17, heightAtWidth: width => Math.ceil(naturalWidth / Math.max(1, width)) * 17 });
const overlaps = (a: AnnotationRect, b: AnnotationRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

test('uses the free gap above ordinary writing', () => {
  const anchor = rect(100, 100, 45, 18);
  const [label] = layoutCorrectionAnnotations([measured('a', anchor)], [anchor], bounds, writing);
  assert.equal(label.placement, 'above');
  assert.ok(label.rect.bottom < anchor.top);
  assert.equal(label.leader.length, 0);
});

test('occupied text above sends the replacement beside its own passage', () => {
  const anchor = rect(100, 100, 45, 18);
  const previousLine = rect(70, 78, 160, 18);
  const [label] = layoutCorrectionAnnotations([measured('a', anchor)], [anchor, previousLine], bounds, writing);
  assert.equal(label.placement, 'right');
  assert.ok(label.rect.left >= anchor.right);
  assert.ok(!overlaps(label.rect, previousLine));
});

test('enlarged writing still uses a genuinely empty gap above', () => {
  const anchor = rect(100, 100, 90, 32);
  const [label] = layoutCorrectionAnnotations([measured('large', anchor, 65, 28)], [anchor], bounds, writing);
  assert.equal(label.placement, 'above');
  assert.ok(label.rect.bottom < anchor.top);
  assert.ok(!overlaps(label.rect, anchor));
});

test('enlarged writing uses the right when actual ink occupies the gap above', () => {
  const anchor = rect(100, 100, 90, 32);
  const previousLine = rect(70, 76, 220, 22);
  const [label] = layoutCorrectionAnnotations([measured('large', anchor, 65, 32)], [anchor, previousLine], bounds, writing);
  assert.equal(label.placement, 'right');
  assert.ok(!overlaps(label.rect, previousLine));
  assert.ok(!overlaps(label.rect, anchor));
});

test('a continuation after a correction is not covered by a replacement', () => {
  const anchor = rect(100, 100, 45, 18);
  const previousLine = rect(70, 78, 200, 18);
  const continuation = rect(146, 100, 175, 18);
  const [label] = layoutCorrectionAnnotations([measured('a', anchor, 65)], [anchor, previousLine, continuation], bounds, writing);
  assert.equal(label.placement, 'right');
  assert.ok(!overlaps(label.rect, continuation));
  assert.ok(label.rect.left > continuation.right);
  assert.ok(Math.abs(label.rect.top - anchor.top) < 2);
});

test('a right-margin review check does not push writing far past the sentence', () => {
  const anchor = rect(100, 100, 45, 18);
  const headingAbove = rect(70, 76, 270, 22);
  const continuation = rect(146, 100, 175, 18);
  const check: AnnotationRect = { ...rect(460, 100, 16, 20), kind: 'decoration' };
  const [label] = layoutCorrectionAnnotations([measured('a', anchor, 65)], [anchor, headingAbove, continuation, check], bounds, writing);
  assert.ok(label.rect.left > continuation.right && label.rect.right < check.left);
  assert.ok(Math.abs(label.rect.top - anchor.top) < 2);
});

test('nearby teacher labels do not collide with each other', () => {
  const a = rect(100, 100, 40, 18);
  const b = rect(150, 100, 40, 18);
  const labels = layoutCorrectionAnnotations([measured('a', a, 80), measured('b', b, 80)], [a, b], bounds, writing);
  assert.equal(labels.length, 2);
  assert.ok(!overlaps(labels[0].rect, labels[1].rect));
});

test('a narrow right-hand space wraps replacement writing without covering ink', () => {
  const anchor = rect(150, 100, 100, 32);
  const narrowBounds = rect(0, 0, 330, 400);
  const previousLine = rect(0, 78, 330, 18);
  const [label] = layoutCorrectionAnnotations([measured('long', anchor, 200, 28)], [anchor, previousLine], narrowBounds, rect(20, 40, 260, 300));
  assert.equal(label.placement, 'right');
  assert.ok(label.rect.width < 200);
  assert.ok(label.rect.height > 17);
  assert.ok(label.rect.right <= narrowBounds.right);
  assert.ok(!overlaps(label.rect, anchor));
});

test('a crowded mobile line uses a local disclosure instead of covering text', () => {
  const anchor = rect(120, 100, 152, 28);
  const previousLine = rect(0, 78, 300, 18);
  const nextLines = rect(0, 130, 300, 170);
  const [label] = layoutCorrectionAnnotations([measured('crowded', anchor, 120, 28)], [anchor, previousLine, nextLines], rect(0, 0, 300, 400), rect(25, 40, 250, 300));
  assert.equal(label.compact, true);
  assert.ok(label.rect.left >= anchor.right);
  assert.ok(!overlaps(label.rect, nextLines));
});

test('labels stay within the viewport when an anchor is partly scrolled out', () => {
  const anchor = rect(100, 5, 45, 18);
  const visible = rect(9, 9, 482, 382);
  const [label] = layoutCorrectionAnnotations([measured('top', anchor)], [anchor], visible, writing);
  assert.ok(label.rect.top >= visible.top);
  assert.ok(label.rect.bottom <= visible.bottom);
});

test('document-sized layout keeps teacher labels for passages far outside the visible viewport',()=>{
  const first=rect(80,1800,90,18),last=rect(80,5400,90,18);
  const labels=layoutCorrectionAnnotations([measured('first',first),measured('last',last)],[first,last],rect(-100,-27,900,6000),rect(0,0,700,5900));
  assert.equal(labels.length,2);
  assert.ok(labels.find(label=>label.id==='first')!.rect.top>1700);
  assert.ok(labels.find(label=>label.id==='last')!.rect.top>5300);
});

test('moving the complete document coordinate frame preserves placements and leader geometry',()=>{
  const anchor=rect(100,1800,45,18),above=rect(70,1778,250,18),continuation=rect(146,1800,130,18);
  const documentBounds=rect(0,-27,500,6000),documentWriting=rect(50,0,350,5900),shift=-1450;
  const translated=(value:AnnotationRect)=>rect(value.left,value.top+shift,value.width,value.height);
  const [before]=layoutCorrectionAnnotations([measured('a',anchor)],[anchor,above,continuation],documentBounds,documentWriting);
  const [after]=layoutCorrectionAnnotations([measured('a',translated(anchor))],[anchor,above,continuation].map(translated),translated(documentBounds),translated(documentWriting));
  assert.equal(after.placement,before.placement);assert.equal(after.compact,before.compact);
  assert.deepEqual(after.rect,translated(before.rect));
  assert.deepEqual(after.leader,before.leader.map(point=>({...point,y:point.y+shift})));
});

const owned=(regionId:string,value:AnnotationRect):AnnotationRect=>({...value,regionId});
const scoped=(regionId:string,id:string,anchor:AnnotationRect,naturalWidth=55):MeasuredAnnotation=>({...measured(id,anchor,naturalWidth),regionIds:[regionId]});

test('another region above the passage can overlap a correction without relocating it',()=>{
  const anchor=rect(100,100,45,18),foreign=owned('float',rect(70,78,200,18));
  const item=scoped('flow','a',anchor);
  const [baseline]=layoutCorrectionAnnotations([item],[owned('flow',anchor)],bounds,writing);
  const [label]=layoutCorrectionAnnotations([item],[owned('flow',anchor),foreign],bounds,writing);
  assert.equal(label.placement,'above');
  assert.deepEqual(label.rect,baseline.rect);
  assert.deepEqual(label.leader,baseline.leader);
  assert.ok(overlaps(label.rect,foreign));
});

test('the same text geometry in the owning region still sends a correction beside the passage',()=>{
  const anchor=rect(100,100,45,18),above=owned('flow',rect(70,78,200,18));
  const [label]=layoutCorrectionAnnotations([scoped('flow','a',anchor)],[owned('flow',anchor),above],bounds,writing);
  assert.equal(label.placement,'right');
  assert.ok(!overlaps(label.rect,above));
});

test('foreign text continuing the same visual row cannot push the teacher label away',()=>{
  const anchor=rect(100,100,45,18),above=owned('flow',rect(70,78,200,18)),foreign=owned('float',rect(146,100,175,18));
  const item=scoped('flow','a',anchor,65);
  const [baseline]=layoutCorrectionAnnotations([item],[owned('flow',anchor),above],bounds,writing);
  const [label]=layoutCorrectionAnnotations([item],[owned('flow',anchor),above,foreign],bounds,writing);
  assert.equal(label.placement,'right');
  assert.deepEqual(label.rect,baseline.rect);
  assert.ok(overlaps(label.rect,foreign));
});

test('teacher labels from different regions may overlap while labels within one region avoid each other',()=>{
  const anchor=rect(100,100,40,18);
  const separate=layoutCorrectionAnnotations([scoped('flow','main',anchor,80),scoped('float','floating',anchor,80)],[owned('flow',anchor),owned('float',anchor)],bounds,writing);
  assert.equal(separate.length,2);
  assert.deepEqual(separate[0].rect,separate[1].rect);
  const together=layoutCorrectionAnnotations([scoped('flow','main',anchor,80),scoped('flow','second',anchor,80)],[owned('flow',anchor)],bounds,writing);
  assert.equal(together.length,2);
  assert.ok(!overlaps(together[0].rect,together[1].rect));
});

test('a correction spanning regions avoids its own source regions and ignores unrelated writing',()=>{
  const anchor=rect(100,100,45,18),above=owned('float',rect(70,78,200,18)),foreign=owned('unrelated',rect(146,100,175,18));
  const item={...measured('cross',anchor,65),regionIds:['flow','float']};
  const [baseline]=layoutCorrectionAnnotations([item],[owned('flow',anchor),above],bounds,writing);
  const [label]=layoutCorrectionAnnotations([item],[owned('flow',anchor),above,foreign],bounds,writing);
  assert.equal(label.placement,'right');
  assert.deepEqual(label.rect,baseline.rect);
  assert.ok(!overlaps(label.rect,above));
});
