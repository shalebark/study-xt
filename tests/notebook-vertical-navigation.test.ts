import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchema, type Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { history, undoDepth } from '@tiptap/pm/history';
import { NotebookDocument, NotebookFlow, CanvasRegion } from '../components/canvas-region.ts';
import { handleNotebookVerticalNavigation, type NotebookVerticalGeometry, type NotebookVerticalNavigationMemory, type VerticalNavigationEvent } from '../lib/notebook-vertical-navigation.ts';
import type { NotebookRegion, NotebookRegionRow } from '../lib/notebook-regions.ts';

const schema=getSchema([StarterKit.configure({document:false,trailingNode:false}),NotebookDocument,NotebookFlow,CanvasRegion]);
interface Definition {lines:string[];paragraphs?:boolean;wrapped?:boolean;x?:number;row?:number}
function session(definitions:Definition[],zoom=1){
  const content=definitions.map((definition,index)=>({type:index?'canvasRegion':'notebookFlow',attrs:{x:definition.x??0,row:definition.row??0,width:940,...(index?{id:`00000000-0000-4000-8000-${String(index).padStart(12,'0')}`}:{})},content:definition.paragraphs
    ?definition.lines.map(text=>({type:'paragraph',content:text?[{type:'text',text}]:[]}))
    :[{type:'paragraph',content:definition.wrapped?[{type:'text',text:definition.lines.join('')}]:definition.lines.flatMap((text,index)=>[...(index?[{type:'hardBreak'}]:[]),...(text?[{type:'text',text}]:[])])}]}));
  const doc=schema.nodeFromJSON({type:'doc',content});
  let state=EditorState.create({schema,doc,plugins:[history()]}),left=100;
  const rowsToText=new Map<NotebookRegionRow,string>();
  const regions:NotebookRegion[]=[];
  let pos=0;
  for(let index=0;index<definitions.length;index++){
    const definition=definitions[index],container=doc.child(index),regionLeft=()=>left+(definition.x??0)*zoom,top=200+(definition.row??0)*30*zoom;
    const all:NotebookRegionRow[]=[];let from=pos+2;
    definition.lines.forEach((text,line)=>{
      const row:NotebookRegionRow={left:regionLeft(),right:regionLeft()+[...new Intl.Segmenter('ja',{granularity:'grapheme'}).segment(text)].length*10*zoom,top:top+line*30*zoom,bottom:top+(line+1)*30*zoom,from,to:from+text.length,...(!text?{empty:true}:{})};
      all.push(row);rowsToText.set(row,text);from+=text.length+(definition.wrapped?0:definition.paragraphs?2:1);
    });
    const element={getBoundingClientRect:()=>({left:regionLeft(),top,right:regionLeft()+940*zoom,bottom:top+all.length*30*zoom})} as HTMLElement;
    regions.push({id:index?container.attrs.id:'flow',element,pos,nodeSize:container.nodeSize,scale:zoom,rows:all.filter(row=>!row.empty),blankRows:all.filter(row=>row.empty),bounds:{left:regionLeft(),top,right:regionLeft()+940*zoom,bottom:top+all.length*30*zoom}});
    pos+=container.nodeSize;
  }
  const rowFor=(position:number)=>regions.flatMap(region=>[...region.rows,...(region.blankRows??[])]).filter(row=>position>=row.from&&position<=row.to).at(-1)!;
  const offsets=(text:string)=>[0,...[...new Intl.Segmenter('ja',{granularity:'grapheme'}).segment(text)].map(part=>part.index+part.segment.length)];
  const view={composing:false,coordsAtPos:(position:number)=>{
    const row=rowFor(position);assert.ok(row,`no visual row for ${position}`);
    const region=regions.find(region=>[...region.rows,...(region.blankRows??[])].includes(row))!;
    const column=offsets(rowsToText.get(row)!).filter(offset=>offset<position-row.from).length;
    const x=region.element.getBoundingClientRect().left+column*10*zoom;
    return {left:x,right:x,top:row.top+6*zoom,bottom:row.bottom-6*zoom};
  },dispatch:(transaction:Transaction)=>{state=state.apply(transaction);}};
  const editor={isDestroyed:false,isEditable:true,get state(){return state;},view} as unknown as Editor;
  const layout:NotebookVerticalGeometry={measure:()=>regions,positionAtPoint:(_editor,region,row,x)=>{
    const values=offsets(rowsToText.get(row)!);
    const index=Math.max(0,Math.min(values.length-1,Math.round((x-region.element.getBoundingClientRect().left)/(10*zoom))));
    return row.from+values[index];
  }};
  const memory:NotebookVerticalNavigationMemory={goal:null};
  const select=(head:number,anchor=head)=>view.dispatch(state.tr.setSelection(TextSelection.create(state.doc,anchor,head)));
  const arrow=(key:string,extra:Omit<VerticalNavigationEvent,'key'>={})=>handleNotebookVerticalNavigation(editor,{key,...extra},memory,layout);
  return {editor,memory,regions,get state(){return state;},select,arrow,scrollX:(value:number)=>{left=value;},compose:(value:boolean)=>{view.composing=value;}};
}

test('Up/Down moves one visual row and restores desired X after a shorter hard-break line at every zoom',()=>{
  for(const zoom of [.5,1,1.75,2]){
    const s=session([{lines:['abcdef','x','abcdef']}],zoom),rows=s.regions[0].rows;
    s.select(rows[0].from+3);
    const original=s.state.doc;
    assert.equal(s.arrow('ArrowDown'),true);assert.equal(s.state.selection.head,rows[1].to);
    s.scrollX(30);
    assert.equal(s.arrow('ArrowDown'),true);assert.equal(s.state.selection.head,rows[2].from+3);
    assert.equal(s.arrow('ArrowUp'),true);assert.equal(s.state.selection.head,rows[1].to);
    assert.equal(s.arrow('ArrowUp'),true);assert.equal(s.state.selection.head,rows[0].from+3);
    assert.equal(s.state.doc,original);assert.equal(undoDepth(s.state),0);
  }
});

test('soft wrapping advances through adjacent visual rows rather than paragraph or document ends',()=>{
  const s=session([{lines:['abcd','EFGH','ijkl'],wrapped:true}]),rows=s.regions[0].rows;
  s.select(rows[0].from+2);
  s.arrow('ArrowDown');assert.equal(s.state.selection.head,rows[1].from+2);
  s.arrow('ArrowDown');assert.equal(s.state.selection.head,rows[2].from+2);
  s.arrow('ArrowUp');assert.equal(s.state.selection.head,rows[1].from+2);
});

test('existing hard-break blanks and empty paragraphs are individual keyboard destinations',()=>{
  for(const paragraphs of [false,true]){
    const s=session([{lines:['abcdef','','','abcdef'],paragraphs}]),region=s.regions[0];
    const blanks=region.blankRows!;
    s.select(region.rows[0].from+3);
    s.arrow('ArrowDown');assert.equal(s.state.selection.head,blanks[0].from);
    s.arrow('ArrowDown');assert.equal(s.state.selection.head,blanks[1].from);
    s.arrow('ArrowDown');assert.equal(s.state.selection.head,region.rows[1].from+3);
    s.arrow('ArrowUp');assert.equal(s.state.selection.head,blanks[1].from);
  }
});

test('vertical boundaries never jump into another independent or overlapping region',()=>{
  const s=session([{lines:['main']},{lines:['floating','second'],x:40,row:0}]);
  const main=s.regions[0].rows[0],floating=s.regions[1].rows;
  s.select(main.from+2);assert.equal(s.arrow('ArrowDown'),true);assert.equal(s.state.selection.head,main.from+2);
  s.select(floating[0].from+2);assert.equal(s.arrow('ArrowUp'),true);assert.equal(s.state.selection.head,floating[0].from+2);
  s.arrow('ArrowDown');assert.equal(s.state.selection.head,floating[1].from+2);
  s.arrow('ArrowDown');assert.equal(s.state.selection.head,floating[1].from+2);
});

test('Shift preserves the native anchor while ordinary arrows collapse to the destination',()=>{
  const s=session([{lines:['abcdef','abcdef','abcdef']}]),rows=s.regions[0].rows,anchor=rows[0].from+2;
  s.select(anchor);s.arrow('ArrowDown',{shiftKey:true});
  assert.deepEqual([s.state.selection.anchor,s.state.selection.head],[anchor,rows[1].from+2]);
  s.arrow('ArrowDown',{shiftKey:true});assert.deepEqual([s.state.selection.anchor,s.state.selection.head],[anchor,rows[2].from+2]);
  s.arrow('ArrowUp');assert.deepEqual([s.state.selection.anchor,s.state.selection.head],[rows[1].from+2,rows[1].from+2]);
});

test('pressing Shift between vertical moves retains the desired column across a short line',()=>{
  const s=session([{lines:['abcdef','x','abcdef']}]),rows=s.regions[0].rows;
  s.select(rows[0].from+3);s.arrow('ArrowDown');
  assert.equal(s.state.selection.head,rows[1].to);
  const goal=s.memory.goal;assert.equal(s.arrow('Shift'),false);assert.equal(s.memory.goal,goal);
  s.arrow('ArrowDown',{shiftKey:true});
  assert.equal(s.state.selection.anchor,rows[1].to);assert.equal(s.state.selection.head,rows[2].from+3);
});

test('Japanese, emoji and combining clusters retain valid grapheme caret boundaries',()=>{
  const s=session([{lines:['abcdef','日😀é本']}]),rows=s.regions[0].rows;
  s.select(rows[0].from+2);s.arrow('ArrowDown');
  assert.equal(s.state.selection.head,rows[1].from+3,'second grapheme includes the full emoji surrogate pair');
  s.arrow('ArrowUp');assert.equal(s.state.selection.head,rows[0].from+2);
});

test('typing, horizontal movement, IME, menus and modified arrows retain native handling and reset the remembered column',()=>{
  const s=session([{lines:['abcdef','x','abcdef']}]),rows=s.regions[0].rows;
  s.select(rows[0].from+3);s.arrow('ArrowDown');assert.ok(s.memory.goal);
  assert.equal(s.arrow('ArrowRight'),false);assert.equal(s.memory.goal,null);
  s.arrow('ArrowDown');assert.equal(s.state.selection.head,rows[2].from+1,'a new sequence uses the actual short-line caret X');
  for(const flags of [{isComposing:true},{keyCode:229},{ctrlKey:true},{metaKey:true},{altKey:true},{defaultPrevented:true}]){
    const before=s.state.selection;assert.equal(s.arrow('ArrowUp',flags),false);assert.equal(s.state.selection,before);assert.equal(s.memory.goal,null);
  }
  s.compose(true);assert.equal(s.arrow('ArrowUp'),false);s.compose(false);
});
