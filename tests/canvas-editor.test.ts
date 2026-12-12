import assert from 'node:assert/strict';
import test from 'node:test';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Fragment, Slice } from '@tiptap/pm/model';
import { AllSelection, EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { closeHistory, history, undo, redo } from '@tiptap/pm/history';
import { CanvasDocument, CanvasRegion, NotebookDocument, NotebookFlow, canvasRegionIdentityPlugin } from '../components/canvas-region.ts';
import { ensureCanvasDocument, ensureNotebookDocument, flattenNotebookDocument, validateCanvasDocument } from '../lib/canvas.ts';
import { documentText, textDocument } from '../lib/model.ts';
import { AnnotationDocument, CorrectionAnchor, CorrectionPoint, ReviewAnchor, annotationEditPlugin, editorBindings } from '../lib/annotation-editor.ts';
import { handlePlainWritingEnter } from '../lib/plain-writing.ts';

const firstId='a0000000-0000-4000-8000-000000000001';
const schema=getSchema([StarterKit.configure({document:false,trailingNode:false}),CanvasDocument,CanvasRegion]);
const initial=()=>schema.nodeFromJSON(ensureCanvasDocument(textDocument('before'),{regionId:firstId}));
function session(doc=initial(),annotations=false) {
 let state=EditorState.create({schema:doc.type.schema,doc,plugins:[history(),canvasRegionIdentityPlugin(),...(annotations?[annotationEditPlugin()]:[])]});
 const dispatch=(tr:Transaction)=>{state=state.applyTransaction(tr).state;};
 return {get state(){return state;},dispatch,undo:()=>undo(state,dispatch),redo:()=>redo(state,dispatch)};
}
const paragraphs=(...values:string[])=>values.map(text=>schema.nodes.paragraph.create(null,schema.text(text)));

test('native select-all deletion remains saveable and undo/redo restores exact writing and IDs',()=>{
 const s=session(),original=s.state.doc;
 s.dispatch(s.state.tr.setSelection(new AllSelection(s.state.doc)).deleteSelection());
 const cleared=s.state.doc;
 assert.equal(documentText(cleared.toJSON()),'');
 assert.equal(cleared.childCount,1);
 assert.notEqual(cleared.firstChild!.attrs.id,firstId);
 assert.doesNotThrow(()=>validateCanvasDocument(cleared.toJSON()));
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
 assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(cleared));
 assert.doesNotThrow(()=>validateCanvasDocument(s.state.doc.toJSON()));
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
});

test('whole-document prose paste receives a stable region identity in the same history event',()=>{
 const s=session(),original=s.state.doc;
 const slice=new Slice(Fragment.fromArray(paragraphs('New writing','日本語')),1,1);
 s.dispatch(s.state.tr.setSelection(new AllSelection(s.state.doc)).replaceSelection(slice));
 const pasted=s.state.doc;
 assert.equal(documentText(pasted.toJSON()),'New writing\n\n日本語');
 assert.doesNotThrow(()=>validateCanvasDocument(pasted.toJSON()));
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
 assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(pasted));
});

test('multi-block paste inside existing writing retains its identity and geometry',()=>{
 const s=session(),original=s.state.doc;
 const slice=new Slice(Fragment.fromArray(paragraphs('one','two')),1,1);
 s.dispatch(s.state.tr.setSelection(TextSelection.create(s.state.doc,8)).replaceSelection(slice));
 assert.equal(documentText(s.state.doc.toJSON()),'beforeone\n\ntwo');
 assert.equal(s.state.doc.childCount,1);
 assert.deepEqual(s.state.doc.firstChild!.attrs,original.firstChild!.attrs);
 assert.doesNotThrow(()=>validateCanvasDocument(s.state.doc.toJSON()));
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
});

test('only invalid or duplicate top-level IDs change, preserving coordinates and rich content',()=>{
 const s=session(),original=s.state.doc;
 const text=schema.text('Bold', [schema.marks.bold.create()]);
 const rich=schema.nodes.paragraph.create(null,text);
 const attrs={id:firstId.toUpperCase(),x:100,row:5,width:350};
 const duplicate=schema.nodes.canvasRegion.create(attrs,rich);
 const invalid=schema.nodes.canvasRegion.create({...attrs,id:'invalid',x:500,width:200},rich);
 s.dispatch(s.state.tr.insert(s.state.doc.content.size,[duplicate,invalid]));
 assert.equal(s.state.doc.firstChild!.attrs.id,firstId);
 const ids=Array.from({length:s.state.doc.childCount},(_,index)=>s.state.doc.child(index).attrs.id);
 assert.equal(new Set(ids.map(id=>id.toLowerCase())).size,3);
 for(const [index,source] of [[1,duplicate],[2,invalid]] as const){
  const normalized=s.state.doc.child(index);
  assert.deepEqual({...normalized.attrs,id:source.attrs.id},{...source.attrs});
  assert.ok(normalized.content.eq(source.content));
  assert.deepEqual(normalized.marks,source.marks);
 }
 assert.doesNotThrow(()=>validateCanvasDocument(s.state.doc.toJSON()));
 const normalized=s.state.doc;
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
 assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(normalized));
});

test('identity normalization stays inactive in the ordinary notebook schema',()=>{
 const classic=getSchema([StarterKit,CanvasRegion]);
 let state=EditorState.create({schema:classic,doc:classic.nodeFromJSON(textDocument('ordinary')),plugins:[canvasRegionIdentityPlugin()]});
 const result=state.applyTransaction(state.tr.insertText('!',9));
 state=result.state;
 assert.equal(result.transactions.length,1);
 assert.equal(documentText(state.doc.toJSON()),'ordinary!');
 assert.equal(state.doc.firstChild!.type.name,'paragraph');
});

const notebookSchema=getSchema([
 StarterKit.configure({document:false,trailingNode:false}),NotebookDocument,NotebookFlow,CanvasRegion,
 AnnotationDocument,CorrectionAnchor,ReviewAnchor,CorrectionPoint,
]);
function notebookInitial(annotated=false){
 const marks=annotated?[{type:'reviewAnchor',attrs:{reviewId:'r'}},{type:'correctionAnchor',attrs:{reviewId:'r',correctionId:'c'}}]:undefined;
 return notebookSchema.nodeFromJSON({type:'doc',attrs:{canvas:{version:2,rectangles:[]},...(annotated?{annotations:{version:1,initializedReviewIds:['r:marked','r:reviewed']}}:{})},content:[
  {type:'notebookFlow',content:[{type:'paragraph',content:[{type:'text',text:'main',marks}]}]},
  {type:'canvasRegion',attrs:{id:firstId,x:250,row:4,width:500},content:[{type:'paragraph',content:[{type:'text',text:'floating',marks},...(annotated?[{type:'correctionPoint',attrs:{reviewId:'r',correctionId:'point'}}]:[])]}]},
 ]});
}
const assertNotebook=(doc:EditorState['doc'])=>{
 assert.doesNotThrow(()=>doc.check());
 assert.equal(doc.firstChild!.type.name,'notebookFlow');
 for(let index=1;index<doc.childCount;index++)assert.equal(doc.child(index).type.name,'canvasRegion');
};

test('notebook schema keeps primary writing first and prevents nested floating containers',()=>{
 const doc=notebookInitial(),flow=doc.firstChild!,floating=doc.child(1);
 assertNotebook(doc);
 assert.equal(notebookSchema.topNodeType.validContent(Fragment.fromArray([floating,flow])),false);
 assert.equal(notebookSchema.topNodeType.validContent(Fragment.from(flow.firstChild!)),false);
 assert.equal(flow.type.validContent(Fragment.from(floating)),false);
 assert.equal(floating.type.validContent(Fragment.from(floating)),false);
 assert.equal(floating.type.validContent(Fragment.from(flow)),false);
 assert.equal(flow.type.spec.selectable,false);
});

test('clearing primary and floating writing restores one empty primary flow with native undo/redo',()=>{
 const s=session(notebookInitial()),original=s.state.doc;
 s.dispatch(s.state.tr.setSelection(new AllSelection(s.state.doc)).deleteSelection());
 const cleared=s.state.doc;
 assertNotebook(cleared);
 assert.equal(cleared.childCount,1);
 assert.equal(documentText(cleared.toJSON()),'');
 assert.equal(cleared.firstChild!.attrs.id,undefined);
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
 assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(cleared));assertNotebook(s.state.doc);
});

test('whole-notebook prose paste fills the primary flow without creating floating containers',()=>{
 const s=session(notebookInitial()),original=s.state.doc;
 const blocks=['New main writing','日本語'].map(text=>notebookSchema.nodes.paragraph.create(null,notebookSchema.text(text)));
 s.dispatch(s.state.tr.setSelection(new AllSelection(s.state.doc)).replaceSelection(new Slice(Fragment.fromArray(blocks),1,1)));
 const pasted=s.state.doc;
 assertNotebook(pasted);
 assert.equal(pasted.childCount,1);
 assert.equal(documentText(pasted.toJSON()),'New main writing\n\n日本語');
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
 assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(pasted));
});

test('multi-block prose paste stays inside its primary or floating writing container',()=>{
 for(const index of [0,1]){
  const s=session(notebookInitial()),original=s.state.doc;
  const container=original.child(index),position=index?original.firstChild!.nodeSize:0;
  const at=position+2+container.firstChild!.content.size;
  const blocks=['one','two'].map(text=>notebookSchema.nodes.paragraph.create(null,notebookSchema.text(text)));
  s.dispatch(s.state.tr.setSelection(TextSelection.create(s.state.doc,at)).replaceSelection(new Slice(Fragment.fromArray(blocks),1,1)));
  assertNotebook(s.state.doc);
  assert.equal(s.state.doc.childCount,2);
  assert.equal(s.state.doc.child(index).childCount,2);
  assert.ok(s.state.doc.child(1-index).eq(original.child(1-index)));
  assert.deepEqual(s.state.doc.child(index).attrs,container.attrs);
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
 }
});

test('ordinary Enter in main and floating writing keeps the same origin and container',()=>{
 for(const index of [0,1]){
  const s=session(notebookInitial()),original=s.state.doc;
  const container=original.child(index),position=index?original.firstChild!.nodeSize:0;
  s.dispatch(s.state.tr.setSelection(TextSelection.create(s.state.doc,position+2+container.firstChild!.content.size)));
  assert.equal(handlePlainWritingEnter(s.state,{key:'Enter'},s.dispatch),true);
  assertNotebook(s.state.doc);
  assert.equal(s.state.doc.child(index).childCount,1);
  assert.equal(s.state.doc.child(index).firstChild!.lastChild!.type.name,'hardBreak');
  assert.deepEqual(s.state.doc.child(index).attrs,container.attrs);
  assert.ok(s.state.doc.child(1-index).eq(original.child(1-index)));
  const expected=index?'main\n\nfloating\n':'main\n\n\nfloating';
  assert.equal(documentText(s.state.doc.toJSON()),expected);
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
  assert.equal(s.redo(),true);assert.equal(s.state.doc.child(index).firstChild!.lastChild!.type.name,'hardBreak');
 }
});

test('main and floating Enter handlers leave IME composition untouched',()=>{
 for(const index of [0,1]){
  const s=session(notebookInitial()),original=s.state.doc;
  s.dispatch(s.state.tr.setSelection(TextSelection.create(s.state.doc,(index?original.firstChild!.nodeSize:0)+3)));
  assert.equal(handlePlainWritingEnter(s.state,{key:'Enter',isComposing:true},s.dispatch),false);
  assert.equal(handlePlainWritingEnter(s.state,{key:'Enter',keyCode:229},s.dispatch),false);
  assert.equal(handlePlainWritingEnter(s.state,{key:'Enter'},s.dispatch,true),false);
  assert.ok(s.state.doc.eq(original));
 }
});

test('new floating IDs normalize without changing primary writing and restore exactly on redo',()=>{
 const s=session(notebookInitial()),original=s.state.doc;
 const copy=original.child(1);
 s.dispatch(s.state.tr.insert(s.state.doc.content.size,copy));
 const inserted=s.state.doc;
 assertNotebook(inserted);
 assert.ok(inserted.firstChild!.eq(original.firstChild!));
 assert.notEqual(inserted.child(1).attrs.id.toLowerCase(),inserted.child(2).attrs.id.toLowerCase());
 assert.ok(inserted.child(2).content.eq(copy.content));
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
 assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(inserted));
});

test('main-to-floating review anchors survive geometry changes, while typing still removes touched anchors',()=>{
 const s=session(notebookInitial(true),true),original=s.state.doc,before=editorBindings(original);
 const floatingPosition=original.firstChild!.nodeSize;
 s.dispatch(closeHistory(s.state.tr).setNodeMarkup(floatingPosition,undefined,{...original.child(1).attrs,x:300,row:5,width:450}));
 const moved=s.state.doc;
 assertNotebook(moved);
 assert.deepEqual(editorBindings(moved),before);
 assert.equal(documentText(moved.toJSON()),'main\n\nfloating');
 s.dispatch(closeHistory(s.state.tr).insertText('Z',floatingPosition+3));
 assert.deepEqual(editorBindings(s.state.doc).map(binding=>binding.type),['correctionPoint']);
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(moved));
 assert.deepEqual(editorBindings(s.state.doc),before);
 assert.equal(s.redo(),true);assert.deepEqual(editorBindings(s.state.doc).map(binding=>binding.type),['correctionPoint']);
});

test('primary geometry moves and resizes retain bindings through native undo, redo and flat storage',()=>{
 const s=session(notebookInitial(true),true),original=s.state.doc,before=editorBindings(original);
 assert.deepEqual({...original.firstChild!.attrs},{x:0,row:0,width:940});
 s.dispatch(closeHistory(s.state.tr).setNodeMarkup(0,undefined,{x:100,row:6,width:700}));
 const moved=s.state.doc;
 assert.deepEqual(editorBindings(moved),before);
 assert.equal(documentText(moved.toJSON()),'main\n\nfloating');
 assert.doesNotThrow(()=>validateCanvasDocument(moved.toJSON()));
 assert.deepEqual(ensureNotebookDocument(flattenNotebookDocument(moved.toJSON())),JSON.parse(JSON.stringify(moved.toJSON())));
 const output=moved.firstChild!.type.spec.toDOM!(moved.firstChild!) as [string,Record<string,string>,number];
 assert.match(output[1].style,/position:relative;left:calc\(100 \* var\(--notebook-region-unit,1px\)\);top:180px;width:calc\(700/);
 assert.equal(output[1]['data-notebook-flow'],'true');
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
 assert.deepEqual(editorBindings(s.state.doc),before);
 assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(moved));
 assert.deepEqual(editorBindings(s.state.doc),before);
 s.dispatch(closeHistory(s.state.tr).setNodeMarkup(0,undefined,{...moved.firstChild!.attrs,width:500}));
 const resized=s.state.doc;
 assert.deepEqual(editorBindings(resized),before);
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(moved));
 assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(resized));
 s.dispatch(closeHistory(s.state.tr).setNodeMarkup(0,undefined,{...resized.firstChild!.attrs,row:8}).insertText('Z',3));
 assert.deepEqual(editorBindings(s.state.doc).map(binding=>binding.type),['correctionPoint']);
 assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(resized));
 assert.deepEqual(editorBindings(s.state.doc),before);
 assert.equal(s.redo(),true);assert.deepEqual(editorBindings(s.state.doc).map(binding=>binding.type),['correctionPoint']);
});
