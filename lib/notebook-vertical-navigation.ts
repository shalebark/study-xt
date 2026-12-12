import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { measureNotebookRegions, positionAtNotebookPoint, type NotebookRegion, type NotebookRegionRow } from './notebook-regions.ts';

interface VerticalGoal {
  doc:ProseMirrorNode;
  head:number;
  anchor:number;
  regionId:string;
  x:number;
  rowFrom:number;
  rowTo:number;
}
export interface NotebookVerticalNavigationMemory { goal:VerticalGoal|null }
export interface VerticalNavigationEvent {
  key:string;
  defaultPrevented?:boolean;
  isComposing?:boolean;
  keyCode?:number;
  ctrlKey?:boolean;
  metaKey?:boolean;
  altKey?:boolean;
  shiftKey?:boolean;
}
export interface NotebookVerticalGeometry {
  measure:(editor:Editor)=>NotebookRegion[];
  positionAtPoint:(editor:Editor,region:NotebookRegion,row:NotebookRegionRow,x:number)=>number;
}
const geometry:NotebookVerticalGeometry={measure:measureNotebookRegions,positionAtPoint:positionAtNotebookPoint};

/** Move one visual row inside the current writing, preserving the desired X. */
export function handleNotebookVerticalNavigation(editor:Editor,event:VerticalNavigationEvent,memory:NotebookVerticalNavigationMemory,layout:NotebookVerticalGeometry=geometry):boolean {
  if(event.key==='Shift')return false;
  if(!['ArrowUp','ArrowDown'].includes(event.key)||event.defaultPrevented||event.isComposing||event.keyCode===229||event.ctrlKey||event.metaKey||event.altKey||editor.isDestroyed||editor.isEditable===false||editor.view.composing){memory.goal=null;return false;}
  const {doc,selection}=editor.state;
  if(!(selection instanceof TextSelection)||!selection.$head.parent.isTextblock){memory.goal=null;return false;}
  let id:string|null=null;
  for(let depth=selection.$head.depth;depth>0;depth--){
    const node=selection.$head.node(depth);
    if(node.type.name==='notebookFlow'){id='flow';break;}
    if(node.type.name==='canvasRegion'){id=node.attrs.id;break;}
  }
  if(!id){memory.goal=null;return false;}
  const region=layout.measure(editor).find(region=>region.id===id);
  if(!region){memory.goal=null;return false;}
  const rows=[...region.rows,...(region.blankRows??[])].filter(row=>row.kind!=='image').sort((a,b)=>a.top-b.top||a.from-b.from);
  if(!rows.length){memory.goal=null;return true;}
  let caret:ReturnType<Editor['view']['coordsAtPos']>;
  try{caret=editor.view.coordsAtPos(selection.head);}catch{memory.goal=null;return false;}
  const previous=memory.goal;
  const continuing=previous?.doc===doc&&previous.head===selection.head&&previous.anchor===selection.anchor&&previous.regionId===id;
  const candidates=rows.filter(row=>selection.head>=row.from&&selection.head<=row.to);
  let current=continuing?candidates.find(row=>row.from===previous.rowFrom&&row.to===previous.rowTo):undefined;
  if(!current){
    const y=(caret.top+caret.bottom)/2;
    current=[...(candidates.length?candidates:rows)].sort((a,b)=>Math.max(a.top-y,0,y-a.bottom)-Math.max(b.top-y,0,y-b.bottom)||Math.abs((a.top+a.bottom)/2-y)-Math.abs((b.top+b.bottom)/2-y))[0];
  }
  const bounds=region.element.getBoundingClientRect();
  const scale=region.scale>0?region.scale:1;
  const desiredX=continuing?previous.x:(caret.left-bounds.left)/scale;
  const index=rows.indexOf(current),next=rows[index+(event.key==='ArrowDown'?1:-1)];
  if(!next){memory.goal={doc,head:selection.head,anchor:selection.anchor,regionId:id,x:desiredX,rowFrom:current.from,rowTo:current.to};return true;}
  const position=layout.positionAtPoint(editor,region,next,bounds.left+desiredX*scale);
  if(!Number.isInteger(position)||position<next.from||position>next.to){memory.goal=null;return true;}
  const anchor=event.shiftKey?selection.anchor:position;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc,anchor,position)).scrollIntoView());
  memory.goal={doc:editor.state.doc,head:position,anchor,regionId:id,x:desiredX,rowFrom:next.from,rowTo:next.to};
  return true;
}
