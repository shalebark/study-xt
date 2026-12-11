import test from 'node:test';
import assert from 'node:assert/strict';
import { activeCorrectionBindings, activeCorrections, activeReviewBindings, annotationKey, annotationMetadata, stripAnnotationBindings, validateAnnotationReferences } from '../lib/annotations.ts';
import { documentText, textDocument, type DocNode, type Review } from '../lib/model.ts';

function review(): Review {
  return { id:'r1',status:'reviewed',submittedAt:1,completedAt:2,snapshot:textDocument('A cat.'),snapshotText:'A cat.',snapshotHash:'fixture',sources:[],target:{start:2,end:5,quote:'cat'},corrections:[{id:'c1',start:2,end:5,quote:'cat',replacement:'dog',explanation:'Fixture correction.'},{id:'point',start:5,end:5,quote:'',replacement:'!',explanation:'Fixture insertion.'}] };
}
const anchor = (type='correctionAnchor',correctionId='c1') => ({type,attrs:{reviewId:'r1',...(type==='correctionAnchor'?{correctionId}:{})}});
function annotated(prefix='A '): DocNode {
  return {type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r1:marked','r1:reviewed']}},content:[{type:'paragraph',content:[{type:'text',text:prefix},{type:'text',text:'cat',marks:[anchor(),anchor('reviewAnchor')]},{type:'correctionPoint',attrs:{reviewId:'r1',correctionId:'point'}},{type:'text',text:'.'}]}]};
}

test('active references follow their persisted text marks through prefix edits and preserve point offsets',()=>{
  const doc=annotated('Earlier. A '),r=review();
  const bindings=activeCorrectionBindings(doc,[r]);
  assert.equal(documentText(doc),'Earlier. A cat.');
  assert.deepEqual(bindings.map(c=>({id:c.id,start:c.start,end:c.end,quote:c.quote})),[{id:'r1_c1',start:11,end:14,quote:'cat'},{id:'r1_point',start:14,end:14,quote:''}]);
  assert.equal(bindings[0].correctionId,'c1');
  assert.deepEqual(activeReviewBindings(doc,[r]),[{reviewId:'r1',start:11,end:14,quote:'cat'}]);
  assert.doesNotThrow(()=>validateAnnotationReferences(doc,[r]));
});

test('removed anchors remain absent after serialization and identical words are retyped; restoring marked doc restores annotations',()=>{
  const original=annotated(),r=review();
  const edited={...textDocument('A cat.'),attrs:structuredClone(original.attrs)};
  assert.deepEqual(annotationMetadata(edited)?.initializedReviewIds,['r1:marked','r1:reviewed']);
  assert.deepEqual(activeCorrections(JSON.parse(JSON.stringify(edited)),[r]),[]);
  assert.equal(activeCorrections(JSON.parse(JSON.stringify(original)),[r]).length,2);
  assert.doesNotThrow(()=>validateAnnotationReferences(edited,[r]));
});

test('formatting splits preserve contiguous anchors while unmarked text gaps are rejected',()=>{
  const doc=annotated(),r=review();
  doc.content![0].content![1]={type:'text',text:'c',marks:[anchor(),{type:'bold'}]};
  doc.content![0].content!.splice(2,0,{type:'text',text:'at',marks:[anchor(),{type:'textStyle',attrs:{fontSize:'24px'}}]});
  assert.equal(activeCorrections(doc,[r])[0].quote,'cat');
  assert.doesNotThrow(()=>validateAnnotationReferences(doc,[r]));
  doc.content![0].content![2].marks=[];
  assert.throws(()=>validateAnnotationReferences(doc,[r]),/quote/);
});

test('opaque references cannot impersonate another page or teacher correction',()=>{
  const doc=annotated();
  assert.throws(()=>validateAnnotationReferences(doc,[]),/Unknown review/);
  const forged=structuredClone(doc);
  forged.content![0].content![1].marks![0].attrs!.correctionId='not-a-teacher-result';
  assert.throws(()=>validateAnnotationReferences(forged,[review()]),/Unknown teacher/);
  const changed=structuredClone(doc);changed.content![0].content![1].text='cow';
  assert.throws(()=>validateAnnotationReferences(changed,[review()]),/quote/);
});

test('pending student review anchors can sync before queue jobs without asserting teacher outcomes',()=>{
  const doc:DocNode={type:'doc',attrs:{annotations:{version:1,initializedReviewIds:[annotationKey('pending','marked')]}},content:[{type:'paragraph',content:[{type:'text',text:'student writing',marks:[{type:'reviewAnchor',attrs:{reviewId:'pending'}}]}]}]};
  assert.doesNotThrow(()=>validateAnnotationReferences(doc,[],{allowPendingReviews:true}));
  assert.throws(()=>validateAnnotationReferences(doc,[]),/Unknown review/);
  assert.deepEqual(activeReviewBindings(doc,[]),[]);
  doc.attrs!.annotations={version:1,initializedReviewIds:['pending:reviewed']};
  assert.throws(()=>validateAnnotationReferences(doc,[],{allowPendingReviews:true}),/Unknown reviewed/);
});

test('conflict copies strip only internal bindings and retain learner text and formatting',()=>{
  const doc=annotated();doc.content![0].content![1].marks!.push({type:'bold'});
  const clean=stripAnnotationBindings(doc);
  assert.equal(documentText(clean),documentText(doc));
  assert.equal(annotationMetadata(clean),null);
  assert.deepEqual(clean.content![0].content![1].marks,[{type:'bold'}]);
  assert.equal(clean.content![0].content!.some(n=>n.type==='correctionPoint'),false);
  const plain=textDocument('Unchanged');assert.equal(stripAnnotationBindings(plain),plain);
});

test('cross-paragraph anchors include only structural paragraph separators',()=>{
  const r=review();r.snapshot=textDocument('cat\n\ndog');r.snapshotText='cat\n\ndog';r.target={start:0,end:8,quote:r.snapshotText};r.corrections=[{id:'c1',start:0,end:8,quote:r.snapshotText,replacement:'pet',explanation:'Fixture.'}];
  const doc:DocNode={type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r1:reviewed']}},content:[{type:'paragraph',content:[{type:'text',text:'cat',marks:[anchor()]}]},{type:'paragraph',content:[{type:'text',text:'dog',marks:[anchor()]}]}]};
  assert.equal(activeCorrections(doc,[r])[0].quote,'cat\n\ndog');
  assert.doesNotThrow(()=>validateAnnotationReferences(doc,[r]));
});
