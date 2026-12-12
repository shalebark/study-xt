import test from 'node:test';
import assert from 'node:assert/strict';
import { Schema, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import { closeHistory, history, undoDepth } from '@tiptap/pm/history';
import { getNotebookObjectSelection, mapNotebookObjectSelection, notebookObjectSelectionKey, notebookObjectSelectionPlugin, setNotebookObjectSelection } from '../lib/notebook-object-selection.ts';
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
