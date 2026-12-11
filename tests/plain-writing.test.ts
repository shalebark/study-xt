import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { baseKeymap, setBlockType, wrapIn } from '@tiptap/pm/commands';
import { splitListItem } from '@tiptap/pm/schema-list';
import { history, redo, undo } from '@tiptap/pm/history';
import { AnnotationDocument, CorrectionAnchor, CorrectionPoint, ReviewAnchor, annotationEditPlugin, editorBindings } from '../lib/annotation-editor.ts';
import { TextStyle } from '../lib/editor-formatting.ts';
import { handlePlainWritingEnter, prepareSlashCommand, slashQueryAtSelection, type WritingEnterEvent } from '../lib/plain-writing.ts';
import { documentText, textDocument, type DocNode } from '../lib/model.ts';
import { validateDocument } from '../lib/server.ts';

const schema=getSchema([StarterKit,TextStyle,AnnotationDocument,CorrectionAnchor,ReviewAnchor,CorrectionPoint]);
function session(content:DocNode,from?:number,to=from){
  const doc=schema.nodeFromJSON(content);
  let state=EditorState.create({schema,doc,selection:TextSelection.create(doc,from??doc.content.size-1,to??from??doc.content.size-1),plugins:[history(),annotationEditPlugin()]});
  const dispatch=(tr:Transaction)=>{state=state.applyTransaction(tr).state;};
  return {get state(){return state;},dispatch,enter:(event:WritingEnterEvent={key:'Enter'},composing=false)=>handlePlainWritingEnter(state,event,dispatch,composing),undo:()=>undo(state,dispatch),redo:()=>redo(state,dispatch)};
}

test('ordinary Enter inserts exactly one newline in the same paragraph and serializes safely',()=>{
  const s=session(textDocument('日本語😀'));
  assert.equal(s.enter(),true);
  assert.equal(s.state.doc.childCount,1);
  assert.equal(s.state.doc.firstChild!.type.name,'paragraph');
  assert.equal(documentText(s.state.doc.toJSON()),'日本語😀\n');
  assert.equal(s.state.doc.firstChild!.lastChild!.type.name,'hardBreak');
  assert.doesNotThrow(()=>validateDocument(s.state.doc.toJSON()));
  assert.equal(s.undo(),true);assert.equal(documentText(s.state.doc.toJSON()),'日本語😀');
  assert.equal(s.redo(),true);assert.equal(documentText(s.state.doc.toJSON()),'日本語😀\n');
});

test('Enter replaces an ordinary selected passage with one newline',()=>{
  const s=session(textDocument('abcd'),2,4);
  assert.equal(s.enter(),true);
  assert.equal(documentText(s.state.doc.toJSON()),'a\nd');
  assert.equal(s.state.doc.childCount,1);
});

test('line breaks preserve normal font and bold formatting for continued writing',()=>{
  const s=session({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'abc',marks:[{type:'bold'},{type:'textStyle',attrs:{fontSize:'20px',fontFamily:'serif'}}]}]}]});
  assert.equal(s.enter(),true);
  const lineBreak=s.state.doc.firstChild!.lastChild!;
  assert.ok(lineBreak.marks.some(mark=>mark.type.name==='bold'));
  assert.equal(lineBreak.marks.find(mark=>mark.type.name==='textStyle')!.attrs.fontFamily,'serif');
  s.dispatch(s.state.tr.insertText('next'));
  assert.equal(documentText(s.state.doc.toJSON()),'abc\nnext');
});

test('compact heading Enter commits a heading and begins a normal writing line',()=>{
  const s=session(textDocument('##日本語'));
  assert.equal(s.enter(),true);
  assert.deepEqual([...Array(s.state.doc.childCount)].map((_,index)=>s.state.doc.child(index).type.name),['heading','paragraph']);
  assert.equal(s.state.doc.firstChild!.attrs.level,2);
  assert.equal(s.state.doc.firstChild!.textContent,'日本語');
  assert.equal(s.state.selection.$from.parent.type.name,'paragraph');
  assert.equal(s.undo(),true);assert.equal(documentText(s.state.doc.toJSON()),'##日本語');
});

test('a heading on a later hard-break line preserves earlier writing and its annotation',()=>{
  const s=session({type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r:reviewed']}},content:[{type:'paragraph',content:[{type:'text',text:'first',marks:[{type:'correctionAnchor',attrs:{reviewId:'r',correctionId:'c'}}]},{type:'hardBreak'},{type:'text',text:'#heading'}]}]});
  assert.equal(s.enter(),true);
  assert.deepEqual([...Array(s.state.doc.childCount)].map((_,index)=>s.state.doc.child(index).type.name),['paragraph','heading','paragraph']);
  assert.equal(s.state.doc.child(0).textContent,'first');
  assert.equal(s.state.doc.child(0).childCount,1);
  assert.equal(s.state.doc.child(1).textContent,'heading');
  assert.deepEqual(editorBindings(s.state.doc).map(binding=>[binding.from,binding.to]),[[1,6]]);
  assert.equal(s.undo(),true);assert.equal(documentText(s.state.doc.toJSON()),'first\n#heading');
});

test('native heading Enter exits at the end without being intercepted',()=>{
  const s=session({type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Heading'}]}]});
  assert.equal(s.enter(),false);
  assert.equal(baseKeymap.Enter(s.state,s.dispatch),true);
  assert.equal(s.state.doc.child(0).type.name,'heading');
  assert.equal(s.state.doc.child(1).type.name,'paragraph');
});

test('list Enter keeps native item creation instead of inserting a hard break',()=>{
  for(const list of ['bulletList','orderedList']){
    const s=session({type:'doc',content:[{type:list,content:[{type:'listItem',content:[{type:'paragraph',content:[{type:'text',text:'item'}]}]}]}]},7);
    assert.equal(s.enter(),false);
    assert.equal(splitListItem(schema.nodes.listItem)(s.state,s.dispatch),true);
    assert.equal(s.state.doc.firstChild!.childCount,2);
  }
});

test('blockquote and code block Enter retain their native continuation and exit commands',()=>{
  const quote=session({type:'doc',content:[{type:'blockquote',content:[{type:'paragraph',content:[{type:'text',text:'quote'}]}]}]},7);
  assert.equal(quote.enter(),false);assert.equal(baseKeymap.Enter(quote.state,quote.dispatch),true);
  assert.equal(quote.state.doc.firstChild!.childCount,2);
  assert.equal(quote.enter(),false);assert.equal(baseKeymap.Enter(quote.state,quote.dispatch),true);
  assert.equal(quote.state.doc.lastChild!.type.name,'paragraph');
  const code=session({type:'doc',content:[{type:'codeBlock',content:[{type:'text',text:'const x'}]}]});
  assert.equal(code.enter(),false);assert.equal(baseKeymap.Enter(code.state,code.dispatch),true);
  assert.equal(documentText(code.state.doc.toJSON()),'const x\n');
});

test('IME confirmation and modifier Enter are left untouched',()=>{
  for(const [event,composing] of [[{key:'Enter',isComposing:true},false],[{key:'Enter',keyCode:229},false],[{key:'Enter'},true],[{key:'Enter',shiftKey:true},false],[{key:'Enter',ctrlKey:true},false],[{key:'Enter',metaKey:true},false],[{key:'Enter',defaultPrevented:true},false]] as [WritingEnterEvent,boolean][]){
    const s=session(textDocument('日本語')),before=s.state.doc;
    assert.equal(s.enter(event,composing),false);assert.ok(s.state.doc.eq(before));
  }
});

test('Enter inside a correction removes its full anchor and native undo restores it',()=>{
  const s=session({type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r:reviewed']}},content:[{type:'paragraph',content:[{type:'text',text:'abcd',marks:[{type:'correctionAnchor',attrs:{reviewId:'r',correctionId:'c'}}]}]}]},3);
  const original=s.state.doc;
  assert.equal(s.enter(),true);assert.equal(documentText(s.state.doc.toJSON()),'ab\ncd');
  assert.deepEqual(editorBindings(s.state.doc),[]);
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
  assert.equal(s.redo(),true);assert.deepEqual(editorBindings(s.state.doc),[]);
});

test('Enter at a correction boundary does not expand its noninclusive anchor',()=>{
  const s=session({type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r:reviewed']}},content:[{type:'paragraph',content:[{type:'text',text:'abc',marks:[{type:'correctionAnchor',attrs:{reviewId:'r',correctionId:'c'}}]},{type:'text',text:'tail'}]}]},4);
  assert.equal(s.enter(),true);assert.equal(documentText(s.state.doc.toJSON()),'abc\ntail');
  assert.deepEqual(editorBindings(s.state.doc).map(binding=>[binding.from,binding.to]),[[1,4]]);
  const breaks:unknown[]=[];s.state.doc.descendants(node=>{if(node.type.name==='hardBreak')breaks.push(node.marks);});
  assert.deepEqual(breaks,[[]]);
});

test('slash detection reads only the current logical line after long earlier writing',()=>{
  const earlier='a'.repeat(90);
  const s=session({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:earlier},{type:'hardBreak'},{type:'text',text:'/heading'}]}]});
  const query=slashQueryAtSelection(s.state)!;
  assert.equal(query.query,'heading');assert.equal(query.from,92);
  assert.equal(prepareSlashCommand(s.state,query,s.dispatch),true);
  assert.equal(setBlockType(schema.nodes.heading,{level:1})(s.state,s.dispatch),true);
  assert.equal(s.state.doc.child(0).type.name,'paragraph');assert.equal(s.state.doc.child(0).textContent,earlier);
  assert.equal(s.state.doc.child(1).type.name,'heading');
});

test('a semantic slash command between lines preserves both neighbors and earlier annotations',()=>{
  const s=session({type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r:reviewed']}},content:[{type:'paragraph',content:[{type:'text',text:'prior',marks:[{type:'correctionAnchor',attrs:{reviewId:'r',correctionId:'c'}}]},{type:'hardBreak'},{type:'text',text:'/heading'},{type:'hardBreak'},{type:'text',text:'following'}]}]},15);
  const original=s.state.doc,query=slashQueryAtSelection(s.state)!;
  assert.equal(query.query,'heading');
  assert.equal(prepareSlashCommand(s.state,query,s.dispatch),true);
  assert.equal(setBlockType(schema.nodes.heading,{level:2})(s.state,s.dispatch),true);
  assert.deepEqual([...Array(s.state.doc.childCount)].map((_,index)=>[s.state.doc.child(index).type.name,s.state.doc.child(index).textContent]),[['paragraph','prior'],['heading',''],['paragraph','following']]);
  assert.deepEqual(editorBindings(s.state.doc).map(binding=>[binding.from,binding.to]),[[1,6]]);
  assert.equal(s.undo(),true);assert.ok(s.state.doc.eq(original));
});

test('Text slash command keeps ordinary earlier lines in the same paragraph',()=>{
  const s=session({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'earlier'},{type:'hardBreak'},{type:'text',text:'/text'}]}]});
  const query=slashQueryAtSelection(s.state)!;
  assert.equal(prepareSlashCommand(s.state,query,s.dispatch,false),true);
  assert.equal(setBlockType(schema.nodes.paragraph)(s.state,s.dispatch),false);
  assert.equal(s.state.doc.childCount,1);assert.equal(documentText(s.state.doc.toJSON()),'earlier\n');
});

test('Quote slash command wraps only its own line',()=>{
  const s=session({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'earlier'},{type:'hardBreak'},{type:'text',text:'/quote'}]}]});
  assert.equal(prepareSlashCommand(s.state,slashQueryAtSelection(s.state)!,s.dispatch),true);
  assert.equal(wrapIn(schema.nodes.blockquote)(s.state,s.dispatch),true);
  assert.equal(s.state.doc.child(0).type.name,'paragraph');assert.equal(s.state.doc.child(0).textContent,'earlier');
  assert.equal(s.state.doc.child(1).type.name,'blockquote');
});

test('stale slash ranges never delete writing after the cursor has moved',()=>{
  const s=session(textDocument('/heading')),query=slashQueryAtSelection(s.state)!;
  s.dispatch(s.state.tr.insertText(' changed'));
  const before=s.state.doc;
  assert.equal(prepareSlashCommand(s.state,query,s.dispatch),false);assert.ok(s.state.doc.eq(before));
});
