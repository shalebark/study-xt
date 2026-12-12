'use client';
import { Node, mergeAttributes } from '@tiptap/core';
import { Plugin, type Transaction } from '@tiptap/pm/state';

/** PM fills a required empty region after native whole-document edits. */
export function canvasRegionIdentityPlugin() {
 return new Plugin({
  appendTransaction(transactions,_previous,state) {
   if(!['canvasRegion+','notebookFlow canvasRegion*'].includes(state.schema.topNodeType.spec.content??'')||!transactions.some(tr=>tr.docChanged))return null;
   const ids=new Set<string>();
   let tr:Transaction|null=null;
   state.doc.forEach((node,pos)=>{
    if(node.type.name!=='canvasRegion')return;
    let id=node.attrs.id;
    if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)||ids.has(id.toLowerCase())) {
     do{id=crypto.randomUUID();}while(ids.has(id.toLowerCase()));
     tr??=state.tr;
     tr.setNodeMarkup(pos,undefined,{...node.attrs,id},node.marks);
    }
    ids.add(id.toLowerCase());
   });
   // An appended transaction joins the initiating history event. In particular,
   // redo restores the generated identity instead of generating another one.
   return tr;
  },
 });
}

export const CanvasDocument = Node.create({name:'doc',topNode:true,content:'canvasRegion+'});
export const NotebookDocument = Node.create({name:'doc',topNode:true,content:'notebookFlow canvasRegion*'});
export const NotebookFlow = Node.create({
 name:'notebookFlow',content:'block+',defining:true,isolating:true,selectable:false,
 addAttributes(){return {x:{default:0,rendered:false},row:{default:0,rendered:false},width:{default:940,rendered:false}};},
 parseHTML(){return [];},
 renderHTML({node,HTMLAttributes}){const {x,row,width}=node.attrs;return ['div',mergeAttributes(HTMLAttributes,{class:'notebook-flow','data-notebook-flow':'true','data-x':x,'data-row':row,'data-width':width,style:`position:relative;left:calc(${x} * var(--notebook-region-unit,1px));top:${row*30}px;width:calc(${width} * var(--notebook-region-unit,1px))`}),0];},
});
export const CanvasRegion = Node.create({
 name:'canvasRegion',content:'block+',defining:true,isolating:true,
 addAttributes(){return {id:{default:null,rendered:false},x:{default:0,rendered:false},row:{default:0,rendered:false},width:{default:940,rendered:false}};},
 addGlobalAttributes(){return [{types:['doc'],attributes:{canvas:{default:null,rendered:false}}}];},
 addProseMirrorPlugins(){return [canvasRegionIdentityPlugin()];},
 // Layout is loaded from validated JSON. Pasted HTML contributes prose only.
 parseHTML(){return [];},
 renderHTML({node,HTMLAttributes}){const {id,x,row,width}=node.attrs;return ['div',mergeAttributes(HTMLAttributes,{class:'canvas-region','data-canvas-region':id,'data-x':x,'data-row':row,'data-width':width,style:`--notebook-region-width:calc(${width} * var(--notebook-region-unit,1px));left:calc(${x} * var(--notebook-region-unit,1px));top:${row*30}px;width:calc(${width} * var(--notebook-region-unit,1px))`}),0];},
});
