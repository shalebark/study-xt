import assert from 'node:assert/strict';
import test from 'node:test';
import { getSchema, type Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { NotebookDocument, NotebookFlow, CanvasRegion } from '../components/canvas-region.ts';
import { CorrectionPoint } from '../lib/annotation-editor.ts';
import { blankNotebookLine, hitNotebookRegion, marqueeNotebookRegions, measureNotebookRegions, nearestNotebookLine, positionAtNotebookPoint, wordRangeAtNotebookPoint } from '../lib/notebook-regions.ts';

// Browser layout is deterministic here; PM nodes/positions use the real schema.
type Box={left:number;top:number;right:number;bottom:number;width:number;height:number};
const box=(left:number,top:number,width:number,height:number):Box=>({left,top,width,height,right:left+width,bottom:top+height});
interface Run {text?:string;br?:boolean;point?:boolean;marks?:{type:string}[];wrap?:number;glyphHeight?:number;glyphTop?:number;excluded?:boolean;hidden?:boolean}
interface Paragraph {top?:number;runs:Run[]}
interface Definition {x?:number;row?:number;width?:number;paragraphs:Paragraph[]}
class ElementLayout {
  kind:string;ownerDocument:DocumentLayout;parentElement:ElementLayout|null;children:ElementLayout[]=[];texts:TextLayout[]=[];
  bounds:Box=box(0,0,940,30);excluded=false;hidden=false;
  constructor(kind:string,document:DocumentLayout,parent:ElementLayout|null=null){this.kind=kind;this.ownerDocument=document;this.parentElement=parent;parent?.children.push(this);}
  closest(selector:string):ElementLayout|null{
    if(selector==='[data-canvas-zoom]')return this.ownerDocument.world;
    if(selector.includes('[contenteditable="false"]'))for(let element:ElementLayout|null=this;element;element=element.parentElement)if(element.excluded)return element;
    return null;
  }
  getAttribute(name:string){return name==='data-canvas-zoom'?String(this.ownerDocument.zoom):null;}
  getBoundingClientRect(){return this.bounds;}
}
interface TextLayout {textContent:string;parentElement:ElementLayout;rects:Box[];position:number}
class RangeLayout {
  node:TextLayout|null=null;from=0;to=0;
  selectNodeContents(node:TextLayout){this.node=node;this.from=0;this.to=node.textContent.length;}
  setStart(node:TextLayout,at:number){this.node=node;this.from=at;}
  setEnd(node:TextLayout,at:number){this.node=node;this.to=at;}
  getClientRects(){
    const result:Box[]=[];
    for(const rect of this.node?.rects.slice(this.from,this.to)??[]){
      const previous=result.at(-1);
      if(previous&&previous.top===rect.top&&previous.bottom===rect.bottom&&rect.left<=previous.right)result[result.length-1]=box(previous.left,previous.top,Math.max(previous.right,rect.right)-previous.left,previous.height);
      else result.push({...rect});
    }
    return result;
  }
}
class DocumentLayout {
  zoom:number;world:ElementLayout;root:ElementLayout;
  defaultView={getComputedStyle:(element:ElementLayout)=>({lineHeight:'30px',fontSize:'16px',visibility:element.hidden?'hidden':'visible'})};
  constructor(zoom:number){this.zoom=zoom;this.world=new ElementLayout('world',this);this.root=new ElementLayout('root',this,this.world);}
  createRange(){return new RangeLayout();}
  createTreeWalker(element:ElementLayout){const nodes:TextLayout[]=[];const walk=(el:ElementLayout)=>{nodes.push(...el.texts);el.children.forEach(walk);};walk(element);let index=0;return {nextNode:()=>nodes[index++]??null};}
}
const schema=getSchema([StarterKit.configure({document:false,trailingNode:false}),NotebookDocument,NotebookFlow,CanvasRegion,CorrectionPoint]);
function fixture(definitions:Definition[],zoom=1){
  const origin={x:100,y:200},owner=new DocumentLayout(zoom),nodeDOM=new Map<number,ElementLayout>(),carets=new Map<number,Box>();
  const content=definitions.map((region,index)=>({type:index?'canvasRegion':'notebookFlow',attrs:{x:region.x??0,row:region.row??0,width:region.width??940,...(index?{id:`00000000-0000-4000-8000-${String(index).padStart(12,'0')}`}:{})},content:region.paragraphs.map(paragraph=>({type:'paragraph',content:paragraph.runs.flatMap(run=>run.excluded?[]:run.br?[{type:'hardBreak'}]:run.point?[{type:'correctionPoint',attrs:{reviewId:'fixture',correctionId:'point'}}]:run.text?[{type:'text',text:run.text,marks:run.marks}]:[])}))}));
  const doc=schema.nodeFromJSON({type:'doc',content});
  let regionPos=0;
  definitions.forEach((definition,index)=>{
    const region=new ElementLayout('region',owner,owner.root),regionX=definition.x??0,regionY=(definition.row??0)*30;
    region.bounds=box(origin.x+regionX*zoom,origin.y+regionY*zoom,(definition.width??940)*zoom,500*zoom);nodeDOM.set(regionPos,region);
    let blockPos=regionPos+1;
    definition.paragraphs.forEach((paragraph,paragraphIndex)=>{
      const block=new ElementLayout('block',owner,region),blockY=regionY+(paragraph.top??paragraphIndex*30);
      block.bounds=box(origin.x+regionX*zoom,origin.y+blockY*zoom,region.bounds.width,300*zoom);nodeDOM.set(blockPos,block);
      let position=blockPos+1,line=0,column=0;
      const caret=(x:number,row:number)=>box(origin.x+(regionX+x)*zoom,origin.y+(blockY+row*30+6)*zoom,0,18*zoom);
      carets.set(position,caret(0,0));
      paragraph.runs.forEach(run=>{
        if(run.br){position++;line++;column=0;carets.set(position,caret(0,line));return;}
        if(run.point){position++;carets.set(position,caret(column*10,line));return;}
        const inline=new ElementLayout('inline',owner,block);inline.excluded=!!run.excluded;inline.hidden=!!run.hidden;
        const text=run.text??'',rects:Box[]=[];let units=0;
        for(const character of text){
          if(run.wrap&&column>=run.wrap){column=0;line++;}
          const rect=box(origin.x+(regionX+column*10)*zoom,origin.y+(blockY+line*30+(run.glyphTop??6))*zoom,character==='\n'?0:10*zoom,(run.glyphHeight??18)*zoom);
          if(!run.excluded)carets.set(position+units,caret(column*10,line));
          for(let unit=0;unit<character.length;unit++)rects.push(rect);
          units+=character.length;
          if(character==='\n'){line++;column=0;}else column++;
          if(!run.excluded)carets.set(position+units,caret(column*10,line));
        }
        inline.texts.push({textContent:text,parentElement:inline,rects,position:run.excluded?-1:position});
        if(!run.excluded)position+=text.length;
      });
      blockPos+=doc.child(index).child(paragraphIndex).nodeSize;
    });
    regionPos+=doc.child(index).nodeSize;
  });
  const view={dom:owner.root,composing:false,nodeDOM:(pos:number)=>nodeDOM.get(pos)??null,coordsAtPos:(pos:number)=>{const rect=carets.get(pos);assert.ok(rect,`missing caret ${pos}`);return rect;},posAtDOM:(node:TextLayout,offset:number)=>{assert.ok(node.position>=0);return node.position+offset;}};
  const editor={isDestroyed:false,state:{doc},view} as unknown as Editor;
  const regions=measureNotebookRegions(editor);
  const point=(x:number,y:number)=>({x:origin.x+x*zoom,y:origin.y+y*zoom});
  const rectangle=(left:number,top:number,right:number,bottom:number)=>({left:origin.x+left*zoom,top:origin.y+top*zoom,right:origin.x+right*zoom,bottom:origin.y+bottom*zoom});
  return {editor,doc,regions,point,rectangle,setComposing:(value:boolean)=>{view.composing=value;}};
}

test('measured contours hug real lines and merge styled runs instead of taking wrapping width',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'ab'},{text:'CD',glyphTop:1,glyphHeight:28}]}]}]);
  const [flow]=f.regions,[row]=flow.rows;
  assert.equal(flow.id,'flow');assert.equal(flow.pos,0);assert.equal(flow.nodeSize,f.doc.firstChild!.nodeSize);
  assert.deepEqual({...row},{left:100,top:200,right:140,bottom:230,from:2,to:6});
  assert.equal(flow.bounds.right-flow.bounds.left,40);
  assert.equal(hitNotebookRegion(f.regions,145,215),null);
  assert.equal(hitNotebookRegion(f.regions,120,229)?.region,flow);
});

test('transparent float tails cannot steal older text and overlapping ink uses stable topmost order',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'abcdefghijkl'}]}]},{x:80,paragraphs:[{runs:[{text:'xy'}]}]},{x:85,paragraphs:[{runs:[{text:'z'}]}]}]);
  const older=f.point(110,15),overlap=f.point(90,15);
  assert.equal(hitNotebookRegion(f.regions,older.x,older.y)?.region.id,'flow');
  assert.equal(hitNotebookRegion(f.regions,overlap.x,overlap.y)?.region,f.regions[2]);
});

test('soft-wrap and hardBreak positions remain line-local while blank rows have no occupied contours',()=>{
  const wrapped=fixture([{paragraphs:[{runs:[{text:'abcdEFGH',wrap:4}]}]}]);
  assert.deepEqual(wrapped.regions[0].rows.map(row=>[row.from,row.to,row.top,row.right]),[[2,6,200,140],[6,10,230,140]]);
  const broken=fixture([{paragraphs:[{runs:[{text:'ab'},{br:true},{br:true},{text:'cd'}]}]}]);
  assert.deepEqual(broken.regions[0].rows.map(row=>[row.from,row.to,!!row.empty,row.right-row.left]),[[2,4,false,20],[6,8,false,20]]);
  const empty=fixture([{paragraphs:[{runs:[]}]}]);
  assert.equal(empty.regions[0].emptyPosition,2);
  assert.deepEqual(empty.regions[0].rows,[]);
  assert.equal(empty.regions[0].bounds.right-empty.regions[0].bounds.left,0);
  assert.equal(empty.regions[0].bounds.bottom-empty.regions[0].bounds.top,0);
  assert.equal(nearestNotebookLine(empty.regions,100,200),null);
  assert.deepEqual(marqueeNotebookRegions(empty.editor,empty.regions,empty.rectangle(-10,-10,100,100)),{ranges:[],regionIds:[]});
});

test('nearest line uses actual contours and returns the local line-end caret',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'main'}]}]},{x:200,row:3,paragraphs:[{runs:[{text:'float'}]}]}]);
  const click=f.point(180,105),found=nearestNotebookLine(f.regions,click.x,click.y);
  assert.equal(found?.region,f.regions[1]);
  assert.equal(found?.position,f.regions[1].rows[0].to);
  const nearMain=f.point(50,15);
  assert.equal(nearestNotebookLine(f.regions,nearMain.x,nearMain.y)?.region.id,'flow');
});

test('global vertical row priority prevents a longer lower line stealing the click',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'abcdefghijklmn'}]},{runs:[{text:'abcdefghijk'}]},{runs:[{text:'abcdefghijklmnopq'}]}]}]);
  const point=f.point(200,15),found=nearestNotebookLine(f.regions,point.x,point.y);
  assert.equal(found?.row,f.regions[0].rows[0]);
  assert.equal(found?.position,f.regions[0].rows[0].to);
  const lower=f.point(200,95);
  assert.equal(nearestNotebookLine(f.regions,lower.x,lower.y)?.row,f.regions[0].rows[2]);
});

test('a horizontally nearby float above cannot steal a blank click on an occupied primary row',()=>{
  const f=fixture([{paragraphs:[{top:300,runs:[{text:'primary'}]}]},{x:200,row:4,paragraphs:[{runs:[{text:'nearby'}]}]}]);
  const click=f.point(280,315),found=nearestNotebookLine(f.regions,click.x,click.y);
  assert.equal(found?.region.id,'flow');
  assert.equal(found?.row,f.regions[0].rows[0]);
  assert.equal(found?.position,f.regions[0].rows[0].to);
  const between=f.point(280,90);
  assert.equal(nearestNotebookLine(f.regions,between.x,between.y)?.region,f.regions[1],'when no row occupies the click, choose the vertically nearest written row');
});

test('same-row horizontal proximity breaks ties, with the last float winning identical contours',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'main'}]}]},{x:100,paragraphs:[{runs:[{text:'float'}]}]},{x:100,paragraphs:[{runs:[{text:'float'}]}]}]);
  const right=f.point(170,15);
  assert.equal(nearestNotebookLine(f.regions,right.x,right.y)?.region,f.regions[2]);
  const left=f.point(50,15);
  assert.equal(nearestNotebookLine(f.regions,left.x,left.y)?.region.id,'flow');
});

test('point mapping uses real grapheme boundaries across Japanese, emoji and zoom',()=>{
  for(const zoom of [.5,1,1.75,2]){
    const f=fixture([{paragraphs:[{runs:[{text:'日本😀X',wrap:2}]}]}],zoom),region=f.regions[0],row=region.rows[1];
    assert.deepEqual([row.from,row.to],[4,7]);
    assert.equal(positionAtNotebookPoint(f.editor,region,row,f.point(4,45).x),4);
    assert.equal(positionAtNotebookPoint(f.editor,region,row,f.point(6,45).x),6);
    assert.equal(positionAtNotebookPoint(f.editor,region,row,f.point(16,45).x),7);
    assert.equal(row.bottom-row.top,30*zoom);
    assert.equal(f.regions[0].rows[0].right-f.regions[0].rows[0].left,20*zoom);
  }
});

test('marquee returns partial characters without promoting the whole primary flow',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'abcd'}]}]}]);
  const partial=marqueeNotebookRegions(f.editor,f.regions,f.rectangle(10,0,30,30));
  assert.deepEqual(partial,{ranges:[{from:3,to:5,regionId:'flow'}],regionIds:[]});
  const whole=marqueeNotebookRegions(f.editor,f.regions,f.rectangle(0,0,40,30));
  assert.deepEqual(whole,{ranges:[{from:2,to:6,regionId:'flow'}],regionIds:['flow']});
});

test('marquee keeps visually selected disjoint text separate and identifies only enclosed regions',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'abcd'}]},{top:120,runs:[{text:'outside'}]}]},{x:100,row:2,paragraphs:[{runs:[{text:'xy'}]}]}]);
  const before=JSON.stringify(f.doc.toJSON()),selection=marqueeNotebookRegions(f.editor,f.regions,f.rectangle(0,0,150,90));
  assert.deepEqual(selection.regionIds,[f.regions[1].id]);
  assert.equal(selection.ranges.length,2);
  assert.deepEqual(selection.ranges[0],{from:2,to:6,regionId:'flow'});
  assert.equal(selection.ranges[1].regionId,f.regions[1].id);
  assert.ok(selection.ranges[0].to<selection.ranges[1].from);
  assert.equal(JSON.stringify(f.doc.toJSON()),before);
});

test('teacher widgets and empty primary writing have no occupied hit area',()=>{
  const f=fixture([{paragraphs:[{runs:[]}]},{x:80,row:1,paragraphs:[{runs:[{text:'xy'},{text:'teacher control',excluded:true}]}]}]);
  assert.equal(f.regions[1].rows[0].right-f.regions[1].rows[0].left,20);
  const primary=f.point(4,15),outside=f.point(12,15);
  assert.equal(hitNotebookRegion(f.regions,primary.x,primary.y),null);
  assert.equal(hitNotebookRegion(f.regions,outside.x,outside.y),null);
});

test('whitespace-only rows stay empty while spaces inside written lines retain caret mapping',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'   '}]},{runs:[{text:'a'},{text:'  '},{text:'b'}]},{runs:[{text:'a\n   \nb'}]}]}]);
  assert.equal(f.regions[0].rows.length,3);
  const middle=f.regions[0].rows[0];
  assert.equal(middle.top,f.point(0,30).y);
  assert.equal(middle.right-middle.left,40);
  assert.equal(positionAtNotebookPoint(f.editor,f.regions[0],middle,f.point(20,45).x),middle.from+2);
  assert.ok(!f.regions[0].rows.some(row=>row.top===f.point(0,90).y),'the literal whitespace-only line is not occupied');
});

test('75 synthetic regions with 68 empty ones never route blank Select hits to empty fields',()=>{
  const definitions:Definition[]=[{paragraphs:Array.from({length:40},()=>({runs:[]}))}];
  for(let index=0;index<74;index++)definitions.push({x:100+(index%3)*30,row:index<7?20+index*2:index%10,paragraphs:[{runs:index<7?[{text:`entry${index}`}]:index%2?[{text:'   '}]:[]}]});
  const f=fixture(definitions);
  assert.equal(f.regions.length,75);
  assert.equal(f.regions.filter(region=>!region.rows.length).length,68);
  const emptyLocation=f.point(105,15);
  assert.equal(hitNotebookRegion(f.regions,emptyLocation.x,emptyLocation.y),null);
  const nearest=nearestNotebookLine(f.regions,emptyLocation.x,emptyLocation.y);
  assert.ok(nearest);
  assert.ok(nearest.region.rows.length>0);
  assert.equal(nearest.region,f.regions[1]);
  const selection=marqueeNotebookRegions(f.editor,f.regions,f.rectangle(-10,-10,500,1200));
  assert.equal(selection.regionIds.length,7);
  assert.ok(selection.regionIds.every(id=>f.regions.find(region=>region.id===id)!.rows.length>0));
});

test('many blank primary paragraphs cannot steal the nearest target from actual primary text',()=>{
  const paragraphs:Paragraph[]=Array.from({length:60},()=>({runs:[]}));
  paragraphs[40]={runs:[{text:'actual writing'}]};
  const f=fixture([{paragraphs}]),before=JSON.stringify(f.doc.toJSON());
  assert.equal(f.regions[0].rows.length,1);
  const click=f.point(20,15),nearest=nearestNotebookLine(f.regions,click.x,click.y);
  assert.equal(nearest?.row,f.regions[0].rows[0]);
  assert.equal(nearest?.position,f.regions[0].rows[0].to);
  assert.equal(JSON.stringify(f.doc.toJSON()),before,'measurement never deletes learner blank paragraphs');
});

test('word selection crosses real English formatting nodes without changing content',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'he',marks:[{type:'bold'}]},{text:'llo',marks:[{type:'italic'}]},{text:' world'}]}]}]);
  assert.equal(f.doc.firstChild!.firstChild!.childCount,3);
  const before=JSON.stringify(f.doc.toJSON()),region=f.regions[0],row=region.rows[0];
  assert.deepEqual(wordRangeAtNotebookPoint(f.editor,region,row,f.point(37,15).x),{from:2,to:7});
  assert.deepEqual(wordRangeAtNotebookPoint(f.editor,region,row,f.point(85,15).x),{from:8,to:13});
  assert.equal(JSON.stringify(f.doc.toJSON()),before);
});

test('right-half clicks on the last Japanese glyph select its actual word across styled spans',()=>{
  for(const zoom of [.5,1,1.75,2]){
    const f=fixture([{paragraphs:[{runs:[{text:'日本',marks:[{type:'bold'}]},{text:'語学',marks:[{type:'italic'}]},{text:'習'}]}]}],zoom),region=f.regions[0],row=region.rows[0];
    assert.equal(positionAtNotebookPoint(f.editor,region,row,f.point(28,15).x),5,'rounded caret alone lands at the next word');
    assert.deepEqual(wordRangeAtNotebookPoint(f.editor,region,row,f.point(28,15).x),{from:2,to:5});
    assert.deepEqual(wordRangeAtNotebookPoint(f.editor,region,row,f.point(32,15).x),{from:5,to:7});
  }
});

test('punctuation and multi-codepoint emoji fall back to whole graphemes',()=>{
  const english=fixture([{paragraphs:[{runs:[{text:'hello, world!'}]}]}]),region=english.regions[0],row=region.rows[0];
  assert.deepEqual(wordRangeAtNotebookPoint(english.editor,region,row,english.point(58,15).x),{from:7,to:8});
  assert.deepEqual(wordRangeAtNotebookPoint(english.editor,region,row,english.point(125,15).x),{from:14,to:15});
  const emoji=fixture([{paragraphs:[{runs:[{text:'猫👨‍👩‍👧‍👦。'}]}]}]),emojiRegion=emoji.regions[0],emojiRow=emojiRegion.rows[0];
  assert.deepEqual(wordRangeAtNotebookPoint(emoji.editor,emojiRegion,emojiRow,emoji.point(25,15).x),{from:3,to:14});
  assert.deepEqual(wordRangeAtNotebookPoint(emoji.editor,emojiRegion,emojiRow,emoji.point(85,15).x),{from:14,to:15});
});

test('soft wrapping does not split a word while explicit hardBreak and literal newline do',()=>{
  const wrapped=fixture([{paragraphs:[{runs:[{text:'helloworld',wrap:5}]}]}]),wr=wrapped.regions[0];
  assert.deepEqual(wordRangeAtNotebookPoint(wrapped.editor,wr,wr.rows[0],wrapped.point(35,15).x),{from:2,to:12});
  assert.deepEqual(wordRangeAtNotebookPoint(wrapped.editor,wr,wr.rows[1],wrapped.point(15,45).x),{from:2,to:12});
  const broken=fixture([{paragraphs:[{runs:[{text:'hello'},{br:true},{text:'world'}]}]}]),br=broken.regions[0];
  assert.deepEqual(wordRangeAtNotebookPoint(broken.editor,br,br.rows[0],broken.point(35,15).x),{from:2,to:7});
  assert.deepEqual(wordRangeAtNotebookPoint(broken.editor,br,br.rows[1],broken.point(15,45).x),{from:8,to:13});
  const literal=fixture([{paragraphs:[{runs:[{text:'hello\nworld'}]}]}]),lr=literal.regions[0];
  assert.deepEqual(wordRangeAtNotebookPoint(literal.editor,lr,lr.rows[1],literal.point(15,45).x),{from:8,to:13});
});

test('invisible correction points preserve continuous words and exact PM offset gaps',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'he'},{point:true},{text:'llo'}]}]}]),region=f.regions[0];
  assert.deepEqual(wordRangeAtNotebookPoint(f.editor,region,region.rows[0],f.point(35,15).x),{from:2,to:8});
});

test('word selection honors the hit floating region rather than overlapping underlying text',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'underneath'}]}]},{x:20,paragraphs:[{runs:[{text:'float word'}]}]}]);
  const click=f.point(35,15),hit=hitNotebookRegion(f.regions,click.x,click.y)!;
  assert.equal(hit.region,f.regions[1]);
  const start=f.regions[1].pos+2;
  assert.deepEqual(wordRangeAtNotebookPoint(f.editor,hit.region,hit.row,click.x),{from:start,to:start+5});
  f.setComposing(true);
  assert.equal(wordRangeAtNotebookPoint(f.editor,hit.region,hit.row,click.x),null);
});

test('existing interior and trailing hardBreak blanks expose caret starts without occupied contours',()=>{
  const f=fixture([{paragraphs:[{runs:[{text:'first'},{br:true},{br:true},{text:'second'},{br:true}]}]}]),region=f.regions[0];
  assert.equal(region.rows.length,2);
  assert.deepEqual(region.blankRows?.map(row=>[row.from,row.to]),[[8,8],[16,16]]);
  assert.equal(blankNotebookLine(f.regions,f.point(0,45).y)?.position,8);
  assert.equal(blankNotebookLine(f.regions,f.point(0,105).y)?.position,16);
  assert.equal(blankNotebookLine(f.regions,f.point(0,15).y),null);
  assert.equal(blankNotebookLine(f.regions,f.point(0,135).y),null,'only existing blank rows are manufactured by measurement');
  const blank=f.point(0,45);
  assert.equal(hitNotebookRegion(f.regions,blank.x,blank.y),null);
  assert.equal(marqueeNotebookRegions(f.editor,f.regions,f.rectangle(-10,30,100,60)).ranges.length,0);
});

test('blank primary paragraphs remain caret targets even when the entire main flow has no writing',()=>{
  for(const zoom of [.5,1,1.75,2]){
    const f=fixture([{paragraphs:[{runs:[]},{runs:[]}]}],zoom),region=f.regions[0];
    assert.equal(region.rows.length,0);
    assert.equal(region.blankRows?.length,2);
    assert.equal(blankNotebookLine(f.regions,f.point(0,15).y)?.position,2);
    assert.equal(blankNotebookLine(f.regions,f.point(0,45).y)?.position,4);
    assert.equal(blankNotebookLine(f.regions,f.point(0,60).y),null);
    assert.equal(nearestNotebookLine(f.regions,f.point(0,15).x,f.point(0,15).y),null);
  }
});

test('fully empty floating regions never become blank-line targets',()=>{
  const f=fixture([{paragraphs:[{runs:[]}]},{row:1,paragraphs:[{runs:[{br:true},{text:'   '},{br:true}]}]}]);
  assert.equal(f.regions[1].rows.length,0);
  assert.equal(f.regions[1].blankRows,undefined);
  assert.equal(blankNotebookLine(f.regions,f.point(0,15).y)?.region.id,'flow');
  assert.equal(blankNotebookLine(f.regions,f.point(0,45).y),null);
  assert.equal(blankNotebookLine(f.regions,f.point(0,75).y),null);
});

test('written floats expose their own blank lines and last floating region wins overlapping blank bands',()=>{
  const f=fixture([{paragraphs:[{top:120,runs:[]}]},{row:3,paragraphs:[{runs:[{text:'first'},{br:true}]}]},{row:3,paragraphs:[{runs:[{text:'second'},{br:true}]}]}]);
  const line=blankNotebookLine(f.regions,f.point(0,135).y);
  assert.equal(line?.region,f.regions[2]);
  assert.equal(line?.position,f.regions[2].blankRows![0].from);
  assert.equal(hitNotebookRegion(f.regions,f.point(0,135).x,f.point(0,135).y),null);
});

test('whitespace-only lines inside written floats preserve their actual caret starts',()=>{
  const f=fixture([{paragraphs:[{runs:[]}]},{row:2,paragraphs:[{runs:[{text:'one\n   \ntwo'}]}]}]),region=f.regions[1];
  assert.equal(region.rows.length,2);
  assert.equal(region.blankRows?.length,1);
  const before=JSON.stringify(f.doc.toJSON()),line=blankNotebookLine(f.regions,f.point(0,105).y);
  assert.equal(line?.region,region);
  assert.equal(line?.position,region.pos+2+4);
  assert.equal(JSON.stringify(f.doc.toJSON()),before);
});
