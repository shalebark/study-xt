"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Pencil, PenLine, RotateCcw, Trash2, X } from "lucide-react";

interface Point { x:number; y:number; pressure:number }
interface Stroke { points:Point[]; tool:"pen"|"pencil" }
export interface InkResult { src:string; strokes:Stroke[] }

export default function InkPad({onClose,onInsert}:{onClose:()=>void;onInsert:(ink:InkResult)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const strokes=useRef<Stroke[]>([]);
  const activePointer=useRef<number|null>(null);
  const [count,setCount]=useState(0);
  const [tool,setTool]=useState<"pen"|"pencil">("pen");
  const paint=useCallback(()=>{
    const el=canvas.current; if(!el)return;
    const ctx=el.getContext("2d");if(!ctx)return;
    const {width,height}=el.getBoundingClientRect();
    const scale=window.devicePixelRatio||1;
    if(el.width!==Math.round(width*scale)||el.height!==Math.round(height*scale)){el.width=Math.round(width*scale);el.height=Math.round(height*scale);}
    ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,width,height);
    ctx.lineCap="round";ctx.lineJoin="round";
    for(const stroke of strokes.current){
      ctx.strokeStyle=stroke.tool==="pen"?"#35413f":"#6f7168";
      ctx.fillStyle=ctx.strokeStyle;
      const points=stroke.points;
      if(points.length===1){ctx.beginPath();ctx.arc(points[0].x*width,points[0].y*height,1.2,0,Math.PI*2);ctx.fill();}
      for(let i=1;i<points.length;i++){
        ctx.lineWidth=(stroke.tool==="pen"?2.2:1.5)*(0.6+points[i].pressure*0.8);
        ctx.beginPath();ctx.moveTo(points[i-1].x*width,points[i-1].y*height);ctx.lineTo(points[i].x*width,points[i].y*height);ctx.stroke();
      }
    }
  },[]);
  useEffect(()=>{
    const el=dialog.current;el?.showModal();
    const resize=new ResizeObserver(paint);if(canvas.current)resize.observe(canvas.current);
    return()=>resize.disconnect();
  },[paint]);
  function point(event:React.PointerEvent<HTMLCanvasElement>):Point{
    const bounds=event.currentTarget.getBoundingClientRect();return{x:(event.clientX-bounds.left)/bounds.width,y:(event.clientY-bounds.top)/bounds.height,pressure:event.pressure||0.5};
  }
  function continueStroke(event:React.PointerEvent<HTMLCanvasElement>){
    if(activePointer.current!==event.pointerId)return;event.preventDefault();
    const stroke=strokes.current.at(-1);const el=canvas.current;if(!stroke||!el)return;
    const previous=stroke.points.at(-1)!;const next=point(event);stroke.points.push(next);
    const ctx=el.getContext("2d");if(!ctx)return;
    const {width,height}=el.getBoundingClientRect();ctx.strokeStyle=stroke.tool==="pen"?"#35413f":"#6f7168";ctx.lineCap="round";ctx.lineJoin="round";
    ctx.lineWidth=(stroke.tool==="pen"?2.2:1.5)*(0.6+next.pressure*0.8);
    ctx.beginPath();ctx.moveTo(previous.x*width,previous.y*height);ctx.lineTo(next.x*width,next.y*height);ctx.stroke();
  }
  return <dialog ref={dialog} className="notebook-dialog ink-dialog" onCancel={onClose} aria-labelledby="ink-title" onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div className="dialog-heading"><div><span className="eyebrow">A little room for ink</span><h2 id="ink-title">Write by hand</h2></div><button className="icon-button" onClick={onClose} aria-label="Close handwriting pad"><X size={20}/></button></div>
    <p className="dialog-intro">Use a pen, your finger, or a mouse. Your handwriting stays just as you draw it.</p>
    <div className="ink-tools"><div className="segmented-control"><button aria-pressed={tool==="pen"} onClick={()=>setTool("pen")}><PenLine size={16}/>Pen</button><button aria-pressed={tool==="pencil"} onClick={()=>setTool("pencil")}><Pencil size={16}/>Pencil</button></div><div className="inline-actions"><button className="icon-button" aria-label="Undo last stroke" title="Undo last stroke" disabled={!count} onClick={()=>{strokes.current.pop();setCount(strokes.current.length);paint();}}><RotateCcw size={17}/></button><button className="icon-button" aria-label="Clear handwriting" title="Clear handwriting" disabled={!count} onClick={()=>{strokes.current=[];setCount(0);paint();}}><Trash2 size={17}/></button></div></div>
    <div className="ink-paper"><canvas ref={canvas} aria-label="Handwriting area" onPointerDown={e=>{if(activePointer.current!==null||(e.button!==0&&e.pointerType==="mouse"))return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);activePointer.current=e.pointerId;strokes.current.push({tool,points:[point(e)]});setCount(strokes.current.length);paint();}} onPointerMove={continueStroke} onPointerUp={e=>{if(activePointer.current===e.pointerId)activePointer.current=null;}} onPointerCancel={e=>{if(activePointer.current===e.pointerId)activePointer.current=null;}}/></div>
    <div className="dialog-footer"><span className="subtle">Inserted as an ink block on your page</span><button className="primary-button" disabled={!count} onClick={()=>{if(canvas.current&&count)onInsert({src:canvas.current.toDataURL("image/png"),strokes:strokes.current});}}><Check size={16}/>Insert handwriting</button></div>
  </dialog>;
}
