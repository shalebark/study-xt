import test from 'node:test';
import assert from 'node:assert/strict';
import { Schema, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import { closeHistory, history, redo, undo, undoDepth } from '@tiptap/pm/history';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { CanvasRegion, NotebookDocument, NotebookFlow } from '../components/canvas-region.ts';
import { Highlight, PencilColors, TextStyle } from '../lib/editor-formatting.ts';
import { AnnotationDocument, CorrectionAnchor, CorrectionPoint, ReviewAnchor, annotationEditPlugin, editorBindings } from '../lib/annotation-editor.ts';
import { formatNotebookObjectSelection, getNotebookObjectSelection, mapNotebookObjectSelection, notebookFormattingRanges, notebookObjectSelectionKey, notebookObjectSelectionPlugin, setNotebookObjectSelection } from '../lib/notebook-object-selection.ts';
import { pruneEmptyNotebookRegions } from '../lib/notebook-empty-regions.ts';

const schema = new Schema({
  nodes:{
    doc:{ content:'block+' },
    paragraph:{ group:'block',content:'text*',toDOM:() => ['p',0] },
    canvasRegion:{ group:'block',content:'paragraph+',attrs:{ id:{ default:null } },toDOM:() => ['div',0] },
    notebookFlow:{ group:'block',content:'paragraph+',toDOM:() => ['div',0] },
    text:{},
  },
});
const paragraph = (text:string) => schema.nodes.paragraph.create(null,schema.text(text));
function makeState(doc:ProseMirrorNode) {
  const plugin = notebookObjectSelectionPlugin();
  const state = EditorState.create({ doc,plugins:[history(),plugin] });
  return { state,plugin };
}
function paintedRanges(state:EditorState, plugin:ReturnType<typeof notebookObjectSelectionPlugin>) {
  const decorations = plugin.props.decorations?.call(plugin,state);
  assert.ok(decorations instanceof DecorationSet);
  return decorations.find().map(({from,to}) => ({from,to}));
}

test('disjoint marquee ranges paint only selected text and leave the intervening text untouched', () => {
  const {state:initial,plugin} = makeState(schema.nodes.doc.create(null,paragraph('alpha beta gamma')));
  const original = initial.doc.toJSON();
  const state = initial.apply(setNotebookObjectSelection(initial.tr,{ ranges:[{from:1,to:6},{from:12,to:17}],regionIds:[] }));
  const ranges = paintedRanges(state,plugin);
  assert.deepEqual(ranges,[{from:1,to:6},{from:12,to:17}]);
  assert.deepEqual(ranges.map(range => state.doc.textBetween(range.from,range.to)),['alpha','gamma']);
  assert.equal(state.doc.textBetween(ranges[0].to,ranges[1].from),' beta ');
  assert.deepEqual(state.doc.toJSON(),original);
  assert.equal(state.selection,initial.selection);
  assert.equal(undoDepth(state),0);
});

test('ranges spanning paragraphs and floating writing are split against text nodes, without decorating their containers', () => {
  const region = schema.nodes.canvasRegion.create({id:'floating-1'},paragraph('second'));
  const doc = schema.nodes.doc.create(null,[paragraph('first'),paragraph('gap'),region]);
  const {state:initial,plugin} = makeState(doc);
  const textRanges:{from:number;to:number}[] = [];
  doc.descendants((node,pos) => { if (node.isText && node.text !== 'gap') textRanges.push({from:pos,to:pos+node.nodeSize}); });
  const state = initial.apply(setNotebookObjectSelection(initial.tr,{ranges:textRanges,regionIds:['floating-1']}));
  assert.deepEqual(paintedRanges(state,plugin),textRanges);
  assert.deepEqual(getNotebookObjectSelection(state).regionIds,['floating-1']);
  const across = state.apply(setNotebookObjectSelection(state.tr,{ranges:[{from:0,to:doc.content.size}],regionIds:[]}));
  assert.deepEqual(paintedRanges(across,plugin).map(range => doc.textBetween(range.from,range.to)),['first','gap','second']);
  assert.equal(paintedRanges(across,plugin).length,3);
});

test('range normalization merges overlaps without joining separate selections or retaining caller-owned arrays', () => {
  const {state:initial,plugin} = makeState(schema.nodes.doc.create(null,paragraph('alpha beta gamma')));
  const input = { ranges:[{from:14,to:12},{from:1,to:4},{from:3,to:6},{from:NaN,to:9}],regionIds:['region','region',''] };
  const state = initial.apply(setNotebookObjectSelection(initial.tr,input));
  input.ranges[1].to = 17;
  input.regionIds.push('later');
  assert.deepEqual(getNotebookObjectSelection(state),{ranges:[{from:1,to:6},{from:12,to:14}],regionIds:['region']});
  assert.deepEqual(paintedRanges(state,plugin),[{from:1,to:6},{from:12,to:14}]);
});

test('document changes clear the old view selection instead of painting its range at stale positions', () => {
  const {state:initial,plugin} = makeState(schema.nodes.doc.create(null,paragraph('original')));
  const selected = initial.apply(setNotebookObjectSelection(initial.tr,{ranges:[{from:1,to:5}],regionIds:['region']}));
  const state = selected.apply(selected.tr.insertText('new ',1));
  assert.equal(state.doc.textContent,'new original');
  assert.deepEqual(getNotebookObjectSelection(state),{ranges:[],regionIds:[]});
  assert.deepEqual(paintedRanges(state,plugin),[]);
  assert.deepEqual(getNotebookObjectSelection(selected),{ranges:[{from:1,to:5}],regionIds:['region']});
});

test('native caret changes preserve view state, while explicit null clears it without affecting content or history', () => {
  const {state:initial,plugin} = makeState(schema.nodes.doc.create(null,paragraph('writing')));
  const transaction = setNotebookObjectSelection(initial.tr,{ranges:[{from:1,to:4}],regionIds:[]});
  assert.equal(transaction.getMeta('addToHistory'),false);
  assert.deepEqual(transaction.getMeta(notebookObjectSelectionKey),{ranges:[{from:1,to:4}],regionIds:[]});
  const selected = initial.apply(transaction);
  const caretMoved = selected.apply(selected.tr.setSelection(TextSelection.create(selected.doc,5)));
  assert.deepEqual(getNotebookObjectSelection(caretMoved).ranges,[{from:1,to:4}]);
  const cleared = caretMoved.apply(setNotebookObjectSelection(caretMoved.tr,null));
  assert.deepEqual(paintedRanges(cleared,plugin),[]);
  assert.equal(cleared.selection.from,5);
  assert.ok(cleared.doc.eq(initial.doc));
  assert.equal(undoDepth(cleared),0);
});

test('state access is safe before the plugin is registered', () => {
  const state = EditorState.create({doc:schema.nodes.doc.create(null,paragraph('writing'))});
  assert.deepEqual(getNotebookObjectSelection(state),{ranges:[],regionIds:[]});
});

test('empty-region cleanup maps disjoint selected writing and removes only vanished region identities',()=>{
  const flow=schema.nodes.notebookFlow.create(null,paragraph('primary'));
  const emptyA=schema.nodes.canvasRegion.create({id:'empty-a'},schema.nodes.paragraph.create());
  const writtenB=schema.nodes.canvasRegion.create({id:'written-b'},paragraph('alpha beta gamma'));
  const emptyC=schema.nodes.canvasRegion.create({id:'empty-c'},schema.nodes.paragraph.create());
  const doc=schema.nodes.doc.create(null,[flow,emptyA,writtenB,emptyC]);
  const {state:initial,plugin}=makeState(doc);
  const from=flow.nodeSize+emptyA.nodeSize+2;
  const input={ranges:[{from,to:from+5},{from:from+11,to:from+16}],regionIds:['empty-a','written-b','empty-c']};
  const before=JSON.stringify(input);
  const selected=initial.apply(setNotebookObjectSelection(initial.tr,input));
  const cleanup=pruneEmptyNotebookRegions(selected);
  assert.ok(cleanup);
  const mapped=mapNotebookObjectSelection(getNotebookObjectSelection(selected),cleanup);
  assert.deepEqual(mapped,{ranges:[{from:from-emptyA.nodeSize,to:from+5-emptyA.nodeSize},{from:from+11-emptyA.nodeSize,to:from+16-emptyA.nodeSize}],regionIds:['written-b']});
  assert.equal(JSON.stringify(input),before,'mapping must not mutate the caller selection');
  let state=selected.apply(cleanup);
  assert.deepEqual(getNotebookObjectSelection(state),{ranges:[],regionIds:[]},'ordinary document changes still clear stale view selection');
  state=state.apply(closeHistory(state.tr));
  state=state.apply(setNotebookObjectSelection(state.tr,mapped));
  const painted=paintedRanges(state,plugin);
  assert.deepEqual(painted,mapped.ranges);
  assert.deepEqual(painted.map(range=>state.doc.textBetween(range.from,range.to)),['alpha','gamma']);
  assert.equal(state.doc.textBetween(painted[0].to,painted[1].from),' beta ','the untouched gap must not enter a bounding-hull selection');
  assert.equal(undoDepth(state),1,'restoring view selection must not create another undo event');
});

test('mapped selections drop deleted ranges and keep flow identity only while that top-level flow exists',()=>{
  const flow=schema.nodes.notebookFlow.create(null,paragraph('main'));
  const empty=schema.nodes.canvasRegion.create({id:'empty'},schema.nodes.paragraph.create());
  const doc=schema.nodes.doc.create(null,[flow,empty]);
  const {state}=makeState(doc);
  const cleanup=pruneEmptyNotebookRegions(state);
  assert.ok(cleanup);
  assert.deepEqual(mapNotebookObjectSelection({ranges:[{from:flow.nodeSize+1,to:doc.content.size-1}],regionIds:['flow','empty','unknown','flow']},cleanup),{ranges:[],regionIds:['flow']});
  assert.deepEqual(mapNotebookObjectSelection(null,cleanup),{ranges:[],regionIds:[]});
  const withoutFlow=state.tr.delete(0,flow.nodeSize);
  assert.deepEqual(mapNotebookObjectSelection({ranges:[],regionIds:['flow','empty']},withoutFlow),{ranges:[],regionIds:['empty']});
});

const floatId='00000000-0000-4000-8000-000000000001';
const formatSchema=getSchema([
  StarterKit.configure({document:false,trailingNode:false}),NotebookDocument,NotebookFlow,CanvasRegion,
  TextStyle,PencilColors,Highlight,AnnotationDocument,CorrectionAnchor,ReviewAnchor,CorrectionPoint,
]);
function formattingSession(){
  const style=(fontSize:string,color:string,fontFamily:string)=>({type:'textStyle',attrs:{fontSize,color,fontFamily}});
  const doc=formatSchema.nodeFromJSON({type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r:marked','r:reviewed']}},content:[
    {type:'notebookFlow',content:[{type:'paragraph',content:[
      {type:'text',text:'alpha',marks:[style('20px','#b3483a','handwriting'),{type:'correctionAnchor',attrs:{reviewId:'r',correctionId:'alpha'}},{type:'reviewAnchor',attrs:{reviewId:'r'}}]},
      {type:'correctionPoint',attrs:{reviewId:'r',correctionId:'point'}},
      {type:'text',text:' gap ',marks:[style('16px','#448361','serif'),{type:'bold'}]},
      {type:'text',text:'omega',marks:[style('28px','#337ea9','sans'),{type:'correctionAnchor',attrs:{reviewId:'r',correctionId:'omega'}}]},
    ]}]},
    {type:'canvasRegion',attrs:{id:floatId,x:100,row:3,width:500},content:[{type:'paragraph',content:[{type:'text',text:'float',marks:[style('18px','#787774','serif')]}]}]},
  ]});
  const plugin=notebookObjectSelectionPlugin();
  let state=EditorState.create({schema:formatSchema,doc,plugins:[history(),plugin,annotationEditPlugin()]});
  const dispatch=(tr:Parameters<EditorState['apply']>[0])=>{state=state.applyTransaction(tr).state;};
  return {get state(){return state;},plugin,dispatch,undo:()=>undo(state,dispatch),redo:()=>redo(state,dispatch)};
}
function textRun(doc:ProseMirrorNode,text:string){
  let result:{node:ProseMirrorNode;from:number;to:number}|undefined;
  doc.descendants((node,pos)=>{if(node.isText&&node.text===text)result={node,from:pos,to:pos+node.nodeSize};});
  assert.ok(result,`missing fixture text ${text}`);return result;
}
function selectedPassages(s:ReturnType<typeof formattingSession>,regionIds:string[]=[]){
  const ranges=['alpha','omega'].map(text=>{const {from,to}=textRun(s.state.doc,text);return {from,to};});
  s.dispatch(setNotebookObjectSelection(s.state.tr,{ranges,regionIds}));
  return ranges;
}

test('formatting ranges expand selected region contents while preserving disjoint gaps',()=>{
  const s=formattingSession(),ranges=selectedPassages(s,[floatId,floatId,'missing']);
  const floatPos=s.state.doc.firstChild!.nodeSize,float=s.state.doc.child(1);
  assert.deepEqual(notebookFormattingRanges(s.state),[...ranges,{from:floatPos+1,to:floatPos+float.nodeSize-1}]);
  assert.equal(s.state.doc.textBetween(ranges[0].to,ranges[1].from),' gap ');
  s.dispatch(setNotebookObjectSelection(s.state.tr,{ranges,regionIds:['flow',floatId]}));
  const expanded=notebookFormattingRanges(s.state);
  assert.equal(expanded.length,2,'separate region contents never become one bounding-hull range');
  assert.deepEqual(expanded[0],{from:1,to:floatPos-1});
  assert.deepEqual(expanded[1],{from:floatPos+1,to:floatPos+float.nodeSize-1});
});

test('disjoint font changes preserve each run color/family, teacher anchors, gap and undo history',()=>{
  const s=formattingSession(),ranges=selectedPassages(s,[floatId]),original=s.state.doc,selection=getNotebookObjectSelection(s.state),bindings=editorBindings(original);
  const oldGap=textRun(original,' gap ').node;
  const tr=formatNotebookObjectSelection(s.state,'textStyle',{fontSize:'24px'});
  assert.ok(tr);assert.notEqual(tr.getMeta('addToHistory'),false);
  s.dispatch(tr);
  const styled=s.state.doc;
  for(const text of ['alpha','omega','float']){
    const previous=formatSchema.marks.textStyle.isInSet(textRun(original,text).node.marks)!;
    const current=formatSchema.marks.textStyle.isInSet(textRun(styled,text).node.marks)!;
    assert.deepEqual({...current.attrs},{...previous.attrs,fontSize:'24px'});
  }
  assert.ok(textRun(styled,' gap ').node.eq(oldGap));
  assert.deepEqual(editorBindings(styled),bindings);
  assert.deepEqual(getNotebookObjectSelection(s.state),selection);
  assert.deepEqual(paintedRanges(s.state,s.plugin),ranges,'explicit passage decorations stay intact');
  assert.equal(undoDepth(s.state),1);
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
  assert.equal(s.redo(),true);assert.ok(s.state.doc.eq(styled));
});

test('bold toggle checks every selected text run and removes only the chosen passages',()=>{
  const s=formattingSession();selectedPassages(s);
  const original=s.state.doc;
  const add=formatNotebookObjectSelection(s.state,'bold',{},true);assert.ok(add);s.dispatch(add);
  const bold=s.state.doc;
  for(const text of ['alpha','omega'])assert.ok(formatSchema.marks.bold.isInSet(textRun(s.state.doc,text).node.marks));
  const remove=formatNotebookObjectSelection(s.state,'bold',{},true);assert.ok(remove);s.dispatch(remove);
  for(const text of ['alpha','omega'])assert.equal(formatSchema.marks.bold.isInSet(textRun(s.state.doc,text).node.marks),undefined);
  assert.ok(formatSchema.marks.bold.isInSet(textRun(s.state.doc,' gap ').node.marks));
  assert.equal(undoDepth(s.state),2,'each toolbar action is one separate undo event');
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(bold));
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
});

test('setting one style attribute or removing a mark preserves unrelated formatting and opaque marks',()=>{
  const s=formattingSession();selectedPassages(s);
  const original=s.state.doc,bindings=editorBindings(original),selection=getNotebookObjectSelection(s.state);
  const clearColor=formatNotebookObjectSelection(s.state,'textStyle',{color:null});assert.ok(clearColor);s.dispatch(clearColor);
  for(const text of ['alpha','omega']){
    const old=formatSchema.marks.textStyle.isInSet(textRun(original,text).node.marks)!;
    assert.deepEqual({...formatSchema.marks.textStyle.isInSet(textRun(s.state.doc,text).node.marks)!.attrs},{...old.attrs,color:null});
  }
  const remove=formatNotebookObjectSelection(s.state,'textStyle',null);assert.ok(remove);s.dispatch(remove);
  for(const text of ['alpha','omega'])assert.equal(formatSchema.marks.textStyle.isInSet(textRun(s.state.doc,text).node.marks),undefined);
  assert.ok(textRun(s.state.doc,' gap ').node.eq(textRun(original,' gap ').node));
  assert.deepEqual(editorBindings(s.state.doc),bindings);
  assert.deepEqual(getNotebookObjectSelection(s.state),selection);
});

test('formatting a whole primary region does not mark or remove invisible correction atoms',()=>{
  const s=formattingSession(),original=s.state.doc,bindings=editorBindings(original);
  s.dispatch(setNotebookObjectSelection(s.state.tr,{ranges:[],regionIds:['flow']}));
  const tr=formatNotebookObjectSelection(s.state,'italic',{});assert.ok(tr);s.dispatch(tr);
  assert.deepEqual(editorBindings(s.state.doc),bindings);
  s.state.doc.descendants(node=>{if(node.type.name==='correctionPoint')assert.deepEqual(node.marks,[]);});
  assert.ok(textRun(s.state.doc,'float').node.eq(textRun(original,'float').node));
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
});

test('formatting no-ops and teacher-reference mark names never create document or history edits',()=>{
  const s=formattingSession(),original=s.state.doc;
  assert.equal(formatNotebookObjectSelection(s.state,'bold',{},true),null);
  selectedPassages(s);
  assert.equal(formatNotebookObjectSelection(s.state,'underline',null),null);
  assert.equal(formatNotebookObjectSelection(s.state,'correctionAnchor',null),null);
  assert.equal(formatNotebookObjectSelection(s.state,'reviewAnchor',{}),null);
  assert.equal(formatNotebookObjectSelection(s.state,'missing',{}),null);
  assert.equal(undoDepth(s.state),0);assert.ok(s.state.doc.eq(original));
});

test('an explicitly mapped selection may survive a document edit without disabling its undo event',()=>{
  const s=formattingSession();selectedPassages(s);
  const selected=getNotebookObjectSelection(s.state),tr=s.state.tr.insertText('new ',2);
  const mapped=mapNotebookObjectSelection(selected,tr);
  tr.setMeta(notebookObjectSelectionKey,mapped);s.dispatch(tr);
  assert.deepEqual(getNotebookObjectSelection(s.state),mapped);
  assert.equal(undoDepth(s.state),1);
});

test('typing after a formatting action has a separate undo event',()=>{
  const s=formattingSession();selectedPassages(s);
  const original=s.state.doc,tr=formatNotebookObjectSelection(s.state,'textStyle',{fontSize:'24px'});assert.ok(tr);s.dispatch(tr);
  const formatted=s.state.doc;
  s.dispatch(s.state.tr.insertText('!',textRun(s.state.doc,'alpha').to));
  assert.equal(undoDepth(s.state),2);
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(formatted));
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
});
