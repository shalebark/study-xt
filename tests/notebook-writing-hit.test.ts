import assert from 'node:assert/strict';
import test from 'node:test';
import { getSchema, type Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { NotebookDocument, NotebookFlow, CanvasRegion } from '../components/canvas-region.ts';
import { notebookWritingContinuationHit } from '../lib/notebook-writing-hit.ts';

// These layout fixtures supply browser Range rectangles to the public helper.
// ProseMirror documents and UTF-16 positions use the real application schema.
type Box = {left:number;right:number;top:number;bottom:number;width:number;height:number};
const box=(left:number,top:number,width:number,height:number):Box=>({left,top,width,height,right:left+width,bottom:top+height});
interface Run {text?:string;br?:boolean;x?:number;y?:number;wrap?:number;glyphHeight?:number;glyphTop?:number;excluded?:boolean;hidden?:boolean}
interface Paragraph {top:number;runs:Run[]}
interface Region {paragraphs:Paragraph[]}
class LayoutElement {
  kind:string; ownerDocument:LayoutDocument; parentElement:LayoutElement|null; children:LayoutElement[]=[]; texts:LayoutText[]=[];
  bounds:Box=box(0,0,500,30); excluded=false; hidden=false;
  constructor(kind:string,owner:LayoutDocument,parent:LayoutElement|null=null){this.kind=kind;this.ownerDocument=owner;this.parentElement=parent;parent?.children.push(this);}
  closest(selector:string):LayoutElement|null{
    if(selector==='[data-canvas-zoom]')return this.ownerDocument.world;
    for(let element:LayoutElement|null=this;element;element=element.parentElement){
      if(selector==='p,h1,h2,h3,pre'&&element.kind==='block')return element;
      if(selector.includes('[contenteditable="false"]')&&element.excluded)return element;
    }
    return null;
  }
  contains(target:unknown):boolean{for(let element=target as LayoutElement|null;element;element=element.parentElement)if(element===this)return true;return false;}
  getAttribute(name:string){return name==='data-canvas-zoom'?String(this.ownerDocument.zoom):null;}
  getBoundingClientRect(){return this.bounds;}
  querySelectorAll(selector:string){assert.equal(selector,'.notebook-flow,.canvas-region');return this.children.filter(child=>child.kind==='region');}
}
interface LayoutText {nodeType:3;textContent:string;parentElement:LayoutElement;rects:Box[];position:number}
class LayoutRange {
  node:LayoutText|null=null;from=0;to=0;
  selectNodeContents(node:LayoutText){this.node=node;this.from=0;this.to=node.textContent.length;}
  setStart(node:LayoutText,offset:number){this.node=node;this.from=offset;}
  setEnd(node:LayoutText,offset:number){this.node=node;this.to=offset;}
  getClientRects():Box[]{
    const result:Box[]=[];
    for(const rect of this.node?.rects.slice(this.from,this.to)??[]){
      const previous=result.at(-1);
      if(previous&&previous.top===rect.top&&previous.bottom===rect.bottom&&rect.left<=previous.right){
        result[result.length-1]=box(previous.left,previous.top,Math.max(previous.right,rect.right)-previous.left,previous.height);
      }else result.push({...rect});
    }
    return result;
  }
}
class LayoutDocument {
  zoom:number;world:LayoutElement;root:LayoutElement;
  defaultView={getComputedStyle:(element:LayoutElement)=>({fontSize:'16px',lineHeight:'30px',visibility:element.hidden?'hidden':'visible'})};
  constructor(zoom:number){this.zoom=zoom;this.world=new LayoutElement('world',this);this.root=new LayoutElement('root',this,this.world);}
  createRange(){return new LayoutRange();}
  createTreeWalker(region:LayoutElement){
    const texts:LayoutText[]=[];
    const walk=(element:LayoutElement)=>{texts.push(...element.texts);element.children.forEach(walk);};walk(region);
    let index=0;return {nextNode:()=>texts[index++]??null};
  }
}

const schema=getSchema([StarterKit.configure({document:false,trailingNode:false}),NotebookDocument,NotebookFlow,CanvasRegion]);
function layout(definitions:Region[],zoom=1){
  const owner=new LayoutDocument(zoom),regions:LayoutElement[]=[];
  const origin={x:100,y:200};
  const content=definitions.map((region,index)=>({type:index?'canvasRegion':'notebookFlow',...(index?{attrs:{id:`00000000-0000-4000-8000-${String(index).padStart(12,'0')}`,x:0,row:0,width:940}}:{}),content:region.paragraphs.map(paragraph=>({type:'paragraph',content:paragraph.runs.flatMap(run=>run.excluded?[]:run.br?[{type:'hardBreak'}]:run.text?[{type:'text',text:run.text}]:[])}))}));
  const doc=schema.nodeFromJSON({type:'doc',content});
  let regionPosition=0;
  definitions.forEach((definition,index)=>{
    const region=new LayoutElement('region',owner,owner.root);regions.push(region);
    let blockPosition=regionPosition+1;
    definition.paragraphs.forEach((paragraph,blockIndex)=>{
      const block=new LayoutElement('block',owner,region);block.bounds=box(origin.x,origin.y+paragraph.top*zoom,500*zoom,300*zoom);
      let position=blockPosition+1;
      paragraph.runs.forEach(run=>{
        if(run.br){position++;return;}
        const text=run.text??'';
        const inline=new LayoutElement('inline',owner,block);inline.excluded=!!run.excluded;inline.hidden=!!run.hidden;
        const rects:Box[]=[];let column=0,row=0;
        for(const character of text){
          if(character==='\n'){
            const rect=box(origin.x+((run.x??0)+column*10)*zoom,origin.y+(paragraph.top+(run.y??0)+row*30+(run.glyphTop??6))*zoom,0,18*zoom);
            rects.push(rect);column=0;row++;continue;
          }
          if(run.wrap&&column>=run.wrap){column=0;row++;}
          const rect=box(origin.x+((run.x??0)+column*10)*zoom,origin.y+(paragraph.top+(run.y??0)+row*30+(run.glyphTop??6))*zoom,10*zoom,(run.glyphHeight??18)*zoom);
          for(let unit=0;unit<character.length;unit++)rects.push(rect);
          column++;
        }
        inline.texts.push({nodeType:3,textContent:text,parentElement:inline,rects,position:run.excluded?-1:position});
        if(!run.excluded)position+=text.length;
      });
      blockPosition+=doc.child(index).child(blockIndex).nodeSize;
    });
    regionPosition+=doc.child(index).nodeSize;
  });
  const view={dom:owner.root,composing:false,posAtDOM:(node:LayoutText,offset:number)=>{
    assert.ok(node.position>=0,'controls must never be mapped into learner writing');return node.position+offset;
  }};
  const editor={isDestroyed:false,state:{doc},view} as unknown as Editor;
  const hit=(x:number,y:number,preferred:number|null=null)=>notebookWritingContinuationHit(editor,origin.x+x*zoom,origin.y+y*zoom,preferred===null?null:regions[preferred] as unknown as HTMLElement);
  return {editor,regions,doc,hit,setComposing:(value:boolean)=>{view.composing=value;}};
}

test('right-side whitespace continues the visual row while lower blank rows stay available',()=>{
  const f=layout([{paragraphs:[{top:0,runs:[{text:'hello',x:20}]}]}]);
  const before=JSON.stringify(f.doc.toJSON());
  assert.equal(f.hit(90,15)?.position,7);
  assert.equal(f.hit(90,15)?.region,f.regions[0]);
  assert.equal(f.hit(200,15),null,'farther same-row blank paper remains available for a section');
  assert.equal(f.hit(40,15),null,'inside ink is the native hit path');
  assert.equal(f.hit(200,30),null,'the next ruled row is not part of this line');
  assert.equal(f.hit(200,200),null,'primary min-height must not absorb blank rows');
  assert.equal(JSON.stringify(f.doc.toJSON()),before);
});

test('soft-wrapped text has an independent ProseMirror endpoint on each visual row',()=>{
  const f=layout([{paragraphs:[{top:0,runs:[{text:'abcdEFGH',x:20,wrap:4}]}]}]);
  assert.equal(f.hit(80,15)?.position,6);
  assert.equal(f.hit(80,45)?.position,10);
  assert.equal(f.hit(200,75),null);
});

test('hardBreak lines continue before their separator rather than at the paragraph end',()=>{
  const f=layout([{paragraphs:[{top:0,runs:[{text:'one',x:20},{br:true},{text:'two',x:20,y:30}]}]}]);
  assert.equal(f.hit(70,15)?.position,5);
  assert.equal(f.hit(70,45)?.position,9);
});

test('mixed font runs form one complete row rather than treating an earlier fragment as its end',()=>{
  const f=layout([{paragraphs:[{top:0,runs:[{text:'ab',x:10},{text:'CD',x:30,glyphHeight:28,glyphTop:1}]}]}]);
  assert.equal(f.hit(70,15)?.position,6);
  assert.equal(f.hit(35,15),null,'later ink on the same row cannot be ignored');
  assert.equal(f.hit(200,15,0),null,'preferred mixed-style rows cannot claim distant blank paper');
});

test('zoom changes client bands once while preserving wrapped Unicode caret offsets',()=>{
  for(const zoom of [.5,1,1.75,2]){
    const f=layout([{paragraphs:[{top:0,runs:[{text:'日本語😀xyz',x:20,wrap:3}]}]}],zoom);
    assert.equal(f.hit(70,15)?.position,5);
    assert.equal(f.hit(70,45)?.position,9,'endpoint must include both UTF-16 units of emoji');
    assert.equal(f.hit(70,75)?.position,10);
    assert.equal(f.hit(200,105),null);
  }
});

test('an empty primary flow never overrides an occupied floating row',()=>{
  const f=layout([{paragraphs:[{top:0,runs:[]}]},{paragraphs:[{top:60,runs:[{text:'float',x:80}]}]}]);
  const hit=f.hit(150,75,0);
  assert.equal(hit?.region,f.regions[1]);
  assert.equal(hit?.position,f.doc.firstChild!.nodeSize+2+5);
  assert.equal(f.hit(200,105,0),null);
  assert.equal(f.hit(200,75,1),null,'a preferred floating region cannot absorb distant same-row clicks');
});

test('overlapping rows prefer the explicit floating region, otherwise the nearest left endpoint',()=>{
  const f=layout([{paragraphs:[{top:60,runs:[{text:'main',x:70}]}]},{paragraphs:[{top:60,runs:[{text:'float',x:80}]}]}]);
  assert.equal(f.hit(150,75)?.region,f.regions[1]);
  assert.equal(f.hit(150,75,1)?.region,f.regions[1]);
  assert.equal(f.hit(150,75,0)?.region,f.regions[0]);
  assert.equal(f.hit(120,75)?.region,f.regions[0],'a line ending to the right is not a continuation candidate');
  assert.equal(f.hit(200,75,1),null);
});

test('the 48 world-pixel continuation band scales once and never expands for a preferred region',()=>{
  for(const zoom of [.5,1,1.75,2]){
    const f=layout([{paragraphs:[{top:0,runs:[{text:'hello',x:20}]}]}],zoom);
    assert.equal(f.hit(118,15)?.position,7,'the 48px boundary continues the original row');
    assert.equal(f.hit(119,15),null,'one world pixel beyond the band allows new placement');
    assert.equal(f.hit(119,15,0),null,'preferred-region priority cannot bypass the distance limit');
  }
});

test('teacher controls and hidden content cannot create continuation targets',()=>{
  const f=layout([{paragraphs:[{top:0,runs:[{text:'main',x:10},{text:'teacher label',x:10,y:30,excluded:true},{text:'hidden',x:10,y:60,hidden:true}]}]}]);
  assert.equal(f.hit(70,15)?.position,6);
  assert.equal(f.hit(200,45),null);
  assert.equal(f.hit(200,75),null);
});

test('continuation is inactive during composition or invalid pointer coordinates',()=>{
  const f=layout([{paragraphs:[{top:0,runs:[{text:'main',x:10}]}]}]);
  f.setComposing(true);
  assert.equal(f.hit(200,15),null);
  f.setComposing(false);
  assert.equal(notebookWritingContinuationHit(f.editor,NaN,200,null),null);
  assert.equal(notebookWritingContinuationHit(f.editor,200,Infinity,null),null);
});
