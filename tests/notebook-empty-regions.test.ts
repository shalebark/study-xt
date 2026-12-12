import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { history, redo, undo, undoDepth } from '@tiptap/pm/history';
import { NotebookDocument, NotebookFlow, CanvasRegion, canvasRegionIdentityPlugin } from '../components/canvas-region.ts';
import { AnnotationDocument, CorrectionAnchor, CorrectionPoint, ReviewAnchor, annotationEditPlugin, editorBindings } from '../lib/annotation-editor.ts';
import { notebookEmptyRegionCleanupKey, pruneEmptyNotebookRegions } from '../lib/notebook-empty-regions.ts';
import { TextStyle } from '../lib/editor-formatting.ts';

const schema = getSchema([
  StarterKit.configure({document:false,trailingNode:false}),NotebookDocument,NotebookFlow,CanvasRegion,Image,
  AnnotationDocument,CorrectionAnchor,ReviewAnchor,CorrectionPoint,TextStyle,
]);
const id = (value:number) => `00000000-0000-4000-8000-${String(value).padStart(12,'0')}`;
const paragraph = (text='') => schema.nodes.paragraph.create(null,text ? schema.text(text) : undefined);
const flow = (...content:ReturnType<typeof paragraph>[]) => schema.nodes.notebookFlow.create({x:0,row:0,width:940},content.length ? content : [paragraph()]);
const region = (value:number,content=[paragraph()]) => schema.nodes.canvasRegion.create({id:id(value),x:value%300,row:value%100,width:400},content);
const document = (...content:ReturnType<typeof flow>[]) => schema.nodes.doc.create(null,content);
const regionIds = (state:EditorState) => {
  const ids:string[] = [];
  state.doc.forEach(node => {if (node.type.name === 'canvasRegion') ids.push(node.attrs.id);});
  return ids;
};
const stateFor = (doc:ReturnType<typeof document>) => EditorState.create({doc,plugins:[history(),annotationEditPlugin(),canvasRegionIdentityPlugin()]});

test('one cleanup removes68empty regions and preserves7written regions and the primary notebook flow', () => {
  const primary = flow(paragraph(),schema.nodes.paragraph.create(null,schema.nodes.hardBreak.create()));
  const content = [primary];
  for (let i=1;i<=75;i++) content.push(region(i,i%10===0 ? [paragraph(`writing ${i}`)] : undefined));
  const state = stateFor(document(...content));
  const transaction = pruneEmptyNotebookRegions(state);
  assert.ok(transaction);
  assert.equal(transaction.steps.length,68);
  assert.equal(transaction.getMeta(notebookEmptyRegionCleanupKey).regionIds.length,68);
  assert.notEqual(transaction.getMeta('addToHistory'),false);
  const cleaned = state.applyTransaction(transaction).state;
  assert.deepEqual(regionIds(cleaned),[10,20,30,40,50,60,70].map(id));
  assert.ok(cleaned.doc.firstChild!.eq(primary));
  assert.equal(cleaned.doc.firstChild!.childCount,2);
  assert.equal(pruneEmptyNotebookRegions(cleaned),null);
});

test('mixed Unicode whitespace and blank floating line breaks are empty; actual characters are kept', () => {
  const blankBreaks = schema.nodes.paragraph.create(null,[schema.text(' \t\u3000\u00a0'),schema.nodes.hardBreak.create()]);
  const state = stateFor(document(flow(),region(1,[paragraph(' \t\u3000\u00a0\n')]),region(2,[blankBreaks]),region(3,[paragraph(' 字 ')]),region(4,[paragraph('\u200b')])));
  const transaction = pruneEmptyNotebookRegions(state);
  assert.ok(transaction);
  const cleaned = state.applyTransaction(transaction).state;
  assert.deepEqual(regionIds(cleaned),[id(3),id(4)]);
  assert.equal(cleaned.doc.child(1).textContent,' 字 ');
  assert.equal(cleaned.doc.child(2).textContent,'\u200b');
});

test('image, horizontal rule and teacher insertion point protect otherwise empty regions', () => {
  const image = schema.nodes.image.create({src:'data:image/png;base64,AA==',alt:'ink'});
  const horizontalRule = schema.nodes.horizontalRule.create();
  const teacherPoint = schema.nodes.paragraph.create(null,schema.nodes.correctionPoint.create({reviewId:'review',correctionId:'point'}));
  const state = stateFor(document(flow(),region(1),region(2,[image]),region(3,[horizontalRule]),region(4,[teacherPoint])));
  const transaction = pruneEmptyNotebookRegions(state);
  assert.ok(transaction);
  const cleaned = state.applyTransaction(transaction).state;
  assert.deepEqual(regionIds(cleaned),[id(2),id(3),id(4)]);
  assert.equal(editorBindings(cleaned.doc)[0].type,'correctionPoint');
  assert.equal(pruneEmptyNotebookRegions(cleaned),null);
});

test('the active empty region is retained while other empties are removed', () => {
  const state = stateFor(document(flow(paragraph('primary')),region(1),region(2,[paragraph(' ')]),region(3,[paragraph('ink')])));
  const transaction = pruneEmptyNotebookRegions(state,{keepRegionId:id(2)});
  assert.ok(transaction);
  const cleaned = state.applyTransaction(transaction).state;
  assert.deepEqual(regionIds(cleaned),[id(2),id(3)]);
  assert.equal(pruneEmptyNotebookRegions(cleaned,{keepRegionId:id(2)}),null);
  assert.ok(pruneEmptyNotebookRegions(cleaned));
});

test('pruning emptyA preserves active emptyB caret and12px pending formatting for the next typed text', () => {
  let state = stateFor(document(flow(paragraph('primary')),region(1),region(2)));
  let activePosition = 0;
  state.doc.forEach((node,position) => {if (node.attrs.id === id(2)) activePosition=position+2;});
  const marks = [schema.marks.textStyle.create({fontSize:'12px'}),schema.marks.bold.create()];
  state = state.applyTransaction(state.tr.setSelection(TextSelection.create(state.doc,activePosition)).setStoredMarks(marks)).state;
  const transaction = pruneEmptyNotebookRegions(state,{keepRegionId:id(2)});
  assert.ok(transaction);
  state = state.applyTransaction(transaction).state;
  assert.deepEqual(regionIds(state),[id(2)]);
  assert.equal(state.selection.$from.node(1).attrs.id,id(2));
  assert.deepEqual(state.storedMarks?.map(mark => mark.toJSON()),marks.map(mark => mark.toJSON()));
  state = state.applyTransaction(state.tr.insertText('typed')).state;
  const text = state.doc.child(1).firstChild!.firstChild!;
  assert.equal(text.text,'typed');
  assert.equal(text.marks.find(mark => mark.type.name === 'textStyle')?.attrs.fontSize,'12px');
  assert.ok(text.marks.some(mark => mark.type.name === 'bold'));
  assert.equal(state.doc.firstChild!.textContent,'primary');
});

test('cleanup is one separate history event and Undo/Redo restore exact IDs, geometry and annotations', () => {
  const marks = [schema.marks.correctionAnchor.create({reviewId:'review',correctionId:'correction'}),schema.marks.reviewAnchor.create({reviewId:'review'})];
  const marked = schema.nodes.paragraph.create(null,[schema.text('teacher',marks),schema.nodes.correctionPoint.create({reviewId:'review',correctionId:'point'})]);
  const doc = schema.nodes.doc.create({annotations:{version:1,initializedReviewIds:['review:marked','review:reviewed']},canvas:{version:1,rectangles:[]}},[
    flow(paragraph('primary')),region(1,[paragraph(' ')]),region(2,[marked]),region(3),
  ]);
  let state = stateFor(doc);
  const dispatch = (transaction:Transaction) => {state=state.applyTransaction(transaction).state;};
  dispatch(state.tr.insertText('X',2));
  const beforeCleanup = state.doc;
  const cleanup = pruneEmptyNotebookRegions(state);
  assert.ok(cleanup);
  dispatch(cleanup);
  const afterCleanup = state.doc;
  assert.deepEqual(regionIds(state),[id(2)]);
  assert.deepEqual(afterCleanup.attrs.annotations,beforeCleanup.attrs.annotations);
  assert.deepEqual(editorBindings(afterCleanup).map(({type,reviewId,correctionId}) => ({type,reviewId,correctionId})),editorBindings(beforeCleanup).map(({type,reviewId,correctionId}) => ({type,reviewId,correctionId})));
  assert.equal(undoDepth(state),2);
  assert.equal(undo(state,dispatch),true);
  assert.ok(state.doc.eq(beforeCleanup));
  assert.deepEqual(regionIds(state),[id(1),id(2),id(3)]);
  assert.equal(undo(state,dispatch),true);
  assert.ok(state.doc.eq(doc));
  assert.equal(redo(state,dispatch),true);
  assert.ok(state.doc.eq(beforeCleanup));
  assert.equal(redo(state,dispatch),true);
  assert.ok(state.doc.eq(afterCleanup));
});

test('cleanup never trims primary empty paragraphs or hard breaks when no floating region qualifies', () => {
  const primary = flow(paragraph('  '),schema.nodes.paragraph.create(null,[schema.nodes.hardBreak.create(),schema.nodes.hardBreak.create()]),paragraph());
  const state = stateFor(document(primary));
  assert.equal(pruneEmptyNotebookRegions(state),null);
  assert.ok(state.doc.firstChild!.eq(primary));
});
