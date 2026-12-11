"use client";

import { useEffect, useId, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { graphiteGrain, pencilStroke } from '../lib/pencil-strokes.ts';

const grain = graphiteGrain();
type Stroke = { color:string; x: number; y: number; width: number; seed: number; teacher: boolean; strike: boolean };
type Swipe = { x:number; y:number; width:number; height:number; color:string; seed:number; angle:number };
type Drawing = { strokes: Stroke[]; swipes: Swipe[] };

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
    const root = editor.view.dom.closest<HTMLElement>('.page-editor');
    if (!paper || !root) return;
    let frame = 0, disposed = false;
    const measure = () => {
      if (disposed || editor.isDestroyed) return;
      try {
        const origin = root.getBoundingClientRect();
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
            if (rect.width < 1) continue;
            const x = rect.left - origin.left;
            const y = (strike ? rect.top + rect.height * .55 : rect.bottom - (title ? 5.25 : 3.5)) - origin.top;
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
            if (rect.width < 1) continue;
            const seed = index % 6;
            const angle = 1 + (seed * .4) * Math.min(1, 210 / rect.width);
            swipes.push({ x:rect.left - origin.left, y:rect.top - origin.top + rect.height * .075, width:rect.width, height:rect.height * .85, color, seed, angle });
          }
        });
        setDrawing({ strokes, swipes });
        paper.classList.add('has-graphite-strokes');
      } catch { paper.classList.remove('has-graphite-strokes'); setDrawing(null); }
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const transaction = ({ transaction }: { transaction: { docChanged: boolean } }) => { if (transaction.docChanged) schedule(); };
    const resize = new ResizeObserver(schedule);
    resize.observe(paper); resize.observe(root);
    const title = paper.querySelector('.title-pencil-mark');
    if (title) resize.observe(title);
    const mutations = new MutationObserver(schedule);
    if (title) mutations.observe(title, { subtree:true, childList:true, characterData:true });
    editor.on('transaction', transaction);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    document.fonts.addEventListener('loadingdone', schedule);
    void document.fonts.ready.then(() => { if (!disposed) schedule(); });
    schedule();
    return () => {
      disposed = true; cancelAnimationFrame(frame); resize.disconnect(); mutations.disconnect();
      editor.off('transaction', transaction);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      document.fonts.removeEventListener('loadingdone', schedule);
      paper.classList.remove('has-graphite-strokes');
    };
  }, [editor]);
  if (!drawing) return null;
  return <><svg className="highlighter-swipe-layer" aria-hidden="true" focusable="false">
    <defs>
      {drawing.swipes.map((swipe, index) => {
        const stop = Math.min(.3, 21 / swipe.width);
        const dark = (pressure:number) => `color-mix(in srgb, ${swipe.color}, black ${pressure}%)`;
        return <linearGradient key={index} id={`${id}-highlight-${index}`}>
          <stop stopColor={dark([11,17,9,14,8,18][swipe.seed])} />
          <stop offset={stop} stopColor={swipe.color} />
          <stop offset={1-stop} stopColor={swipe.color} />
          <stop offset="1" stopColor={dark([17,10,16,9,13,12][swipe.seed])} />
        </linearGradient>;
      })}
    </defs>
    <g>
      {drawing.swipes.map((swipe,index) => {
        const cap = Math.min([7,12.25,8.75,14,5.25,15.75][swipe.seed],swipe.width*.3);
        const points = `${cap},0 ${swipe.width},0 ${swipe.width-cap},${swipe.height} 0,${swipe.height}`;
        return <g key={index} transform={`translate(${swipe.x} ${swipe.y})`}><polygon data-highlighter-angle={swipe.angle} points={points} transform={`rotate(${-swipe.angle} ${swipe.width/2} ${swipe.height/2})`} fill={`url(#${id}-highlight-${index})`} /></g>;
      })}
    </g>
  </svg><svg className="pencil-stroke-layer" aria-hidden="true" focusable="false">
    <defs>
      <pattern id={`${id}-grain`} width="56" height="56" patternUnits="userSpaceOnUse">
        <rect width="56" height="56" fill="white" opacity=".18" />
        {grain.map((dot, i) => <circle key={i} cx={dot.x} cy={dot.y} r={dot.radius} fill="white" opacity={dot.opacity} />)}
      </pattern>
      <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x="-7" y="-10.5" width="100%" height="21"><rect x="-7" y="-10.5" width="100%" height="21" fill={`url(#${id}-grain)`} /></mask>
      <mask id={`${id}-strike-mask`} maskUnits="userSpaceOnUse" x="-7" y="-10.5" width="100%" height="21"><rect x="-7" y="-10.5" width="100%" height="21" fill="white" opacity=".72"/><rect x="-7" y="-10.5" width="100%" height="21" fill={`url(#${id}-grain)`} opacity=".2"/></mask>
    </defs>
    <g>
      {drawing.strokes.map((stroke, index) => <g key={index} transform={`translate(${stroke.x} ${stroke.y})`}><path mask={`url(#${id}-${stroke.strike ? 'strike-mask' : 'mask'})`} data-pencil-kind={stroke.teacher ? 'teacher' : stroke.strike ? 'strike' : 'graphite'} d={pencilStroke(stroke.width, stroke.seed)} fill="none" stroke={stroke.color} strokeWidth={stroke.strike ? (stroke.width < 78.75 ? 1.3125 : 1.75) : (stroke.width < 78.75 ? 1.575 : 2.45)} strokeLinecap="round" strokeLinejoin="round" /></g>)}
    </g>
  </svg></>;
}
