'use client';
import { Node, mergeAttributes } from '@tiptap/core';
export const CanvasDocument = Node.create({name:'doc',topNode:true,content:'canvasRegion+'});
export const CanvasRegion = Node.create({
 name:'canvasRegion',group:'block',content:'block+',defining:true,isolating:true,
 addAttributes(){return {id:{default:null,rendered:false},x:{default:0,rendered:false},row:{default:0,rendered:false},width:{default:940,rendered:false}};},
 addGlobalAttributes(){return [{types:['doc'],attributes:{canvas:{default:null,rendered:false}}}];},
 // Layout is loaded from validated JSON. Pasted HTML contributes prose only.
 parseHTML(){return [];},
 renderHTML({node,HTMLAttributes}){const {id,x,row,width}=node.attrs;return ['div',mergeAttributes(HTMLAttributes,{class:'canvas-region','data-canvas-region':id,'data-x':x,'data-row':row,'data-width':width,style:`left:${x}px;top:${row*30}px;width:${width}px`}),0];},
});
