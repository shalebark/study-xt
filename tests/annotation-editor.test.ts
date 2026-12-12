import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchema, type Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import { closeHistory, history, redo, undo } from '@tiptap/pm/history';
import { AnnotationDocument, CorrectionAnchor, CorrectionPoint, ReviewAnchor, annotationEditPlugin, editorBindings, seedAnnotationTransaction } from '../lib/annotation-editor.ts';
import { documentText, textDocument, type Review } from '../lib/model.ts';
import { validateDocument } from '../lib/server.ts';
import { validateAnnotationReferences } from '../lib/annotations.ts';
import { CanvasDocument, CanvasRegion } from '../components/canvas-region.ts';

const schema=getSchema([StarterKit,AnnotationDocument,CorrectionAnchor,ReviewAnchor,CorrectionPoint]);
const marks=[{type:'correctionAnchor',attrs:{reviewId:'r',correctionId:'c'}},{type:'reviewAnchor',attrs:{reviewId:'r'}}];
const annotatedDoc=()=>schema.nodeFromJSON({type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r:marked','r:reviewed']}},content:[{type:'paragraph',content:[{type:'text',text:'X'},{type:'text',text:'abcd',marks},{type:'text',text:'Y'}]}]});
function session(doc=annotatedDoc()){
  let state=EditorState.create({schema:doc.type.schema,doc,plugins:[history(),annotationEditPlugin()]});
  const dispatch=(tr:Transaction)=>{state=state.applyTransaction(tr).state;};
  return {get state(){return state;},dispatch,undo:()=>undo(state,dispatch),redo:()=>redo(state,dispatch)};
}
function semanticText(doc:EditorState['doc']){
  const result:unknown[]=[];
  doc.descendants(node=>{if(node.isText)for(const character of node.text??'')result.push([character,node.marks.map(mark=>JSON.stringify(mark.toJSON())).sort()]);});
  return result;
}

test('deleting a corrected character removes the entire annotation in one undo/redo event',()=>{
  const s=session(),original=s.state.doc;
  s.dispatch(s.state.tr.delete(4,5));
  assert.equal(documentText(s.state.doc.toJSON()),'XabdY');
  assert.deepEqual(editorBindings(s.state.doc),[]);
  assert.equal(s.undo(),true);
  assert.ok(s.state.doc.eq(original));
  assert.equal(editorBindings(s.state.doc).length,2);
  assert.equal(s.redo(),true);
  assert.equal(documentText(s.state.doc.toJSON()),'XabdY');
  assert.deepEqual(editorBindings(s.state.doc),[]);
});

test('inserting before a correction shifts its anchored range without extending it',()=>{
  const s=session();
  s.dispatch(s.state.tr.insertText('new ',2));
  assert.equal(documentText(s.state.doc.toJSON()),'Xnew abcdY');
  for(const binding of editorBindings(s.state.doc))assert.deepEqual([binding.from,binding.to],[6,10]);
  assert.equal(s.undo(),true);
  for(const binding of editorBindings(s.state.doc))assert.deepEqual([binding.from,binding.to],[2,6]);
});

test('typing inside corrected text drops the entire anchor and undo restores the original binding',()=>{
  const s=session(),original=s.state.doc;
  s.dispatch(s.state.tr.insertText('z',4));
  assert.equal(documentText(s.state.doc.toJSON()),'XabzcdY');
  assert.deepEqual(editorBindings(s.state.doc),[]);
  assert.equal(s.undo(),true);assert.deepEqual(s.state.doc.toJSON(),original.toJSON());
});

test('unrelated formatting preserves annotation identity and native formatting undo',()=>{
  const s=session();
  const before=editorBindings(s.state.doc);
  s.dispatch(s.state.tr.addMark(3,5,schema.marks.bold.create()));
  assert.deepEqual(editorBindings(s.state.doc),before);
  assert.ok(s.state.doc.rangeHasMark(3,5,schema.marks.bold));
  assert.equal(s.undo(),true);
  assert.deepEqual(editorBindings(s.state.doc),before);
  assert.equal(s.state.doc.rangeHasMark(3,5,schema.marks.bold),false);
});

test('a point annotation contributes no learner text and its deletion is undoable',()=>{
  const doc=schema.nodeFromJSON({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'A'},{type:'correctionPoint',attrs:{reviewId:'r',correctionId:'point'}},{type:'text',text:'B'}]}]});
  const s=session(doc),original=s.state.doc;
  assert.equal(documentText(doc.toJSON()),'AB');
  const point=editorBindings(doc).find(b=>b.type==='correctionPoint')!;
  assert.deepEqual([point.from,point.to],[2,3]);
  s.dispatch(s.state.tr.delete(point.from,point.to));
  assert.equal(documentText(s.state.doc.toJSON()),'AB');assert.deepEqual(editorBindings(s.state.doc),[]);
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
  assert.equal(s.redo(),true);assert.deepEqual(editorBindings(s.state.doc),[]);
});

test('deleting text shared by two corrections removes both touched anchors, not an unrelated one',()=>{
  const doc=schema.nodeFromJSON({type:'doc',content:[{type:'paragraph',content:[
    {type:'text',text:'ab',marks:[{type:'correctionAnchor',attrs:{reviewId:'r1',correctionId:'c1'}}]},
    {type:'text',text:'cd',marks:[{type:'correctionAnchor',attrs:{reviewId:'r1',correctionId:'c1'}},{type:'correctionAnchor',attrs:{reviewId:'r2',correctionId:'c2'}}]},
    {type:'text',text:'ef',marks:[{type:'correctionAnchor',attrs:{reviewId:'r3',correctionId:'c3'}}]},
  ]}]});
  const s=session(doc),original=s.state.doc;
  s.dispatch(s.state.tr.delete(3,4));
  assert.deepEqual(editorBindings(s.state.doc).map(b=>b.reviewId),['r3']);
  assert.equal(s.undo(),true);assert.deepEqual(semanticText(s.state.doc),semanticText(original));
  assert.deepEqual(editorBindings(s.state.doc).sort((a,b)=>a.key.localeCompare(b.key)),editorBindings(original).sort((a,b)=>a.key.localeCompare(b.key)));
});

function seedableSession(){
  const s=session(schema.nodeFromJSON(textDocument('猫が好き')));
  const editor={get state(){return s.state;}} as unknown as Editor;
  const review:Review={id:'review',status:'reviewed',submittedAt:1,snapshot:textDocument('猫が好き'),snapshotText:'猫が好き',snapshotHash:'fixture',sources:[],target:{start:0,end:4,quote:'猫が好き'},corrections:[{id:'cat',start:0,end:1,quote:'猫',replacement:'ねこ',explanation:'Fixture.'},{id:'period',start:4,end:4,quote:'',replacement:'。',explanation:'Fixture.'}]};
  return {s,editor,review};
}

test('review seeding is once-only, outside history, and a later poll never restores a deleted correction',()=>{
  const {s,editor,review}=seedableSession();
  const initial=seedAnnotationTransaction(editor,[review]);assert.ok(initial);s.dispatch(initial);
  assert.equal(editorBindings(s.state.doc).filter(b=>b.type!=='reviewAnchor').length,2);
  assert.equal(documentText(s.state.doc.toJSON()),'猫が好き');
  assert.equal(s.undo(),false);
  assert.equal(seedAnnotationTransaction(editor,[review]),null);
  s.dispatch(closeHistory(s.state.tr).delete(1,2));
  assert.equal(editorBindings(s.state.doc).some(b=>b.correctionId==='cat'),false);
  assert.equal(seedAnnotationTransaction(editor,[review]),null);
  assert.equal(s.undo(),true);
  assert.equal(editorBindings(s.state.doc).some(b=>b.correctionId==='cat'),true);
  assert.equal(s.redo(),true);
  assert.equal(seedAnnotationTransaction(editor,[review]),null);
});

test('seeding multiple point annotations uses original positions without shifting the writing',()=>{
  const {s,editor,review}=seedableSession();
  review.corrections=[{id:'start',start:0,end:0,quote:'',replacement:'私は',explanation:'Fixture.'},{id:'end',start:4,end:4,quote:'',replacement:'。',explanation:'Fixture.'}];
  const seeded=seedAnnotationTransaction(editor,[review]);assert.ok(seeded);s.dispatch(seeded);
  assert.equal(documentText(s.state.doc.toJSON()),'猫が好き');
  const points=editorBindings(s.state.doc).filter(b=>b.type==='correctionPoint');
  assert.equal(points.length,2);
  assert.deepEqual(points.map(p=>[p.correctionId,p.from]),[['start',1],['end',6]]);
});

test('an insertion at offset zero never seeds into an unrelated rewritten draft',()=>{
  const {review}=seedableSession();
  review.corrections=[{id:'start',start:0,end:0,quote:'',replacement:'私は',explanation:'Fixture.'}];
  for(const targeted of [true,false]){
    const candidate={...review,...(!targeted?{target:undefined}:{})};
    const s=session(schema.nodeFromJSON(textDocument('全く別の文。')));
    const editor={get state(){return s.state;}} as unknown as Editor;
    const seeded=seedAnnotationTransaction(editor,[candidate]);assert.ok(seeded);s.dispatch(seeded);
    assert.equal(editorBindings(s.state.doc).filter(binding=>binding.type==='correctionPoint').length,0);
    assert.equal(documentText(s.state.doc.toJSON()),'全く別の文。');
  }
});

test('point seeding can follow a provably unchanged passage shifted by a prefix',()=>{
  const {review}=seedableSession();review.corrections=[{id:'start',start:0,end:0,quote:'',replacement:'私は',explanation:'Fixture.'}];
  const prefix='前置き。',text=prefix+review.snapshotText;
  const s=session(schema.nodeFromJSON(textDocument(text)));
  const editor={get state(){return s.state;}} as unknown as Editor;
  const seeded=seedAnnotationTransaction(editor,[review]);assert.ok(seeded);s.dispatch(seeded);
  const point=editorBindings(s.state.doc).find(binding=>binding.type==='correctionPoint')!;
  assert.equal(point.from,prefix.length+1);
  assert.equal(documentText(s.state.doc.toJSON()),text);
});

test('a newer clean review removes existing correction marks and points in the same passage',()=>{
  const {s,editor,review}=seedableSession();
  const original=seedAnnotationTransaction(editor,[review]);assert.ok(original);s.dispatch(original);
  assert.equal(editorBindings(s.state.doc).filter(binding=>binding.type!=='reviewAnchor').length,2);
  const clean={...review,id:'clean',submittedAt:2,completedAt:3,corrections:[]};
  const update=seedAnnotationTransaction(editor,[review,clean]);assert.ok(update);s.dispatch(update);
  assert.equal(documentText(s.state.doc.toJSON()),'猫が好き');
  assert.deepEqual(editorBindings(s.state.doc).filter(binding=>binding.type!=='reviewAnchor'),[]);
  assert.equal(seedAnnotationTransaction(editor,[review,clean]),null);
});

test('a clean adjacent target preserves an older point at their shared endpoint',()=>{
  const text='猫が好き犬も好き';
  const s=session(schema.nodeFromJSON(textDocument(text))),editor={get state(){return s.state;}} as unknown as Editor;
  const old:Review={id:'old',status:'reviewed',submittedAt:1,snapshot:textDocument(text),snapshotText:text,snapshotHash:'fixture',sources:[],target:{start:0,end:4,quote:'猫が好き'},corrections:[{id:'period',start:4,end:4,quote:'',replacement:'。',explanation:'Fixture.'}]};
  const initial=seedAnnotationTransaction(editor,[old]);assert.ok(initial);s.dispatch(initial);
  const newer={...old,id:'newer',submittedAt:2,target:{start:4,end:8,quote:'犬も好き'},corrections:[]};
  const update=seedAnnotationTransaction(editor,[old,newer]);assert.ok(update);s.dispatch(update);
  assert.equal(editorBindings(s.state.doc).filter(binding=>binding.type==='correctionPoint').length,1);
  assert.equal(editorBindings(s.state.doc).find(binding=>binding.type==='correctionPoint')!.reviewId,'old');
  assert.equal(documentText(s.state.doc.toJSON()),text);
  assert.doesNotThrow(()=>validateDocument(s.state.doc.toJSON()));
});

test('initial seeding suppresses older feedback and point replacement keeps all learner text intact',()=>{
  const {s,editor,review}=seedableSession();
  const newer={...review,id:'newer',submittedAt:2,corrections:[{id:'new-period',start:4,end:4,quote:'',replacement:'！',explanation:'Fixture.'}]};
  const initial=seedAnnotationTransaction(editor,[review,newer]);assert.ok(initial);s.dispatch(initial);
  let corrections=editorBindings(s.state.doc).filter(binding=>binding.type!=='reviewAnchor');
  assert.equal(corrections.length,1);assert.equal(corrections[0].correctionId,'new-period');
  const latest={...newer,id:'latest',submittedAt:3,corrections:[{id:'latest-period',start:4,end:4,quote:'',replacement:'。',explanation:'Fixture.'}]};
  const update=seedAnnotationTransaction(editor,[review,newer,latest]);assert.ok(update);s.dispatch(update);
  corrections=editorBindings(s.state.doc).filter(binding=>binding.type!=='reviewAnchor');
  assert.equal(corrections.length,1);assert.equal(corrections[0].correctionId,'latest-period');
  assert.equal(documentText(s.state.doc.toJSON()),'猫が好き');
});

test('undoing typing from before teacher feedback prunes partial anchors and redo restores valid anchors',()=>{
  const s=session(schema.nodeFromJSON(textDocument('ca'))),editor={get state(){return s.state;}} as unknown as Editor;
  s.dispatch(s.state.tr.insertText('t',3));
  const review:Review={id:'cat-review',status:'reviewed',submittedAt:1,snapshot:textDocument('cat'),snapshotText:'cat',snapshotHash:'fixture',sources:[],target:{start:0,end:3,quote:'cat'},corrections:[{id:'cat',start:0,end:3,quote:'cat',replacement:'猫',explanation:'Fixture.'}]};
  const seeded=seedAnnotationTransaction(editor,[review]);assert.ok(seeded);s.dispatch(seeded);
  assert.equal(editorBindings(s.state.doc).length,2);
  assert.equal(s.undo(),true);assert.equal(documentText(s.state.doc.toJSON()),'ca');
  assert.deepEqual(editorBindings(s.state.doc),[]);
  assert.doesNotThrow(()=>validateAnnotationReferences(s.state.doc.toJSON(),[review]));
  assert.equal(s.redo(),true);assert.equal(documentText(s.state.doc.toJSON()),'cat');
  const bindings=editorBindings(s.state.doc);
  assert.equal(bindings.length,2);
  assert.ok(bindings.every(binding=>binding.from===1&&binding.to===4));
  assert.doesNotThrow(()=>validateAnnotationReferences(s.state.doc.toJSON(),[review]));
});

test('rendered correction anchors expose the same opaque identity as the annotation overlay',()=>{
  const mark=schema.marks.correctionAnchor.create({reviewId:'r',correctionId:'c'});
  const output=schema.marks.correctionAnchor.spec.toDOM!(mark,true) as [string,Record<string,string>,number];
  assert.equal(output[1]['data-correction-id'],'r_c');
});

const canvasSchema=getSchema([StarterKit.configure({document:false,trailingNode:false}),CanvasDocument,AnnotationDocument,CanvasRegion,CorrectionAnchor,ReviewAnchor,CorrectionPoint]);
function crossRegionSession(){
  const textMarks=[{type:'correctionAnchor',attrs:{reviewId:'r',correctionId:'c'}},{type:'reviewAnchor',attrs:{reviewId:'r'}}];
  return session(canvasSchema.nodeFromJSON({type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r:marked','r:reviewed']},canvas:{version:1,rectangles:[]}},content:[
    {type:'canvasRegion',attrs:{id:'00000000-0000-4000-8000-000000000001',x:0,row:0,width:400},content:[{type:'paragraph',content:[{type:'text',text:'one',marks:textMarks}]}]},
    {type:'canvasRegion',attrs:{id:'00000000-0000-4000-8000-000000000002',x:450,row:2,width:400},content:[{type:'paragraph',content:[{type:'text',text:'two',marks:textMarks},{type:'correctionPoint',attrs:{reviewId:'r',correctionId:'point'}}]}]},
  ]}));
}

test('moving and resizing regions preserve crossing review/correction marks and points through undo/redo',()=>{
  const s=crossRegionSession(),original=s.state.doc,bindings=editorBindings(original);
  assert.equal(bindings.length,3);assert.equal(documentText(original.toJSON()),'one\n\ntwo');
  s.dispatch(closeHistory(s.state.tr).setNodeMarkup(0,undefined,{...s.state.doc.firstChild!.attrs,x:100,row:3}));
  const moved=s.state.doc;
  assert.deepEqual(editorBindings(moved),bindings);
  assert.deepEqual(semanticText(moved),semanticText(original));
  const second=s.state.doc.firstChild!.nodeSize;
  s.dispatch(closeHistory(s.state.tr).setNodeMarkup(second,undefined,{...s.state.doc.child(1).attrs,width:300}));
  const resized=s.state.doc;
  assert.deepEqual(editorBindings(resized),bindings);
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(moved));
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
  assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(moved));
  assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(resized));
  assert.deepEqual(editorBindings(s.state.doc),bindings);
  assert.equal(documentText(s.state.doc.toJSON()),'one\n\ntwo');
  assert.doesNotThrow(()=>validateDocument(s.state.doc.toJSON()));
});

test('a geometry step never shelters a real text edit in the same transaction',()=>{
  const s=crossRegionSession(),original=s.state.doc;
  const tr=s.state.tr.setNodeMarkup(0,undefined,{...s.state.doc.firstChild!.attrs,row:3});
  tr.insertText('Z',3).setMeta('canvas:geometry',true);s.dispatch(tr);
  assert.equal(documentText(s.state.doc.toJSON()),'oZne\n\ntwo');
  assert.deepEqual(editorBindings(s.state.doc).map(binding=>binding.type),['correctionPoint']);
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
  assert.equal(s.redo(),true);assert.deepEqual(editorBindings(s.state.doc).map(binding=>binding.type),['correctionPoint']);
});

test('same-text replacement is still an edit even with a forged geometry hint',()=>{
  const s=crossRegionSession();
  const originalMarks=s.state.doc.resolve(3).marks();
  s.dispatch(s.state.tr.replaceWith(3,4,canvasSchema.text('n',originalMarks)).setMeta('canvas:geometry',true));
  assert.equal(documentText(s.state.doc.toJSON()),'one\n\ntwo');
  assert.deepEqual(editorBindings(s.state.doc).map(binding=>binding.type),['correctionPoint']);
});
