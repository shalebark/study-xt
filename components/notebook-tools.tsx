'use client';

import { useEffect, useRef, useState } from 'react';
import { Ellipsis, Hand, Minus, MousePointer2, Move, Plus, Redo2, Square, SquareDashed, Trash2, Type, Undo2, X } from 'lucide-react';
import { ROW_HEIGHT, type CanvasRectangle } from '../lib/canvas.ts';
import { notebookOverviewGeometry, notebookViewport, overviewDragScrollDelta, storedXToPaperX } from '../lib/notebook-navigation.ts';
import type { NotebookDrag } from '../lib/notebook-touch.ts';

const modes = [
  { id:'cursor', label:'Select', key:'1', Icon:MousePointer2, help:'Click to write. Drag writing to move it.' },
  { id:'text', label:'Text', key:'2', Icon:Type, help:'Drag to highlight. Click blank paper for a new area.' },
  { id:'hand', label:'Pan', key:'Space', Icon:Hand, help:'Drag the paper. Hold Space outside writing for temporary pan.' },
  { id:'rectangle', label:'Rectangle', key:'', Icon:Square, help:'Drag across the page to draw a rectangle.' },
] as const;

export type NotebookTool = typeof modes[number]['id'];
type Panel = 'select' | 'more' | 'zoom';
type Controls = {
  tool: NotebookTool;
  choose: (tool: NotebookTool) => void;
  armed: NotebookDrag | null;
  arm: (operation: NotebookDrag | null) => void;
  readOnly: boolean;
  history: { undo: boolean; redo: boolean };
  canDelete: boolean;
  action: (command: 'undo'|'redo'|'delete') => void;
  viewport: React.RefObject<HTMLDivElement | null>;
  view: { left: number; top: number; width: number; height: number };
  paper: { left: number; width: number; height: number };
  geometry: { bodyX: number; bodyY: number; bodyWidth: number; lines: { x:number; y:number; width:number }[] };
  rectangles: CanvasRectangle[];
  zoom: number;
  changeZoom: (value:number) => void;
};

const preview = { width: 95, height: 116 };

export default function NotebookTools({
  tool, choose, armed, arm, readOnly, history, canDelete, action,
  viewport, view, paper, geometry, rectangles, zoom, changeZoom,
}: Controls) {
  const [panel, setPanel] = useState<Panel|null>(null);
  const [phone, setPhone] = useState(false);
  const [touch, setTouch] = useState(false);
  const trigger = useRef<HTMLButtonElement|null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const camera = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer:number; x:number; y:number; left:number; top:number; scaleX:number; scaleY:number }|null>(null);
  const current = modes.find(mode=>mode.id===tool)!;
  const [hint, setHint] = useState(false);
  const lastTool = useRef(tool);
  const compact = !phone && view.width <= 940;
  const visible = notebookViewport({ zoom, scrollLeft:view.left, scrollTop:view.top }, view, {x:paper.left,y:0});
  const map = notebookOverviewGeometry(paper,visible,preview,7);
  const percentage = Math.round(zoom*100)+'%';

  useEffect(()=>{
    const media = window.matchMedia('(max-width: 719px), (max-height: 589px)');
    const coarse = window.matchMedia('(any-pointer: coarse)');
    const resize = () => { setPhone(media.matches); setTouch(coarse.matches); setPanel(null); };
    resize();
    media.addEventListener('change',resize);
    coarse.addEventListener('change',resize);
    return ()=>{media.removeEventListener('change',resize);coarse.removeEventListener('change',resize);};
  },[]);

  // Short feedback for keyboard shortcuts, without a global notification.
  useEffect(()=>{
    if (lastTool.current===tool) return;
    lastTool.current=tool;
    setHint(true);
    const dismiss=()=>setHint(false);
    const timer=window.setTimeout(dismiss,2300);
    document.addEventListener('pointerdown',dismiss);
    return ()=>{ clearTimeout(timer); document.removeEventListener('pointerdown',dismiss); };
  },[tool]);

  useEffect(()=>{
    if (!panel) return;
    const surface = panel==='zoom' ? camera.current : menu.current;
    const outside=(event:Event)=>{
      const target=event.target as Node;
      if (!surface?.contains(target) && !trigger.current?.contains(target)) setPanel(null);
    };
    const escape=(event:KeyboardEvent)=>{
      if (event.key!=='Escape'||event.isComposing||event.keyCode===229) return;
      event.preventDefault();
      event.stopPropagation();
      setPanel(null);
      if(trigger.current?.isConnected)trigger.current.focus({preventScroll:true});
      else requestAnimationFrame(()=>camera.current?.querySelector<HTMLButtonElement>('.tool-percentage')?.focus({preventScroll:true}));
    };
    // Tabbing into an action sheet must work even if its trigger sits last.
    if (panel!=='zoom'||!touch) surface?.querySelector<HTMLButtonElement>('button:enabled')?.focus({preventScroll:true});
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',escape,true);
    };
  },[panel,touch]);

  function toggle(next:Panel, button:HTMLButtonElement) {
    trigger.current=button;
    setPanel(panel===next?null:next);
  }
  function perform(command:'undo'|'redo'|'delete') {
    setPanel(null);
    action(command);
    viewport.current?.focus({preventScroll:true});
  }
  const operations = <>
    <button type="button" onClick={()=>{setPanel(null);arm('move');}}><Move size={18}/>Move area</button>
    <button type="button" onClick={()=>{setPanel(null);arm('box');}}><SquareDashed size={18}/>Box select</button>
  </>;

  return <>
    <div className="notebook-tools" role="toolbar" aria-label="Page tools" aria-orientation={phone?'horizontal':'vertical'}
      onKeyDown={event=>{
        if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
        const previous=phone?'ArrowLeft':'ArrowUp', next=phone?'ArrowRight':'ArrowDown';
        if(![previous,next,'Home','End'].includes(event.key))return;
        const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')).filter(b=>b.offsetWidth);
        const index=buttons.indexOf(event.target as HTMLButtonElement);
        if(index<0)return;
        event.preventDefault();
        const step=event.key===next?1:-1;
        buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+step+buttons.length)%buttons.length].focus({preventScroll:true});
      }}>
      <span className="notebook-tool-name" aria-live="polite">{current.label}</span>
      {modes.filter(mode=>!readOnly || mode.id==='cursor'||mode.id==='hand').map(({id,label,key,Icon,help})=>{
        const selected=tool===id;
        const explain=readOnly && id==='cursor'?'Select and copy text.'
          :touch&&id==='cursor'?'Tap to edit. Swipe to scroll. Tap Select again for move and box selection.'
          :touch&&id==='text'?'Touch and hold to highlight. Tap blank paper for a new area.':help;
        return <button type="button" key={id} aria-label={label} aria-pressed={selected}
          aria-keyshortcuts={key||undefined} aria-description={explain}
          aria-expanded={id==='cursor'&&!readOnly&&selected&&(touch||phone)?panel==='select':undefined}
          onClick={event=>{
            if (id==='cursor' && selected && !readOnly && (phone||touch)) {
              if (armed) {arm(null); return;}
              toggle('select',event.currentTarget);
            } else { setPanel(null); choose(id); }
          }}>
          <Icon size={19}/>{key&&<kbd className="notebook-tool-key" aria-hidden="true">{key==='Space'?'␣':key}</kbd>}
          <span aria-hidden="true" className="notebook-tool-hint" data-visible={selected&&hint&&!panel&&!armed}>
            <strong>{label}{key?' · '+key:''}</strong>{explain}
          </span>
        </button>;
      })}
      {!readOnly && <>
        <hr/>
        <button type="button" className="tool-undo" aria-label="Undo" title="Undo" disabled={!history.undo} onClick={()=>perform('undo')}><Undo2 size={19}/></button>
        <button type="button" className="tool-desktop" aria-label="Redo" title="Redo" disabled={!history.redo} onClick={()=>perform('redo')}><Redo2 size={19}/></button>
        <button type="button" className="tool-desktop" aria-label="Delete selected object" title="Delete selected object" disabled={!canDelete} onClick={()=>perform('delete')}><Trash2 size={19}/></button>
      </>}
      <button type="button" className="tool-mobile tool-percentage" aria-label="Zoom and overview" aria-expanded={panel==='zoom'} onClick={event=>toggle('zoom',event.currentTarget)}>{percentage}</button>
      {!readOnly && <button type="button" className="tool-mobile" aria-label="More page actions" aria-expanded={panel==='more'} onClick={event=>toggle('more',event.currentTarget)}><Ellipsis size={19}/></button>}
    </div>
    {(panel==='select'||panel==='more')&&!readOnly && <div ref={menu} className="notebook-tool-panel" role="group" aria-label={panel==='select'?'Select options':'Page actions'}>
      {panel==='select'&&touch&&<span className="notebook-touch-tip">Tap to write. Swipe to scroll.</span>}
      {operations}
      {panel==='more' && <>
        <hr/>
        <button type="button" disabled={!history.undo} onClick={()=>perform('undo')}><Undo2 size={18}/>Undo</button>
        <button type="button" disabled={!history.redo} onClick={()=>perform('redo')}><Redo2 size={18}/>Redo</button>
        <button type="button" disabled={!canDelete} onClick={()=>perform('delete')}><Trash2 size={18}/>Delete selected object</button>
      </>}
    </div>}
    {armed&&!panel && <div className="notebook-tool-panel is-armed" role="group" aria-label="Active gesture">
      <span role="status">{armed==='move'?'Drag writing or a rectangle to move it':'Drag a box around writing'}</span>
      <button type="button" aria-label="Cancel gesture" onClick={()=>arm(null)}><X size={18}/></button>
    </div>}
    <div ref={camera} className="notebook-navigation" data-expanded={panel==='zoom'} data-compact={compact}>
      {compact && panel!=='zoom' ? <button type="button" className="tool-percentage" aria-label="Zoom and overview" aria-expanded="false" onClick={event=>toggle('zoom',event.currentTarget)}>{percentage}</button> : <>
        <button type="button" className="notebook-overview" aria-label="Page overview; drag to pan" title="Drag to pan or use the arrow keys"
          onPointerDown={event=>{
            const el=viewport.current,button=event.currentTarget;
            if (event.button!==0||!el||drag.current) return;
            event.preventDefault();
            button.setPointerCapture(event.pointerId);
            drag.current={pointer:event.pointerId,x:event.clientX,y:event.clientY,left:el.scrollLeft,top:el.scrollTop,
              scaleX:map.scale*button.clientWidth/preview.width, scaleY:map.scale*button.clientHeight/preview.height};
          }}
          onPointerMove={event=>{
            const g=drag.current,el=viewport.current;
            if (!g||g.pointer!==event.pointerId||!el) return;
            el.scrollLeft=g.left+overviewDragScrollDelta({x:event.clientX-g.x,y:0},g.scaleX,zoom).x;
            el.scrollTop=g.top+overviewDragScrollDelta({x:0,y:event.clientY-g.y},g.scaleY,zoom).y;
          }}
          onLostPointerCapture={event=>{if(drag.current?.pointer===event.pointerId)drag.current=null;}}
          onKeyDown={event=>{
            if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))return;
            event.preventDefault();
            viewport.current?.scrollBy({top:event.key==='ArrowUp'?-120:event.key==='ArrowDown'?120:0,left:event.key==='ArrowLeft'?-120:event.key==='ArrowRight'?120:0});
          }}>
          <svg viewBox="0 0 95 116" preserveAspectRatio="none" aria-hidden="true">
            <rect className="notebook-overview-paper" x={map.offsetX} y={map.offsetY} width={map.width} height={map.height}/>
            {geometry.lines.map((line,index)=><path className="notebook-overview-ink" key={index} d={'M'+(map.offsetX+line.x*map.scale)+' '+(map.offsetY+line.y*map.scale)+'h'+line.width*map.scale}/>)}
            {rectangles.map(shape=><rect className="notebook-overview-shape" key={shape.id} x={map.offsetX+(geometry.bodyX+storedXToPaperX(shape.x,geometry.bodyWidth))*map.scale} y={map.offsetY+(geometry.bodyY+shape.row*ROW_HEIGHT)*map.scale} width={storedXToPaperX(shape.width,geometry.bodyWidth)*map.scale} height={shape.heightRows*ROW_HEIGHT*map.scale}/>)}
            <rect className="notebook-overview-viewport" {...map.viewport}/>
          </svg>
        </button>
        <div className="notebook-zoom" role="group" aria-label="Page zoom">
          <button type="button" aria-label="Zoom out" disabled={zoom<=.5} onClick={()=>changeZoom(Math.round((zoom-.1)*10000)/10000)}><Minus size={16}/></button>
          <button type="button" className="notebook-zoom-value" aria-label={'Reset zoom to 100%, currently '+percentage} title="Reset zoom" onClick={()=>changeZoom(1)}>{percentage}</button>
          <button type="button" aria-label="Zoom in" disabled={zoom>=2} onClick={()=>changeZoom(Math.round((zoom+.1)*10000)/10000)}><Plus size={16}/></button>
        </div>
      </>}
    </div>
  </>;
}
