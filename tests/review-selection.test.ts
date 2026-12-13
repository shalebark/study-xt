import assert from 'node:assert/strict';
import test from 'node:test';
import { getSchema, type Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { history, undo, redo } from '@tiptap/pm/history';
import { AnnotationDocument, CorrectionAnchor, CorrectionPoint, ReviewAnchor, editorBindings, annotationEditPlugin, seedAnnotationTransaction } from '../lib/annotation-editor.ts';
import { validateAnnotationReferences } from '../lib/annotations.ts';
import type { Review } from '../lib/model.ts';
import { NotebookDocument, NotebookFlow, CanvasRegion } from '../components/canvas-region.ts';
import { positionAtDocumentOffset } from '../lib/editor-formatting.ts';
import { reviewTargetForSelection } from '../lib/review-selection.ts';

const schema = getSchema([StarterKit.configure({ document: false }), NotebookDocument, NotebookFlow, CanvasRegion,
  AnnotationDocument, CorrectionAnchor, CorrectionPoint, ReviewAnchor]);
const text = (text: string) => ({type:'text', text});
const doc = schema.nodeFromJSON({ type:'doc', content:[{ type:'notebookFlow', content:[
  { type:'paragraph', content:[text('海')] },
  { type:'paragraph', content:[text('波'), {type:'hardBreak'}, text('🌊')] },
  { type:'paragraph', content:[text('山')] },
] }] });

function rehearse(start: number, end: number) {
  const selection = TextSelection.create(doc, positionAtDocumentOffset(doc,start), positionAtDocumentOffset(doc,end,true));
  const state = EditorState.create({doc, selection});
  return reviewTargetForSelection({state} as Editor);
}

test('do not trim or submit a passage that starts or ends with a paragraph separator', () => {
  assert.equal(rehearse(1,4), null);
  assert.equal(rehearse(0,3), null);
  assert.equal(rehearse(3,9), null);
  assert.equal(rehearse(1,3), null);
  assert.equal(rehearse(0,0), null);
});

test('an internal paragraph separator and markable boundary line breaks retain exact UTF-16 offsets', () => {
  const before = doc.toJSON();
  assert.deepEqual(rehearse(0,7), {start:0,end:7,quote:'海\n\n波\n🌊'});
  assert.deepEqual(rehearse(4,7), {start:4,end:7,quote:'\n🌊'});
  assert.deepEqual(rehearse(3,5), {start:3,end:5,quote:'波\n'});
  assert.deepEqual(doc.toJSON(), before);
});

test('typing at a correction point resolves only that point and native history restores it', () => {
  const point = (correctionId:string) => ({type:'correctionPoint',attrs:{reviewId:'r',correctionId}});
  const original = schema.nodeFromJSON({ type:'doc', content:[{ type:'notebookFlow', content:[
    { type:'paragraph', content:[text('電車'), point('first'), text('乗る'), point('second')] },
  ] }] });
  let state = EditorState.create({doc:original,plugins:[history(),annotationEditPlugin()]});
  const dispatch = (tr:Transaction) => { state = state.applyTransaction(tr).state; };
  const {from} = editorBindings(state.doc)[0];
  dispatch(state.tr.insertText('に',from));
  assert.equal(state.doc.textContent, '電車に乗る');
  assert.deepEqual(editorBindings(state.doc).map(b => b.correctionId), ['second']);
  assert.equal(undo(state,dispatch), true);
  assert.ok(state.doc.eq(original));
  assert.equal(redo(state,dispatch), true);
  assert.deepEqual(editorBindings(state.doc).map(b => b.correctionId), ['second']);
});

function pendingExample() {
  const original = schema.nodeFromJSON({ type:'doc', content:[{ type:'notebookFlow', content:[
    { type:'paragraph', content:[text('山山')] },
  ] }] });
  let state = EditorState.create({doc:original,plugins:[history(),annotationEditPlugin()]});
  const editor = { get state() { return state; } } as Editor;
  const dispatch = (tr:Transaction) => { state=state.applyTransaction(tr).state; };
  const review:Review = {
    id:'r', status:'reviewed', snapshotHash:'fixture', submittedAt:1, snapshot:original.toJSON(),
    snapshotText:'山山', sources:[], target:{start:1,end:2,quote:'山'},
    corrections:[{id:'c',start:1,end:2,quote:'山',replacement:'やま',explanation:'Fixture'}],
  };
  dispatch(seedAnnotationTransaction(editor,[{...review,status:'marked',corrections:[]}])!);
  return {editor,dispatch,review};
}
test('late feedback remains detached after identical retyping of a pending passage', () => {
  const {editor,dispatch,review}=pendingExample();
  const {from,to}=editorBindings(editor.state.doc)[0];
  dispatch(editor.state.tr.insertText('山',from,to));
  assert.deepEqual(editorBindings(editor.state.doc),[]);
  dispatch(seedAnnotationTransaction(editor,[review])!);
  assert.deepEqual(editorBindings(editor.state.doc),[]);
  assert.equal(editor.state.doc.textContent,'山山');
  assert.doesNotThrow(()=>validateAnnotationReferences(editor.state.doc.toJSON(),[review]));
});
test('late feedback follows the live pending words through an identical prefix insertion', () => {
  const {editor,dispatch,review}=pendingExample();
  dispatch(editor.state.tr.insertText('山',2));
  dispatch(seedAnnotationTransaction(editor,[review])!);
  assert.deepEqual(editorBindings(editor.state.doc).map(({from,to})=>[from,to]),[[4,5],[4,5]]);
  assert.doesNotThrow(()=>validateAnnotationReferences(editor.state.doc.toJSON(),[review]));
});
test('opening a legacy submission with a separator edge never writes a partial binding', () => {
  const state = EditorState.create({doc});
  const review:Review = {
    id:'r',status:'marked',snapshotHash:'fixture',submittedAt:1,snapshot:doc.toJSON(),
    snapshotText:'海\n\n波\n🌊\n\n山',sources:[],target:{start:1,end:4,quote:'\n\n波'},corrections:[],
  };
  const seeded=seedAnnotationTransaction({state} as Editor,[review])!;
  assert.deepEqual(editorBindings(seeded.doc),[]);
  assert.doesNotThrow(()=>validateAnnotationReferences(seeded.doc.toJSON(),[review]));
});
