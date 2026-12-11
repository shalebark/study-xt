import assert from 'node:assert/strict';
import test from 'node:test';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Fragment, Slice } from '@tiptap/pm/model';
import { AllSelection, EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { history, undo, redo } from '@tiptap/pm/history';
import { CanvasDocument, CanvasRegion, canvasRegionIdentityPlugin } from '../components/canvas-region.ts';
import { ensureCanvasDocument, validateCanvasDocument } from '../lib/canvas.ts';
import { documentText, textDocument } from '../lib/model.ts';

const firstId='a0000000-0000-4000-8000-000000000001';
const schema=getSchema([StarterKit.configure({document:false,trailingNode:false}),CanvasDocument,CanvasRegion]);
const initial=()=>schema.nodeFromJSON(ensureCanvasDocument(textDocument('before'),{regionId:firstId}));
function session(doc=initial()) {
 let state=EditorState.create({schema,doc,plugins:[history(),canvasRegionIdentityPlugin()]});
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
