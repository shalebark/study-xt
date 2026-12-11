import assert from 'node:assert/strict';
import test from 'node:test';
import { ANNOTATION_LABEL, annotationPixels as px, annotationRect, layoutCorrectionAnnotations, type AnnotationRect, type MeasuredAnnotation } from '../lib/correction-layout.ts';

const rect=(left:number,top:number,width:number,height:number)=>annotationRect(px(left),px(top),px(width),px(height));
const bounds = rect(0, 0, 500, 400);
const writing = rect(50, 40, 350, 300);
const measured = (id: string, anchor: AnnotationRect, naturalWidth = 55, fontSize = 18): MeasuredAnnotation => ({ id, fragments: [anchor], fontSize:px(fontSize), naturalWidth:px(naturalWidth), lineHeight:px(17), heightAtWidth: width => Math.ceil(px(naturalWidth) / Math.max(1, width)) * px(17) });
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
  assert.ok(Math.abs(label.rect.top - anchor.top) < px(2));
});

test('a right-margin review check does not push writing far past the sentence', () => {
  const anchor = rect(100, 100, 45, 18);
  const headingAbove = rect(70, 76, 270, 22);
  const continuation = rect(146, 100, 175, 18);
  const check: AnnotationRect = { ...rect(460, 100, 16, 20), kind: 'decoration' };
  const [label] = layoutCorrectionAnnotations([measured('a', anchor, 65)], [anchor, headingAbove, continuation, check], bounds, writing);
  assert.ok(label.rect.left > continuation.right && label.rect.right < check.left);
  assert.ok(Math.abs(label.rect.top - anchor.top) < px(2));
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
  assert.ok(label.rect.width < px(200));
  assert.ok(label.rect.height > px(17));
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
  assert.ok(labels.find(label=>label.id==='first')!.rect.top>px(1700));
  assert.ok(labels.find(label=>label.id==='last')!.rect.top>px(5300));
});

test('moving the complete document coordinate frame preserves placements and leader geometry',()=>{
  const anchor=rect(100,1800,45,18),above=rect(70,1778,250,18),continuation=rect(146,1800,130,18);
  const documentBounds=rect(0,-27,500,6000),documentWriting=rect(50,0,350,5900),shift=px(-1450);
  const translated=(value:AnnotationRect)=>annotationRect(value.left,value.top+shift,value.width,value.height);
  const [before]=layoutCorrectionAnnotations([measured('a',anchor)],[anchor,above,continuation],documentBounds,documentWriting);
  const [after]=layoutCorrectionAnnotations([measured('a',translated(anchor))],[anchor,above,continuation].map(translated),translated(documentBounds),translated(documentWriting));
  assert.equal(after.placement,before.placement);assert.equal(after.compact,before.compact);
  assert.deepEqual(after.rect,translated(before.rect));
  assert.deepEqual(after.leader,before.leader.map(point=>({...point,y:point.y+shift})));
});

test('native enlarged teacher labels use their larger line height and clearance without transforming coordinates',()=>{
  const anchor=annotationRect(100,200,90,28);
  const item:MeasuredAnnotation={id:'native',fragments:[anchor],fontSize:ANNOTATION_LABEL.fontSize,naturalWidth:160,lineHeight:ANNOTATION_LABEL.lineHeight,heightAtWidth:()=>ANNOTATION_LABEL.lineHeight};
  const [label]=layoutCorrectionAnnotations([item],[anchor],annotationRect(0,0,1000,800),annotationRect(60,0,800,750));
  assert.equal(item.fontSize,26.25);
  assert.equal(label.rect.width,160,'DOM-measured widths are already native pixels and must not be scaled twice.');
  assert.equal(label.rect.height,33.25);
  assert.equal(anchor.top-label.rect.bottom,3.5);
});

test('long native teacher replacements wrap at the proportionally enlarged right-side cap',()=>{
  const anchor=annotationRect(100,200,90,28),naturalWidth=500;
  const item:MeasuredAnnotation={id:'native-long',fragments:[anchor],fontSize:ANNOTATION_LABEL.fontSize,naturalWidth,lineHeight:ANNOTATION_LABEL.lineHeight,heightAtWidth:width=>Math.ceil(naturalWidth/width)*ANNOTATION_LABEL.lineHeight};
  const [label]=layoutCorrectionAnnotations([item],[anchor],annotationRect(0,0,1200,800),annotationRect(60,0,1000,750));
  assert.equal(label.placement,'right');
  assert.equal(label.rect.width,385);
  assert.equal(label.rect.height,66.5);
  assert.ok(!overlaps(label.rect,anchor));
});
