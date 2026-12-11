"use client";

import { useEffect, useId, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { graphiteGrain, pencilStroke } from '../lib/pencil-strokes.ts';

const grain = graphiteGrain();
type Stroke = { color:string; x: number; y: number; width: number; seed: number; teacher: boolean; strike: boolean };
type Swipe = { x:number; y:number; width:number; height:number; color:string; seed:number; angle:number };
type Drawing = { strokes: Stroke[]; swipes: Swipe[]; clip: { x: number; y: number; width: number; height: number } };

// Text ranges follow the actual font of nested runs, unlike an outer inline mark.
function textRects(element: HTMLElement): DOMRect[] {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const rectangles: DOMRect[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const range = document.createRange();
    range.selectNodeContents(node);
    rectangles.push(...Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0));
  }
  rectangles.sort((a, b) => a.top - b.top || a.left - b.left);
  const merged: DOMRect[] = [];
  for (const rect of rectangles) {
    const previous = merged[merged.length - 1];
    if (previous && Math.abs(previous.top - rect.top) < .5 && Math.abs(previous.bottom - rect.bottom) < .5 && rect.left <= previous.right + 1) {
      merged[merged.length - 1] = new DOMRect(previous.left, previous.top, Math.max(previous.right, rect.right) - previous.left, previous.height);
    } else merged.push(rect);
  }
  return merged;
}

export default function PencilStrokeLayer({ editor }: { editor: Editor | null }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  useEffect(() => {
    if (!editor) return;
    const paper = editor.view.dom.closest<HTMLElement>('.notebook-paper');
    const scroll = paper?.closest<HTMLElement>('.writing-scroll');
    if (!paper || !scroll) return;
    let frame = 0, disposed = false;
    const measure = () => {
      if (disposed || editor.isDestroyed) return;
      try {
        const bounds = scroll.getBoundingClientRect();
        const clip = { x: Math.max(0, bounds.left), y: Math.max(0, bounds.top), width: Math.min(window.innerWidth, bounds.right) - Math.max(0, bounds.left), height: Math.min(window.innerHeight, bounds.bottom) - Math.max(0, bounds.top) };
        const strokes: Stroke[] = [];
        const seen = new Set<string>();
        const elements = paper.querySelectorAll<HTMLElement>('.title-pencil-mark,.tiptap u,.tiptap a,.tiptap s,.tiptap del,.tiptap .correction-original');
        elements.forEach((element, index) => {
          const title = element.classList.contains('title-pencil-mark');
          const teacher = element.classList.contains('correction-original');
          const strike = teacher || element.matches('s,del');
          if (!teacher && strike && element.parentElement?.closest('.correction-original,s,del')) return;
          if (!strike && !title && element.parentElement?.closest('u,a')) return;
          if (!element.textContent?.trim() || getComputedStyle(element).display === 'none') return;
          for (const rect of title ? element.getClientRects() : textRects(element)) {
            if (rect.width < 1 || rect.bottom < clip.y || rect.top > clip.y + clip.height) continue;
            const x = rect.left;
            const y = strike ? rect.top + rect.height * .55 : rect.bottom - (title ? 3 : 2);
            const key = `${strike}:${teacher}:${x}:${y}:${rect.width}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const explicitColor = element.getAttribute('data-pencil-color');
            const color = teacher ? '#9f2923' : explicitColor && /^#[0-9a-f]{6}$/i.test(explicitColor) ? explicitColor : strike ? '#26231f' : '#625f54';
            strokes.push({ color, x, y, width: rect.width, seed: index, teacher, strike });
          }
        });
        const swipes: Swipe[] = [];
        paper.querySelectorAll<HTMLElement>('.tiptap mark').forEach((element, index) => {
          const color = element.style.backgroundColor;
          if (!color) return;
          for (const rect of textRects(element)) {
            if (rect.width < 1 || rect.bottom < clip.y || rect.top > clip.y + clip.height) continue;
            const seed = index % 6;
            const angle = 1 + (seed * .4) * Math.min(1, 120 / rect.width);
            swipes.push({ x:rect.left, y:rect.top + rect.height * .075, width:rect.width, height:rect.height * .85, color, seed, angle });
          }
        });
        setDrawing({ strokes, swipes, clip });
        paper.classList.add('has-graphite-strokes');
      } catch { paper.classList.remove('has-graphite-strokes'); setDrawing(null); }
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const transaction = ({ transaction }: { transaction: { docChanged: boolean } }) => { if (transaction.docChanged) schedule(); };
    const resize = new ResizeObserver(schedule);
    resize.observe(paper); resize.observe(scroll);
    const title = paper.querySelector('.title-pencil-mark');
    if (title) resize.observe(title);
    const mutations = new MutationObserver(schedule);
    if (title) mutations.observe(title, { subtree:true, childList:true, characterData:true });
    editor.on('transaction', transaction);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    document.fonts.addEventListener('loadingdone', schedule);
    void document.fonts.ready.then(() => { if (!disposed) schedule(); });
    schedule();
    return () => {
      disposed = true; cancelAnimationFrame(frame); resize.disconnect(); mutations.disconnect();
      editor.off('transaction', transaction);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
      document.fonts.removeEventListener('loadingdone', schedule);
      paper.classList.remove('has-graphite-strokes');
    };
  }, [editor]);
  if (!drawing) return null;
  return <><svg className="highlighter-swipe-layer" aria-hidden="true" focusable="false">
    <defs>
      <clipPath id={`${id}-highlight-clip`}><rect {...drawing.clip} /></clipPath>
      {drawing.swipes.map((swipe, index) => {
        const stop = Math.min(.3, 12 / swipe.width);
        const dark = (pressure:number) => `color-mix(in srgb, ${swipe.color}, black ${pressure}%)`;
        return <linearGradient key={index} id={`${id}-highlight-${index}`}>
          <stop stopColor={dark([11,17,9,14,8,18][swipe.seed])} />
          <stop offset={stop} stopColor={swipe.color} />
          <stop offset={1-stop} stopColor={swipe.color} />
          <stop offset="1" stopColor={dark([17,10,16,9,13,12][swipe.seed])} />
        </linearGradient>;
      })}
    </defs>
    <g clipPath={`url(#${id}-highlight-clip)`}>
      {drawing.swipes.map((swipe,index) => {
        const cap = Math.min([4,7,5,8,3,9][swipe.seed],swipe.width*.3);
        const points = `${cap},0 ${swipe.width},0 ${swipe.width-cap},${swipe.height} 0,${swipe.height}`;
        return <g key={index} transform={`translate(${swipe.x} ${swipe.y})`}><polygon data-highlighter-angle={swipe.angle} points={points} transform={`rotate(${-swipe.angle} ${swipe.width/2} ${swipe.height/2})`} fill={`url(#${id}-highlight-${index})`} /></g>;
      })}
    </g>
  </svg><svg className="pencil-stroke-layer" aria-hidden="true" focusable="false">
    <defs>
      <pattern id={`${id}-grain`} width="32" height="32" patternUnits="userSpaceOnUse">
        <rect width="32" height="32" fill="white" opacity=".18" />
        {grain.map((dot, i) => <circle key={i} cx={dot.x} cy={dot.y} r={dot.radius} fill="white" opacity={dot.opacity} />)}
      </pattern>
      <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x="-4" y="-6" width="100%" height="12"><rect x="-4" y="-6" width="100%" height="12" fill={`url(#${id}-grain)`} /></mask>
      <mask id={`${id}-strike-mask`} maskUnits="userSpaceOnUse" x="-4" y="-6" width="100%" height="12"><rect x="-4" y="-6" width="100%" height="12" fill="white" opacity=".72"/><rect x="-4" y="-6" width="100%" height="12" fill={`url(#${id}-grain)`} opacity=".2"/></mask>
      <clipPath id={`${id}-clip`}><rect {...drawing.clip} /></clipPath>
    </defs>
    <g clipPath={`url(#${id}-clip)`}>
      {drawing.strokes.map((stroke, index) => <g key={index} transform={`translate(${stroke.x} ${stroke.y})`}><path mask={`url(#${id}-${stroke.strike ? 'strike-mask' : 'mask'})`} data-pencil-kind={stroke.teacher ? 'teacher' : stroke.strike ? 'strike' : 'graphite'} d={pencilStroke(stroke.width, stroke.seed)} fill="none" stroke={stroke.color} strokeWidth={stroke.strike ? (stroke.width < 45 ? .75 : 1) : (stroke.width < 45 ? .9 : 1.4)} strokeLinecap="round" strokeLinejoin="round" /></g>)}
    </g>
  </svg></>;
}
