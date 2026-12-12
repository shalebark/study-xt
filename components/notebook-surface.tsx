'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Editor } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { Hand, MousePointer2, Type, Square, Minus, Plus, Trash2, Undo2, Redo2 } from 'lucide-react';
import { canvasMetadata, ROW_HEIGHT, MAX_CANVAS_ROWS, MAX_CANVAS_REGIONS, MAX_CANVAS_RECTANGLES, type CanvasRectangle, type CanvasRegionAttributes } from '../lib/canvas.ts';
import { notebookToolShortcut } from '../lib/notebook-shortcuts.ts';
import { notebookWritingContinuationHit } from '../lib/notebook-writing-hit.ts';
import { clampNotebookZoom, overviewDragScrollDelta, paperXToStoredX, storedXToPaperX, notebookOverviewGeometry } from '../lib/notebook-navigation.ts';
import type { DocNode } from '../lib/model.ts';
import { pencilStroke } from '../lib/pencil-strokes.ts';
import './notebook-surface.css';

type Point = { x:number; y:number };
type Tool = 'cursor'|'text'|'hand'|'rectangle';
type FloatingWriting = CanvasRegionAttributes & {pos:number;height:number};
type Geometry = { height:number; bodyX:number; bodyY:number; bodyWidth:number; bodyHeight:number; lines:{x:number;y:number;width:number}[] };
type Gesture = { pointer:number; kind:'pan'|'place'|'draw'|'move'|'resize'|'move-writing'|'resize-writing'; client:Point; start:Point; scroll:Point; shape?:CanvasRectangle; writing?:FloatingWriting; moved:boolean };
const clamp = (n:number,min:number,max:number) => Math.max(min,Math.min(max,n));
const INSET = 16;

function hitsWriting(region:HTMLElement,x:number,y:number):boolean {
  const hit=(r:DOMRect|DOMRectReadOnly)=>x>=r.left-5&&x<=r.right+5&&y>=r.top-3&&y<=r.bottom+3;
  for(const image of region.querySelectorAll('img'))if(hit(image.getBoundingClientRect()))return true;
  const walker=document.createTreeWalker(region,NodeFilter.SHOW_TEXT);
  let node:Node|null;
  while((node=walker.nextNode())){
    if(!node.textContent?.length||node.parentElement?.closest('[contenteditable="false"]'))continue;
    const range=document.createRange();range.selectNodeContents(node);
    if(Array.from(range.getClientRects()).some(hit))return true;
  }
  for(const line of region.querySelectorAll('p,h1,h2,h3'))if(!line.textContent?.length){
    const r=line.getBoundingClientRect();if(y>=r.top&&y<=r.bottom&&x>=r.left-5&&x<=r.left+18)return true;
  }
  return false;
}

export default function NotebookSurface({editor,readOnly,pageId,children}:{editor:Editor|null;readOnly:boolean;pageId:string;children:ReactNode}) {
  const viewport = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture|null>(null);
  const overviewGesture = useRef<{pointer:number;client:Point;scroll:Point;scale:Point;zoom:number}|null>(null);
  const [tool,setTool] = useState<Tool>('cursor');
  const [spaceHeld,setSpaceHeld] = useState(false);
  const effectiveTool=spaceHeld?'hand':tool;
  const [zoom,setZoom] = useState(1);
  const [view,setView] = useState({left:0,top:0,width:1,height:1});
  const [geometry,setGeometry] = useState<Geometry>({height:1000,bodyX:140,bodyY:126,bodyWidth:940,bodyHeight:600,lines:[]});
  const [writing,setWriting] = useState<FloatingWriting[]>([]);
  const [hoveredWriting,setHoveredWriting] = useState<string|null>(null);
  const [writingPreview,setWritingPreview] = useState<CanvasRegionAttributes|null>(null);
  const writingPreviewRef=useRef<CanvasRegionAttributes|null>(null);
  const [rectangles,setRectangles] = useState<CanvasRectangle[]>([]);
  const [selected,setSelected] = useState<string|null>(null);
  const [preview,setPreview] = useState<CanvasRectangle|null>(null);
  const [panning,setPanning] = useState(false);
  const [history,setHistory] = useState({undo:false,redo:false});
  const previewRef = useRef<CanvasRectangle|null>(null);
  const zoomRef = useRef(zoom); zoomRef.current=zoom;
  const camera = useRef({zoom:1,left:0,top:0});
  const pendingZoom = useRef<{x:number;y:number}|null>(null);
  const paperWidth = Math.min(2000,Math.max(280,view.width-INSET*2));
  const paperLeft = Math.max(INSET,(view.width-paperWidth*zoom)/2);
  const shapeBottom = Math.max(0,...rectangles.map(shape => geometry.bodyY+(shape.row+shape.heightRows)*ROW_HEIGHT+140));
  const contentExtent=Math.max(0,...rectangles.map(shape=>(shape.row+shape.heightRows)*ROW_HEIGHT+30),...writing.map(region=>region.row*ROW_HEIGHT+region.height+30));

  const syncView = useCallback(() => {
    const el=viewport.current;
    if(!el)return;
    setView(previous => {
      const next={left:el.scrollLeft,top:el.scrollTop,width:el.clientWidth,height:el.clientHeight};
      return Object.keys(next).every(key=>next[key as keyof typeof next]===previous[key as keyof typeof previous])?previous:next;
    });
    camera.current={zoom:zoomRef.current,left:el.scrollLeft,top:el.scrollTop};
  },[]);

  useEffect(() => {
    const el=viewport.current;
    if(!el)return;
    let frame=0;
    const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(syncView);};
    el.addEventListener('scroll',update,{passive:true});
    const observer=new ResizeObserver(update);observer.observe(el);update();
    return()=>{el.removeEventListener('scroll',update);observer.disconnect();cancelAnimationFrame(frame);};
  },[syncView]);

  useEffect(() => {
    let saved:{zoom?:number;left?:number;top?:number}|null=null;
    try{saved=JSON.parse(localStorage.getItem(`study-xt:notebook-view:${pageId}`)||'null');}catch{}
    if(saved){setZoom(clampNotebookZoom(saved.zoom??1));requestAnimationFrame(()=>{
      if(viewport.current){viewport.current.scrollLeft=Math.max(0,saved?.left||0);viewport.current.scrollTop=Math.max(0,saved?.top||0);syncView();}
    });}
    const save=()=>{try{localStorage.setItem(`study-xt:notebook-view:${pageId}`,JSON.stringify(camera.current));}catch{}};
    window.addEventListener('pagehide',save);
    return()=>{save();window.removeEventListener('pagehide',save);};
  },[pageId,syncView]);

  const measure = useCallback(() => {
    if(!editor||editor.isDestroyed||!world.current)return;
    const root=world.current,body=editor.view.dom,origin=root.getBoundingClientRect(),bodyRect=body.getBoundingClientRect(),scale=zoomRef.current;
    const next:Geometry={height:root.offsetHeight,bodyX:(bodyRect.left-origin.left)/scale,bodyY:(bodyRect.top-origin.top)/scale,bodyWidth:body.offsetWidth,bodyHeight:body.offsetHeight,lines:[]};
    const regions:FloatingWriting[]=[];
    editor.state.doc.forEach((node,pos)=>{
      if(node.type.name!=='canvasRegion')return;
      const element=editor.view.nodeDOM(pos) as HTMLElement|null;
      regions.push({...node.attrs as CanvasRegionAttributes,pos,height:Math.max(ROW_HEIGHT,element?.offsetHeight||ROW_HEIGHT)});
    });
    setWriting(previous=>JSON.stringify(previous)===JSON.stringify(regions)?previous:regions);
    // Sample actual visual lines, including hard breaks and wrapping inside a
    // single paragraph. Bound the overview work for very long notes.
    const blocks=Array.from(body.querySelectorAll<HTMLElement>('p,h1,h2,h3,pre'));
    const blockStride=Math.max(1,Math.ceil(blocks.length/250));
    const perBlock=Math.max(1,Math.floor(350/Math.ceil(blocks.length/blockStride||1)));
    for(let block=0;block<blocks.length;block+=blockStride){
      const line=blocks[block];if(!line.textContent?.trim())continue;
      const range=document.createRange();range.selectNodeContents(line);
      const fragments=range.getClientRects(),stride=Math.max(1,Math.ceil(fragments.length/perBlock));
      for(let i=0;i<fragments.length;i+=stride){
        const bounds=fragments[i];if(bounds.width<1)continue;
        next.lines.push({x:(bounds.left-origin.left)/scale,y:(bounds.top-origin.top)/scale+bounds.height/scale*.6,width:bounds.width/scale});
      }
    }
    setGeometry(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);
    const shapes=canvasMetadata(editor.getJSON() as DocNode)?.rectangles??[];
    setRectangles(previous=>JSON.stringify(previous)===JSON.stringify(shapes)?previous:shapes);
    setSelected(previous=>previous&&(shapes.some(shape=>shape.id===previous)||regions.some(region=>region.id===previous))?previous:null);
    const nextHistory={undo:editor.can().undo(),redo:editor.can().redo()};
    setHistory(previous=>previous.undo===nextHistory.undo&&previous.redo===nextHistory.redo?previous:nextHistory);
  },[editor]);

  useEffect(() => {
    if(!editor||editor.isDestroyed||!world.current)return;
    let frame=0;
    const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(measure);};
    const observer=new ResizeObserver(update);
    const observe=()=>{observer.disconnect();if(world.current)observer.observe(world.current);observer.observe(editor.view.dom);editor.view.dom.querySelectorAll('.canvas-region').forEach(region=>observer.observe(region));};
    observe();
    const changed=(event:{transaction:{docChanged:boolean}})=>{if(event.transaction.docChanged){observe();update();}};
    editor.on('transaction',changed);update();
    return()=>{observer.disconnect();editor.off('transaction',changed);cancelAnimationFrame(frame);};
  },[editor,measure]);

  useLayoutEffect(()=>{window.dispatchEvent(new Event('notebook:canvas-layout'));},[writingPreview]);

  function switchTool(next:Tool){
    if(readOnly&&next==='text')return;
    setTool(next);setSelected(null);
    if(editor&&!editor.isDestroyed&&!editor.view.composing)editor.view.dom.blur();
    viewport.current?.focus({preventScroll:true});
  }

  useEffect(()=>{
    const keydown=(event:KeyboardEvent)=>{
      if(event.defaultPrevented)return;
      const target=event.target instanceof Element?event.target:null;
      const shortcut=notebookToolShortcut(event,{
        typing:!!target?.closest('input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"]'),
        menuOpen:!!document.querySelector('dialog[open]')||!!target?.closest('[role="menu"],[role="dialog"],.selection-format-menu,.editor-context-menu'),
        nativeControl:!!target?.closest('button,a,[role="button"]'),
        composing:!!editor&&!editor.isDestroyed&&editor.view.composing,
        readOnly,
      });
      if(!shortcut)return;
      event.preventDefault();
      if(shortcut==='pan')setSpaceHeld(true);else switchTool(shortcut);
    };
    const release=(event:KeyboardEvent)=>{if(event.code==='Space'||event.key===' '||event.key==='Spacebar'||event.key==='Space')setSpaceHeld(false);};
    const blur=()=>{setSpaceHeld(false);};
    window.addEventListener('keydown',keydown);window.addEventListener('keyup',release);window.addEventListener('blur',blur);
    return()=>{window.removeEventListener('keydown',keydown);window.removeEventListener('keyup',release);window.removeEventListener('blur',blur);};
  },[editor,readOnly]);

  useLayoutEffect(()=>{
    const target=pendingZoom.current,el=viewport.current;
    if(target&&el){pendingZoom.current=null;el.scrollLeft=Math.max(0,paperLeft+target.x*zoom-el.clientWidth/2);el.scrollTop=Math.max(0,INSET+target.y*zoom-el.clientHeight/2);}
    syncView();measure();window.dispatchEvent(new Event('notebook:canvas-layout'));
  },[zoom,paperWidth,paperLeft,measure,syncView]);

  const changeZoom = useCallback((value:number)=>{
    const el=viewport.current,root=world.current;
    if(!el||!root)return;
    const vr=el.getBoundingClientRect(),wr=root.getBoundingClientRect();
    pendingZoom.current={x:(vr.left+el.clientWidth/2-wr.left)/zoomRef.current,y:(vr.top+el.clientHeight/2-wr.top)/zoomRef.current};
    setZoom(clampNotebookZoom(value));
  },[]);

  useEffect(()=>{
    const el=viewport.current;if(!el)return;
    const wheel=(event:WheelEvent)=>{if(event.ctrlKey||event.metaKey){event.preventDefault();changeZoom(zoomRef.current*Math.exp(-event.deltaY*.002));}};
    el.addEventListener('wheel',wheel,{passive:false});return()=>el.removeEventListener('wheel',wheel);
  },[changeZoom]);

  function point(client:Point):Point {
    const bounds=world.current!.getBoundingClientRect();
    return {x:(client.x-bounds.left)/zoomRef.current-geometry.bodyX,y:(client.y-bounds.top)/zoomRef.current-geometry.bodyY};
  }
  function showPreview(shape:CanvasRectangle|null){previewRef.current=shape;setPreview(shape);}
  function showWritingPreview(region:CanvasRegionAttributes|null){writingPreviewRef.current=region;setWritingPreview(region);}
  function addWriting(at:Point){
    if(!editor||editor.isDestroyed||readOnly||writing.length>=MAX_CANVAS_REGIONS)return;
    const minimum=Math.max(24,24/geometry.bodyWidth*940),x=clamp(at.x/geometry.bodyWidth*940,0,940-minimum);
    const region={id:crypto.randomUUID(),x,row:clamp(Math.round(at.y/ROW_HEIGHT),0,MAX_CANVAS_ROWS-1),width:940-x};
    const pos=editor.state.doc.content.size;
    let tr=closeHistory(editor.state.tr).insert(pos,editor.schema.nodes.canvasRegion.create(region,editor.schema.nodes.paragraph.create()));
    tr=tr.setSelection(TextSelection.create(tr.doc,pos+2)).setStoredMarks(null);
    editor.view.dispatch(tr);setSelected(null);setHoveredWriting(region.id);
    editor.view.focus();
  }
  function commitWriting(region:CanvasRegionAttributes){
    if(!editor||editor.isDestroyed||readOnly)return;
    let tr=closeHistory(editor.state.tr);
    editor.state.doc.forEach((node,pos)=>{if(node.type.name==='canvasRegion'&&node.attrs.id===region.id)tr=tr.setNodeMarkup(pos,undefined,{...node.attrs,x:region.x,row:region.row,width:region.width});});
    if(tr.docChanged)editor.view.dispatch(tr);
  }
  function writeShapes(shapes:CanvasRectangle[]){
    if(!editor||readOnly)return;
    const existing=canvasMetadata(editor.getJSON() as DocNode)??{version:1 as const,rectangles:[]};
    editor.view.dispatch(closeHistory(editor.state.tr).setDocAttribute('canvas',{...existing,rectangles:shapes}));
  }
  function begin(event:React.PointerEvent,kind:Gesture['kind'],shape?:CanvasRectangle,region?:FloatingWriting){
    if(!editor||editor.isDestroyed||editor.view.composing||event.button!==0&&event.button!==1)return;
    event.preventDefault();event.stopPropagation();editor.view.dom.blur();
    const el=viewport.current!,client={x:event.clientX,y:event.clientY};
    gesture.current={pointer:event.pointerId,kind,client,start:point(client),scroll:{x:el.scrollLeft,y:el.scrollTop},shape,writing:region,moved:false};
    el.setPointerCapture(event.pointerId);setPanning(kind==='pan');
    if(shape)setSelected(shape.id);
    if(region)setSelected(region.id);
  }
  function down(event:React.PointerEvent<HTMLDivElement>){
    // React portal events still follow the editor's logical ancestry.
    if(!editor||!viewport.current?.contains(event.target as Node))return;
    if(editor.isDestroyed||editor.view.composing)return;
    if(event.button===1||effectiveTool==='hand'){begin(event,'pan');return;}
    if((event.target as HTMLElement).closest('.notebook-shape-handle,.notebook-writing-grip,.notebook-writing-resize'))return;
    if(event.button!==0)return;
    const at=point({x:event.clientX,y:event.clientY});
    if(effectiveTool==='text'){
      const region=(event.target as HTMLElement).closest<HTMLElement>('.canvas-region,.notebook-flow');
      if(region&&hitsWriting(region,event.clientX,event.clientY)){setSelected(null);return;}
      if(!readOnly&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&at.x>=0&&at.x<=geometry.bodyWidth&&at.y>=0&&at.y<=geometry.bodyHeight){
        const continuation=notebookWritingContinuationHit(editor,event.clientX,event.clientY,region?.matches('.canvas-region')?region:null);
        if(continuation){
          setSelected(null);
          // Keep native whitespace drag-selection within the same writing.
          if(continuation.region===region)return;
          event.preventDefault();event.stopPropagation();
          const selection=event.shiftKey
            ?TextSelection.between(editor.state.doc.resolve(editor.state.selection.anchor),editor.state.doc.resolve(continuation.position))
            :TextSelection.create(editor.state.doc,continuation.position);
          editor.view.dispatch(editor.state.tr.setSelection(selection));
          editor.view.focus();
          return;
        }
        // Shift-click extends native selection instead of placing writing.
        if(event.shiftKey){setSelected(null);return;}
        begin(event,'place');
      }
      return;
    }
    if(effectiveTool==='rectangle'){
      if(!readOnly&&at.x>=0&&at.x<=geometry.bodyWidth&&at.y>=0)begin(event,'draw');
      return;
    }
    const tolerance=5/zoom;
    const hit=[...rectangles].reverse().find(shape=>{
      const x=storedXToPaperX(shape.x,geometry.bodyWidth),width=storedXToPaperX(shape.width,geometry.bodyWidth),y=shape.row*ROW_HEIGHT,height=shape.heightRows*ROW_HEIGHT;
      return at.x>=x-tolerance&&at.x<=x+width+tolerance&&at.y>=y-tolerance&&at.y<=y+height+tolerance&&Math.min(Math.abs(at.x-x),Math.abs(at.x-x-width),Math.abs(at.y-y),Math.abs(at.y-y-height))<=tolerance;
    });
    if(hit&&!readOnly){begin(event,'move',hit);return;}
    setSelected(null);
  }
  function move(event:React.PointerEvent<HTMLDivElement>){
    const g=gesture.current;
    if(!g){const target=event.target as HTMLElement;setHoveredWriting(target.closest<HTMLElement>('[data-canvas-region]')?.dataset.canvasRegion??target.closest<HTMLElement>('[data-floating-writing]')?.dataset.floatingWriting??null);return;}
    if(g.pointer!==event.pointerId)return;
    const delta={x:event.clientX-g.client.x,y:event.clientY-g.client.y};
    if(Math.hypot(delta.x,delta.y)>3)g.moved=true;
    if(g.kind==='pan'){viewport.current!.scrollLeft=g.scroll.x-delta.x;viewport.current!.scrollTop=g.scroll.y-delta.y;return;}
    if(g.kind==='place')return;
    const at=point({x:event.clientX,y:event.clientY}),row=(y:number)=>clamp(Math.round(y/ROW_HEIGHT),0,MAX_CANVAS_ROWS);
    if(g.writing){
      const region=g.writing;
      if(g.kind==='move-writing')showWritingPreview({...region,x:clamp(region.x+(at.x-g.start.x)/geometry.bodyWidth*940,0,940-region.width),row:clamp(region.row+Math.round((at.y-g.start.y)/ROW_HEIGHT),0,MAX_CANVAS_ROWS-Math.ceil(region.height/ROW_HEIGHT))});
      else showWritingPreview({...region,width:clamp(at.x/geometry.bodyWidth*940-region.x,Math.max(24,24/geometry.bodyWidth*940),940-region.x)});
    }else if(g.kind==='draw'){
      const x=clamp(paperXToStoredX(Math.min(g.start.x,at.x),geometry.bodyWidth),0,939),right=clamp(paperXToStoredX(Math.max(g.start.x,at.x),geometry.bodyWidth),x+1,940),top=row(Math.min(g.start.y,at.y));
      showPreview({id:'draft',x,row:top,width:right-x,heightRows:clamp(row(Math.max(g.start.y,at.y))-top,1,MAX_CANVAS_ROWS-top)});
    }else if(g.shape){
      const shape=g.shape;
      if(g.kind==='move')showPreview({...shape,x:clamp(shape.x+(at.x-g.start.x)/geometry.bodyWidth*940,0,940-shape.width),row:clamp(shape.row+Math.round((at.y-g.start.y)/ROW_HEIGHT),0,MAX_CANVAS_ROWS-shape.heightRows)});
      else showPreview({...shape,width:clamp(paperXToStoredX(at.x,geometry.bodyWidth)-shape.x,1,940-shape.x),heightRows:clamp(row(at.y)-shape.row,1,MAX_CANVAS_ROWS-shape.row)});
    }
  }
  function finish(event:React.PointerEvent<HTMLDivElement>,cancel=false){
    const g=gesture.current;if(!g||g.pointer!==event.pointerId)return;
    gesture.current=null;setPanning(false);
    if(viewport.current?.hasPointerCapture(event.pointerId))viewport.current.releasePointerCapture(event.pointerId);
    const next=previewRef.current;
    if(!cancel&&g.kind==='place'&&!g.moved)addWriting(g.start);
    if(!cancel&&g.moved&&writingPreviewRef.current)commitWriting(writingPreviewRef.current);
    if(!cancel&&g.moved&&next){
      if(g.kind==='draw'&&rectangles.length<MAX_CANVAS_RECTANGLES){const shape={...next,id:crypto.randomUUID()};writeShapes([...rectangles,shape]);setSelected(shape.id);setTool('cursor');}
      else if(g.kind==='move'||g.kind==='resize')writeShapes(rectangles.map(shape=>shape.id===next.id?next:shape));
    }
    showPreview(null);
    showWritingPreview(null);
  }
  function remove(){
    if(!selected||!editor||editor.isDestroyed||readOnly)return;
    const region=writing.find(region=>region.id===selected);
    if(region){let tr=closeHistory(editor.state.tr);editor.state.doc.forEach((node,pos)=>{if(node.type.name==='canvasRegion'&&node.attrs.id===selected)tr=tr.delete(pos,pos+node.nodeSize);});if(tr.docChanged)editor.view.dispatch(tr);}
    else writeShapes(rectangles.filter(shape=>shape.id!==selected));
    setSelected(null);
  }
  const worldHeight=Math.max(geometry.height,view.height-INSET*2,shapeBottom,geometry.bodyY+contentExtent+140);
  const floatingCSS=writingPreview?`.notebook-app .notebook-workspace .editor-surface .canvas-region[data-canvas-region="${writingPreview.id}"]{left:${storedXToPaperX(writingPreview.x,geometry.bodyWidth)}px!important;top:${writingPreview.row*ROW_HEIGHT}px!important;--notebook-region-width:${storedXToPaperX(writingPreview.width,geometry.bodyWidth)}px!important}`:'';
  const visible={x:Math.max(0,(view.left-paperLeft)/zoom),y:Math.max(0,(view.top-INSET)/zoom),width:Math.max(0,(view.left+view.width-paperLeft)/zoom-Math.max(0,(view.left-paperLeft)/zoom)),height:Math.max(0,(view.top+view.height-INSET)/zoom-Math.max(0,(view.top-INSET)/zoom))};
  const map=notebookOverviewGeometry({width:paperWidth,height:worldHeight},visible,{width:116,height:148},8);
  const shown=rectangles.map(shape=>preview?.id===shape.id?preview:shape);
  if(preview?.id==='draft')shown.push(preview);

  return <div className={`notebook-workspace${panning?' is-panning':''}`} data-tool={effectiveTool} onKeyDown={event=>{
    if((event.target as HTMLElement).closest('.tiptap,input,textarea,select'))return;
    if(event.key==='Escape'){setSelected(null);setTool('cursor');}
    else if((event.key==='Delete'||event.key==='Backspace')&&selected&&!readOnly){event.preventDefault();remove();}
    else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();if(event.shiftKey)editor?.commands.redo();else editor?.commands.undo();}
  }}>
    <div className="writing-scroll notebook-viewport" ref={viewport} tabIndex={0} aria-label="Notebook page" data-tool={effectiveTool} onPointerDownCapture={down} onPointerMove={move} onPointerUp={event=>finish(event)} onPointerCancel={event=>finish(event,true)}>
      <div className="notebook-extent" style={{position:'relative',width:Math.max(view.width,paperWidth*zoom+INSET*2),height:worldHeight*zoom+INSET*2}}>
        <div className="notebook-scale" style={{position:'absolute',left:paperLeft,top:INSET,width:paperWidth*zoom,height:worldHeight*zoom}}>
          <div className="notebook-world" ref={world} data-canvas-zoom={zoom} style={{width:paperWidth,minHeight:Math.max(view.height-INSET*2,shapeBottom),'--notebook-region-unit':`${geometry.bodyWidth/940}px`,'--notebook-content-height':`${contentExtent}px`,transform:`scale(${zoom})`,transformOrigin:'0 0'} as CSSProperties}>
            {floatingCSS&&<style>{floatingCSS}</style>}
            <div className="notebook-body-rules" aria-hidden="true" style={{left:geometry.bodyX,top:geometry.bodyY,width:geometry.bodyWidth,height:Math.max(geometry.bodyHeight,contentExtent),'--notebook-rule-phase':`${-(geometry.bodyY%ROW_HEIGHT)}px`} as CSSProperties}/>
            {children}
            {!readOnly&&writing.map((region,index)=>{
              const r=writingPreview?.id===region.id?{...region,...writingPreview}:region;
              const x=storedXToPaperX(r.x,geometry.bodyWidth);
              return <div key={r.id} data-floating-writing={r.id} data-at-edge={x<28?"true":undefined} className={`notebook-floating-frame${selected===r.id?' is-selected':''}${hoveredWriting===r.id?' is-hovered':''}${writingPreview?.id===r.id?' is-moving':''}`} style={{left:geometry.bodyX+x,top:geometry.bodyY+r.row*ROW_HEIGHT,width:storedXToPaperX(r.width,geometry.bodyWidth),height:r.height}}>
                <button type="button" className="notebook-writing-grip" aria-label={`Move writing ${index+1}`} title="Drag writing" onPointerDown={event=>begin(event,'move-writing',undefined,region)}/>
                <button type="button" className="notebook-writing-resize" aria-label={`Resize writing ${index+1}`} title="Change wrapping width" onPointerDown={event=>begin(event,'resize-writing',undefined,region)}/>
              </div>;
            })}
            <div className="notebook-shape-layer" style={{left:geometry.bodyX,top:geometry.bodyY,width:geometry.bodyWidth,height:Math.max(0,worldHeight-geometry.bodyY)}}>
              {shown.map((shape,index)=>{
                const width=storedXToPaperX(shape.width,geometry.bodyWidth),height=shape.heightRows*ROW_HEIGHT;
                return <div className={`notebook-shape${selected===shape.id?' is-selected':''}${shape.id==='draft'?' is-draft':''}`} key={shape.id} data-notebook-shape={shape.id} style={{left:storedXToPaperX(shape.x,geometry.bodyWidth),top:shape.row*ROW_HEIGHT,width,height}}>
                  <svg aria-hidden="true" width={width} height={height} overflow="visible"><g fill="none" stroke="currentColor" strokeWidth=".85" strokeLinecap="round" opacity=".7"><path d={pencilStroke(width,index)}/><path d={pencilStroke(width,index+1)} transform={`translate(0 ${height})`}/><path d={pencilStroke(height,index+2)} transform="rotate(90)"/><path d={pencilStroke(height,index+3)} transform={`translate(${width} 0) rotate(90)`}/></g></svg>
                  {selected===shape.id&&!readOnly&&<button className="notebook-shape-handle" aria-label="Resize rectangle" onPointerDown={event=>begin(event,'resize',shape)}/>}
                </div>;
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
    <div className="notebook-tools" role="toolbar" aria-label="Page tools" aria-orientation="vertical">
      {([{id:'cursor',label:'Cursor',key:'1',Icon:MousePointer2},{id:'text',label:'Text',key:'2',Icon:Type},{id:'hand',label:'Pan',key:'Space',Icon:Hand},{id:'rectangle',label:'Rectangle',key:'',Icon:Square}] as const).map(({id,label,key,Icon})=><button key={id} type="button" aria-label={label} aria-keyshortcuts={key||undefined} title={`${label}${key?` (${key})`:''}`} aria-pressed={effectiveTool===id} disabled={(id==='rectangle'||id==='text')&&readOnly} onClick={()=>switchTool(id)}><Icon size={18}/>{key&&<kbd className="notebook-tool-key" aria-hidden="true">{key}</kbd>}</button>)}
      <hr/><button type="button" aria-label="Undo" title="Undo" disabled={readOnly||!history.undo} onClick={()=>editor?.commands.undo()}><Undo2 size={17}/></button><button type="button" aria-label="Redo" title="Redo" disabled={readOnly||!history.redo} onClick={()=>editor?.commands.redo()}><Redo2 size={17}/></button><button type="button" aria-label="Delete selected object" title="Delete selected object" disabled={readOnly||!selected} onClick={remove}><Trash2 size={17}/></button>
    </div>
    <div className="notebook-navigation">
      <button type="button" className="notebook-overview" aria-label="Page overview; drag to pan" title="Drag to pan" onPointerDown={event=>{if(event.button!==0||!viewport.current)return;event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);overviewGesture.current={pointer:event.pointerId,client:{x:event.clientX,y:event.clientY},scroll:{x:viewport.current.scrollLeft,y:viewport.current.scrollTop},scale:{x:map.scale*(event.currentTarget.clientWidth/116),y:map.scale*(event.currentTarget.clientHeight/148)},zoom};}} onPointerMove={event=>{
        const g=overviewGesture.current;if(!g||g.pointer!==event.pointerId||!viewport.current)return;
        const delta={x:overviewDragScrollDelta({x:event.clientX-g.client.x,y:0},g.scale.x,g.zoom).x,y:overviewDragScrollDelta({x:0,y:event.clientY-g.client.y},g.scale.y,g.zoom).y};
        viewport.current.scrollLeft=g.scroll.x+delta.x;viewport.current.scrollTop=g.scroll.y+delta.y;
      }} onPointerUp={event=>{overviewGesture.current=null;if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}} onPointerCancel={()=>{overviewGesture.current=null;}} onKeyDown={event=>{if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();viewport.current?.scrollBy({top:event.key==='ArrowUp'?-120:event.key==='ArrowDown'?120:0,left:event.key==='ArrowLeft'?-120:event.key==='ArrowRight'?120:0});}}}>
        <svg viewBox="0 0 116 148" preserveAspectRatio="none" aria-hidden="true"><rect className="notebook-overview-paper" x={map.offsetX} y={map.offsetY} width={map.width} height={map.height}/>{geometry.lines.map((line,index)=><path className="notebook-overview-ink" key={index} d={`M${map.offsetX+line.x*map.scale},${map.offsetY+line.y*map.scale}h${line.width*map.scale}`}/>)}{rectangles.map(shape=><rect className="notebook-overview-shape" key={shape.id} x={map.offsetX+(geometry.bodyX+storedXToPaperX(shape.x,geometry.bodyWidth))*map.scale} y={map.offsetY+(geometry.bodyY+shape.row*ROW_HEIGHT)*map.scale} width={storedXToPaperX(shape.width,geometry.bodyWidth)*map.scale} height={shape.heightRows*ROW_HEIGHT*map.scale}/>)}<rect className="notebook-overview-viewport" {...map.viewport}/></svg>
      </button>
      <div className="notebook-zoom" role="group" aria-label="Page zoom"><button type="button" aria-label="Zoom out" disabled={zoom<=.5} onClick={()=>changeZoom(zoom-.1)}><Minus size={17}/></button><output className="notebook-zoom-value" aria-label="Zoom level">{Math.round(zoom*100)}%</output><button type="button" aria-label="Zoom in" disabled={zoom>=2} onClick={()=>changeZoom(zoom+.1)}><Plus size={17}/></button></div>
    </div>
  </div>;
}
