import type { Editor } from '@tiptap/core';
import { editorScale } from './editor-coordinates.ts';

export interface NotebookRegionRect { left:number; top:number; right:number; bottom:number }
export interface NotebookRegionRow extends NotebookRegionRect { from:number; to:number; empty?:boolean; kind?:'image' }
export interface NotebookRegion {
  id:string;
  element:HTMLElement;
  pos:number;
  nodeSize:number;
  scale:number;
  rows:NotebookRegionRow[];
  /** Existing logical blank lines for caret placement, never occupied ink. */
  blankRows?:NotebookRegionRow[];
  bounds:NotebookRegionRect;
  emptyPosition?:number;
}
export interface NotebookRegionHit { region:NotebookRegion; row:NotebookRegionRow }
export interface NotebookLineHit extends NotebookRegionHit { position:number }
export interface NotebookMarqueeSelection { ranges:{from:number;to:number;regionId:string}[]; regionIds:string[] }
interface TextRun { node:Node; start:number; end:number; from:number; to:number; left:number; right:number }
const rowRuns=new WeakMap<NotebookRegionRow,TextRun[]>();
const graphemes=new WeakMap<Node,{text:string;offsets:number[]}>();
const excluded='[contenteditable="false"],[aria-hidden="true"],[data-correction-overlay],.review-selection-check,.correction-point,.ProseMirror-widget,button,input,textarea,select';
const finiteRect=(rect:DOMRect|DOMRectReadOnly)=>[rect.left,rect.top,rect.right,rect.bottom].every(Number.isFinite)&&rect.height>0;
const normalize=(rect:NotebookRegionRect):NotebookRegionRect=>({left:Math.min(rect.left,rect.right),right:Math.max(rect.left,rect.right),top:Math.min(rect.top,rect.bottom),bottom:Math.max(rect.top,rect.bottom)});
const intersects=(a:NotebookRegionRect,b:NotebookRegionRect)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
const contains=(outer:NotebookRegionRect,inner:NotebookRegionRect)=>inner.left>=outer.left&&inner.right<=outer.right&&inner.top>=outer.top&&inner.bottom<=outer.bottom;

function codePointStart(text:string,at:number):number {
  return at>0&&/[\uDC00-\uDFFF]/.test(text[at]??'')&&/[\uD800-\uDBFF]/.test(text[at-1])?at-1:at;
}
function codePointLength(text:string,at:number):number {
  return /[\uD800-\uDBFF]/.test(text[at]??'')&&/[\uDC00-\uDFFF]/.test(text[at+1]??'')?2:1;
}
function graphemeOffsets(node:Node):number[] {
  const text=node.textContent??'',cached=graphemes.get(node);
  if(cached?.text===text)return cached.offsets;
  const offsets=[0];
  if(typeof Intl.Segmenter==='function'){
    const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
    for(const part of segmenter.segment(text))offsets.push(part.index+part.segment.length);
  }else{let at=0;for(const character of text){at+=character.length;offsets.push(at);}}
  graphemes.set(node,{text,offsets});return offsets;
}
function lowerBound(values:number[],wanted:number):number {
  let low=0,high=values.length;while(low<high){const mid=(low+high)>>>1;if(values[mid]<wanted)low=mid+1;else high=mid;}return low;
}

/** Real line contours in client pixels; wrapping width and empty tails are excluded. */
export function measureNotebookRegions(editor:Editor):NotebookRegion[] {
  if(editor.isDestroyed)return [];
  const owner=editor.view.dom.ownerDocument,browser=owner.defaultView;
  if(!browser)return [];
  const result:NotebookRegion[]=[];
  editor.state.doc.forEach((container,pos)=>{
    if(!['notebookFlow','canvasRegion'].includes(container.type.name))return;
    const element=editor.view.nodeDOM(pos) as HTMLElement|null;
    if(!element||typeof element.getBoundingClientRect!=='function')return;
    const scale=editorScale(element),rows:NotebookRegionRow[]=[],blankRows:NotebookRegionRow[]=[];
    let emptyPosition:number|undefined;
    const region:NotebookRegion={id:container.type.name==='notebookFlow'?'flow':String(container.attrs.id),element,pos,nodeSize:container.nodeSize,scale,rows,bounds:{left:0,top:0,right:0,bottom:0}};
    container.descendants((block,relative)=>{
      const blockPos=pos+1+relative;
      if(block.type.name==='image'){
        const image=editor.view.nodeDOM(blockPos) as HTMLElement|null,rect=image?.getBoundingClientRect();
        if(rect&&finiteRect(rect)&&rect.width>0)rows.push({left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,from:blockPos,to:blockPos+block.nodeSize,kind:'image'});
        return false;
      }
      if(!block.isTextblock)return true;
      const dom=editor.view.nodeDOM(blockPos) as HTMLElement|null;
      if(!dom)return false;
      const style=browser.getComputedStyle(dom),blockRect=dom.getBoundingClientRect();
      const pitch=(Number.parseFloat(style.lineHeight)||(Number.parseFloat(style.fontSize)||16)*1.2)*scale;
      if(!Number.isFinite(pitch)||pitch<=0)return false;
      const rowAt=(rect:Pick<DOMRect,'top'|'bottom'>)=>Math.max(0,Math.round(((rect.top+rect.bottom)/2-blockRect.top-pitch/2)/pitch));
      const byRow=new Map<number,NotebookRegionRow>();
      const rowFor=(index:number,position:number)=>{
        let row=byRow.get(index);
        if(!row){row={left:blockRect.left,top:blockRect.top+index*pitch,right:blockRect.left,bottom:blockRect.top+(index+1)*pitch,from:position,to:position,empty:true};byRow.set(index,row);rowRuns.set(row,[]);}
        return row;
      };
      const addEmpty=(position:number)=>{
        try{const point=editor.view.coordsAtPos(position),row=rowFor(rowAt(point),position);row.from=Math.min(row.from,position);row.to=Math.max(row.to,position);}catch{}
      };
      const start=blockPos+1;emptyPosition??=start;addEmpty(start);
      block.forEach((inline,offset)=>{
        if(inline.type.name==='hardBreak')addEmpty(start+offset+inline.nodeSize);
        else if(inline.isText){for(let i=0;i<(inline.text??'').length;i++)if(inline.text![i]==='\n')addEmpty(start+offset+i+1);}
      });
      const walker=owner.createTreeWalker(dom,4 /* SHOW_TEXT */),range=owner.createRange();
      let textNode:Node|null;
      while((textNode=walker.nextNode())){
        const text=textNode.textContent??'',parent=textNode.parentElement;
        if(!text.length||!parent||parent.closest(excluded))continue;
        const inlineStyle=browser.getComputedStyle(parent);
        if(inlineStyle.visibility==='hidden'||inlineStyle.visibility==='collapse')continue;
        range.selectNodeContents(textNode);
        const fragments=Array.from(range.getClientRects()).filter(rect=>finiteRect(rect)&&rect.width>0);
        const characterRow=(offset:number)=>{
          const at=codePointStart(text,offset);
          range.setStart(textNode!,at);range.setEnd(textNode!,Math.min(text.length,at+codePointLength(text,at)));
          const rect=Array.from(range.getClientRects()).filter(finiteRect).at(-1);
          if(rect)return rowAt(rect);
          try{return rowAt(editor.view.coordsAtPos(editor.view.posAtDOM(textNode!,at)));}catch{return 0;}
        };
        const firstOffset=(wantedRow:number)=>{
          let low=0,high=text.length;
          while(low<high){const mid=(low+high)>>>1;if(characterRow(mid)<wantedRow)low=mid+1;else high=mid;}
          return codePointStart(text,low);
        };
        for(const rect of fragments){
          const index=rowAt(rect),fromOffset=fragments.length>1?firstOffset(index):0;
          let toOffset=fragments.length>1?firstOffset(index+1):text.length;
          while(toOffset>fromOffset&&/[\r\n]/.test(text[toOffset-1]))toOffset--;
          if(toOffset<=fromOffset)continue;
          let from:number,to:number;
          try{from=editor.view.posAtDOM(textNode,fromOffset);to=editor.view.posAtDOM(textNode,toOffset);}catch{continue;}
          const row=rowFor(index,from);
          row.left=Math.min(row.left,rect.left);row.right=Math.max(row.right,rect.right);
          row.from=Math.min(row.from,from);row.to=Math.max(row.to,to);
          // Spaces between written runs remain measurable, but a row made
          // solely of whitespace/newlines never becomes an occupied target.
          if(text.slice(fromOffset,toOffset).trim())delete row.empty;
          rowRuns.get(row)!.push({node:textNode,start:fromOffset,end:toOffset,from,to,left:rect.left,right:rect.right});
        }
      }
      rows.push(...[...byRow.values()].filter(row=>!row.empty).sort((a,b)=>a.top-b.top||a.left-b.left));
      blankRows.push(...[...byRow.values()].filter(row=>row.empty).sort((a,b)=>a.top-b.top||a.left-b.left));
      return false;
    });
    if(rows.length)region.bounds={left:Math.min(...rows.map(row=>row.left)),top:Math.min(...rows.map(row=>row.top)),right:Math.max(...rows.map(row=>row.right)),bottom:Math.max(...rows.map(row=>row.bottom))};
    else{
      const rect=element.getBoundingClientRect();
      region.bounds={left:rect.left,top:rect.top,right:rect.left,bottom:rect.top};
      if(emptyPosition!==undefined)region.emptyPosition=emptyPosition;
    }
    if(container.type.name==='notebookFlow'||container.textContent.trim())region.blankRows=blankRows;
    result.push(region);
  });
  return result;
}

/** Last floating writing wins only where its contour is actually occupied. */
export function hitNotebookRegion(regions:NotebookRegion[],x:number,y:number):NotebookRegionHit|null {
  for(let index=regions.length-1;index>=0;index--){const region=regions[index];const row=region.rows.find(row=>!row.empty&&x>=row.left&&x<=row.right&&y>=row.top&&y<row.bottom);if(row)return {region,row};}
  return null;
}

/** Blank clicks choose an actual line contour, never a transparent region tail. */
export function nearestNotebookLine(regions:NotebookRegion[],x:number,y:number):NotebookLineHit|null {
  let found:NotebookLineHit|null=null,vertical=Infinity,horizontal=Infinity,endDistance=Infinity;
  // Preserve the clicked visual row across all regions. A horizontally nearby
  // field above it must never steal the caret from writing on the same row.
  for(let index=regions.length-1;index>=0;index--)for(const row of regions[index].rows){
    if(row.empty)continue;
    const dy=Math.max(row.top-y,0,y-row.bottom),dx=Math.max(row.left-x,0,x-row.right);
    const end=(x-row.right)**2+(y-(row.top+row.bottom)/2)**2;
    if(dy<vertical||(dy===vertical&&(dx<horizontal||(dx===horizontal&&end<endDistance)))){
      vertical=dy;horizontal=dx;endDistance=end;found={region:regions[index],row,position:row.to};
    }
  }
  return found;
}

/** Existing blank lines are caret destinations, separate from occupied regions. */
export function blankNotebookLine(regions:NotebookRegion[],y:number):NotebookLineHit|null {
  for(let index=regions.length-1;index>=0;index--){
    const region=regions[index],row=region.blankRows?.find(row=>y>=row.top&&y<row.bottom);
    if(row)return {region,row,position:row.from};
  }
  return null;
}

/** Resolve a line-local caret without asking the browser to hit an overlapping region. */
export function positionAtNotebookPoint(editor:Editor,region:NotebookRegion,row:NotebookRegionRow,x:number):number {
  if(row.empty||row.kind==='image')return row.from;
  if(x<=row.left)return row.from;
  if(x>=row.right)return row.to;
  let position=row.from,distance=Infinity;
  for(const run of rowRuns.get(row)??[]){
    const offsets=graphemeOffsets(run.node),first=lowerBound(offsets,run.start),last=lowerBound(offsets,run.end);
    const range=region.element.ownerDocument.createRange();
    const rectAt=(index:number)=>{
      range.setStart(run.node,offsets[index]);range.setEnd(run.node,offsets[index+1]);
      const boxes=Array.from(range.getClientRects()).filter(rect=>finiteRect(rect)&&rect.top<row.bottom&&rect.bottom>row.top);
      if(!boxes.length)return null;
      return {left:Math.min(...boxes.map(rect=>rect.left)),right:Math.max(...boxes.map(rect=>rect.right))};
    };
    let low=first,high=last;
    while(low<high){const middle=(low+high)>>>1,rect=rectAt(middle);if(!rect||x<(rect.left+rect.right)/2)high=middle;else low=middle+1;}
    const offset=offsets[Math.min(low,last)];
    const adjacent=low>first?rectAt(low-1):rectAt(first);
    const caretX=low>first?adjacent?.right??run.right:adjacent?.left??run.left;
    const d=Math.abs(x-caretX);
    if(d<distance){try{position=editor.view.posAtDOM(run.node,offset);distance=d;}catch{}}
  }
  return Math.max(row.from,Math.min(row.to,position));
}

/** Word selection for gestures whose native DOM target is blocked or overlapping. */
export function wordRangeAtNotebookPoint(editor:Editor,region:NotebookRegion,row:NotebookRegionRow,x:number):{from:number;to:number}|null {
  if(editor.isDestroyed||editor.view.composing||row.empty||row.kind==='image'||!Number.isFinite(x))return null;
  let clicked:number|null=null,distance=Infinity,centerDistance=Infinity;
  for(const run of rowRuns.get(row)??[]){
    const offsets=graphemeOffsets(run.node),range=region.element.ownerDocument.createRange();
    let first=lowerBound(offsets,run.start);
    if(first>0&&offsets[first]>run.start)first--;
    const last=lowerBound(offsets,run.end);
    for(let index=first;index<last;index++){
      range.setStart(run.node,offsets[index]);range.setEnd(run.node,offsets[index+1]);
      const boxes=Array.from(range.getClientRects()).filter(rect=>finiteRect(rect)&&rect.top<row.bottom&&rect.bottom>row.top);
      if(!boxes.length)continue;
      const left=Math.min(...boxes.map(rect=>rect.left)),right=Math.max(...boxes.map(rect=>rect.right));
      const gap=Math.max(left-x,0,x-right),center=Math.abs(x-(left+right)/2);
      if(gap<distance||(gap===distance&&center<centerDistance)){
        try{clicked=editor.view.posAtDOM(run.node,offsets[index]);distance=gap;centerDistance=center;}catch{}
      }
    }
  }
  if(clicked===null)return null;
  const resolved=editor.state.doc.resolve(clicked);
  if(!resolved.parent.isTextblock)return null;
  const parentStart=resolved.start();
  let context='',starts:number[]=[],ends:number[]=[],target:{text:string;starts:number[];ends:number[]}|null=null;
  const finish=()=>{
    if(context&&starts[0]<=clicked!&&ends[ends.length-1]>clicked!)target={text:context,starts,ends};
    context='';starts=[];ends=[];
  };
  resolved.parent.forEach((node,offset)=>{
    if(node.type.name==='correctionPoint')return;
    if(!node.isText){finish();return;}
    const text=node.text??'';
    for(let index=0;index<text.length;index++){
      const position=parentStart+offset+index;
      if(text[index]==='\n'||text[index]==='\r'){finish();continue;}
      context+=text[index];starts.push(position);ends.push(position+1);
    }
  });
  finish();
  // Callback mutation is not narrowed by TS; the context was selected by PM
  // offsets, not DOM text-node boundaries, so formatting does not split words.
  const chosen=target as {text:string;starts:number[];ends:number[]}|null;
  if(!chosen)return null;
  let index=lowerBound(chosen.starts,clicked);
  if(chosen.starts[index]!==clicked)index=Math.max(0,index-1);
  const mapped=(start:number,end:number)=>({from:chosen.starts[start],to:chosen.ends[end-1]});
  if(typeof Intl.Segmenter==='function'){
    const words=new Intl.Segmenter('ja',{granularity:'word'});
    for(const part of words.segment(chosen.text)){
      if(index<part.index||index>=part.index+part.segment.length)continue;
      if(part.isWordLike)return mapped(part.index,part.index+part.segment.length);
      break;
    }
    const clusters=new Intl.Segmenter('ja',{granularity:'grapheme'});
    for(const part of clusters.segment(chosen.text))if(index>=part.index&&index<part.index+part.segment.length)return mapped(part.index,part.index+part.segment.length);
  }else{
    for(const match of chosen.text.matchAll(/[\p{L}\p{N}\p{M}_]+/gu))if(index>=match.index&&index<match.index+match[0].length)return mapped(match.index,match.index+match[0].length);
    const start=codePointStart(chosen.text,index);return mapped(start,start+codePointLength(chosen.text,start));
  }
  return null;
}

/** Disjoint ranges remain disjoint; enclosing one row never selects a whole page. */
export function marqueeNotebookRegions(editor:Editor,regions:NotebookRegion[],rectangle:NotebookRegionRect):NotebookMarqueeSelection {
  const rect=normalize(rectangle),ranges:NotebookMarqueeSelection['ranges']=[],regionIds:string[]=[];
  for(const region of regions){
    const occupied=region.rows.filter(row=>!row.empty);
    if(occupied.length&&occupied.every(row=>contains(rect,row)))regionIds.push(region.id);
    for(const row of region.rows){
      if(!intersects(rect,row)||row.empty)continue;
      const from=positionAtNotebookPoint(editor,region,row,Math.max(rect.left,row.left)),to=positionAtNotebookPoint(editor,region,row,Math.min(rect.right,row.right));
      if(from!==to)ranges.push({from:Math.min(from,to),to:Math.max(from,to),regionId:region.id});
    }
  }
  ranges.sort((a,b)=>a.from-b.from||a.to-b.to);
  const merged:typeof ranges=[];
  for(const range of ranges){const last=merged.at(-1);if(last&&last.regionId===range.regionId&&range.from<=last.to)last.to=Math.max(last.to,range.to);else merged.push({...range});}
  return {ranges:merged,regionIds};
}
