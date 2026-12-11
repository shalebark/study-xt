import test from 'node:test';
import assert from 'node:assert/strict';
import { CANVAS_WIDTH, MAX_CANVAS_RECTANGLES, MIN_REGION_WIDTH, ROW_HEIGHT, canvasExtent, canvasMetadata, clampRegionWidth, clampRegionX, ensureCanvasDocument, flattenCanvasDocument, overviewGeometry, regionBounds, snapRow, validateCanvasDocument } from '../lib/canvas.ts';
import { activeCorrections } from '../lib/annotations.ts';
import { clipboardContents, documentHtml } from '../lib/clipboard.ts';
import { documentText, newPage, textDocument, type DocNode, type Review } from '../lib/model.ts';
import { validateDocument } from '../lib/server.ts';

const id1='00000000-0000-4000-8000-000000000001';
const id2='00000000-0000-4000-8000-000000000002';
const id3='00000000-0000-4000-8000-000000000003';
const region=(id:string,text:string,x=0,row=0,width=CANVAS_WIDTH):DocNode=>({type:'canvasRegion',attrs:{id,x,row,width},content:textDocument(text).content});

test('legacy wrapping preserves exact text, attributes, annotation IDs and original data',()=>{
  const legacy=textDocument('猫です。\n\nSecond paragraph.');
  legacy.attrs={annotations:{version:1,initializedReviewIds:['r1:reviewed']},unrelated:'retained'};
  legacy.content![0].content=[{type:'text',text:'猫',marks:[{type:'correctionAnchor',attrs:{reviewId:'r1',correctionId:'c1'}},{type:'bold'}]},{type:'text',text:'です。'}];
  const before=JSON.stringify(legacy);
  const canvas=ensureCanvasDocument(legacy,{regionId:id1});
  assert.equal(documentText(canvas),documentText(legacy));
  assert.equal(JSON.stringify(legacy),before);
  assert.deepEqual(canvas.content![0].attrs,{id:id1,x:0,row:0,width:940});
  assert.deepEqual(canvas.content![0].content,legacy.content);
  assert.equal(canvas.attrs!.unrelated,'retained');
  assert.deepEqual(canvas.attrs!.annotations,legacy.attrs!.annotations);
  const review:Review={id:'r1',status:'reviewed',submittedAt:1,snapshot:legacy,snapshotText:documentText(legacy),snapshotHash:'fixture',sources:[],corrections:[{id:'c1',start:0,end:1,quote:'猫',replacement:'犬',explanation:'Fixture.'}]};
  assert.deepEqual(activeCorrections(canvas,[review]).map(c=>({start:c.start,end:c.end,reviewId:c.reviewId,correctionId:c.correctionId})),[{start:0,end:1,reviewId:'r1',correctionId:'c1'}]);
  assert.doesNotThrow(()=>validateDocument(canvas));
  assert.equal(ensureCanvasDocument(canvas),canvas);
});

test('empty notes become one ordinary empty paragraph region without changing learner text',()=>{
  const doc=ensureCanvasDocument({type:'doc',content:[]},{regionId:id1});
  assert.equal(documentText(doc),'');
  assert.deepEqual(doc.content![0].content,[{type:'paragraph'}]);
  assert.deepEqual(canvasMetadata(doc),{version:1,rectangles:[]});
});

test('horizontal placement clamps at the final 24px while vertical placement snaps to fixed 30px rows',()=>{
  assert.equal(MIN_REGION_WIDTH,24);assert.equal(ROW_HEIGHT,30);
  assert.deepEqual([snapRow(-5),snapRow(14),snapRow(15),snapRow(44),snapRow(45)],[0,0,1,1,2]);
  assert.equal(clampRegionX(1000),916);
  assert.equal(clampRegionX(-20),0);
  assert.equal(clampRegionWidth(1),24);
  assert.equal(clampRegionWidth(2000),940);
  assert.equal(clampRegionX(920,20),920);
  assert.equal(clampRegionX(Number.NaN,24),0);
});

test('region, rectangle and overview bounds stay in world units without scaling stored typography',()=>{
  const shape={id:id2,x:900,row:2,width:40,heightRows:3};
  assert.deepEqual(regionBounds(shape),{x:900,y:60,left:900,top:60,right:940,bottom:150,width:40,height:90});
  assert.equal(regionBounds(shape,75).bottom,135);
  const doc:DocNode={type:'doc',attrs:{canvas:{version:1,rectangles:[shape]}},content:[region(id1,'Text',0,0,300)]};
  assert.deepEqual(canvasExtent(doc,{[id1]:240}),{width:940,height:240});
  const overview=overviewGeometry({width:940,height:3000},{x:0,y:600,width:940,height:600},{width:200,height:300});
  assert.ok(Math.abs(overview.scale-284/3000)<1e-9);
  assert.ok(overview.offsetX>=8&&overview.offsetY>=8);
  assert.ok(overview.viewport.y>=overview.offsetY);
  assert.ok(overview.viewport.y+overview.viewport.height<=overview.offsetY+overview.height);
  assert.ok(Number.isFinite(overviewGeometry({width:0,height:0},{x:-20,y:-20,width:200,height:300},{width:0,height:0}).scale));
});

test('spatial regions copy as ordered readable prose with rich formatting and no rectangle markup',()=>{
  const first=region(id1,'First',500,10,300);first.content![0].content![0].marks=[{type:'bold'}];
  const doc:DocNode={type:'doc',attrs:{canvas:{version:1,rectangles:[{id:id3,x:20,row:3,width:40,heightRows:2}]}},content:[first,region(id2,'Second',0,0,940)]};
  assert.equal(documentText(doc),'First\n\nSecond');
  assert.equal(documentHtml(doc),'<p><strong>First</strong></p><p>Second</p>');
  const page={...newPage(),content:doc};
  assert.equal(clipboardContents(page,false).text,'First\n\nSecond');
  assert.equal(clipboardContents(page,false,{start:3,end:9}).text,'st\n\nSe');
  assert.doesNotMatch(documentHtml(doc),/canvas|position:|heightRows|00000000/);
});

test('canvas validation rejects malformed geometry, nested regions, duplicate IDs and hidden shape content',()=>{
  const base=ensureCanvasDocument(textDocument('Text'),{regionId:id1});
  for (const attrs of [{x:Infinity},{x:-1},{x:930},{width:23},{width:941},{row:0.5},{row:-1},{id:'not-a-uuid'},{source:'untrusted'}]) {
    const doc=structuredClone(base);doc.content![0].attrs={...doc.content![0].attrs,...attrs};
    assert.throws(()=>validateCanvasDocument(doc));
    assert.throws(()=>validateDocument(doc));
  }
  const mixed=structuredClone(base);mixed.content!.push({type:'paragraph'});assert.throws(()=>validateCanvasDocument(mixed),/top-level/);
  const nested=structuredClone(base);nested.content![0].content=[region(id2,'Nested')];assert.throws(()=>validateCanvasDocument(nested));
  const duplicate=structuredClone(base);duplicate.content!.push(region(id1,'Duplicate'));assert.throws(()=>validateCanvasDocument(duplicate),/unique/);
  for(const shape of [{id:id1,x:0,row:0,width:20,heightRows:1},{id:id2,x:0,row:0,width:0,heightRows:1},{id:id2,x:0,row:0,width:20,heightRows:0},{id:id2,x:0,row:0,width:20,heightRows:1,text:'hidden'},{id:id2,x:0,row:100000,width:20,heightRows:1}]) {
    const doc=structuredClone(base);doc.attrs!.canvas={version:1,rectangles:[shape]};assert.throws(()=>validateCanvasDocument(doc));
  }
  const tooMany=structuredClone(base);tooMany.attrs!.canvas={version:1,rectangles:Array(MAX_CANVAS_RECTANGLES+1).fill({id:id2,x:0,row:0,width:20,heightRows:1})};assert.throws(()=>validateCanvasDocument(tooMany),/Too many/);
});

test('existing ordinary notes remain valid and malformed future canvas state is never silently erased',()=>{
  const legacy=textDocument('Ordinary note.');assert.doesNotThrow(()=>validateDocument(legacy));
  const unknown={...legacy,attrs:{canvas:{version:2,rectangles:[]}}};
  assert.throws(()=>ensureCanvasDocument(unknown,{regionId:id1}),/metadata/);
  assert.equal((unknown.attrs.canvas as {version:number}).version,2);
});

test('view→flat storage→view round-trips layout while canonical blocks remain readable by the old renderer',()=>{
  const first=region(id1,'First\n\nSecond',100,2,400),second=region(id2,'日本語',600,12,300);
  first.content![0].content![0].marks=[{type:'bold'},{type:'correctionAnchor',attrs:{reviewId:'r1',correctionId:'c1'}}];
  const view:DocNode={type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r1:reviewed']},canvas:{version:1,rectangles:[{id:id3,x:50,row:10,width:100,heightRows:4}]}},content:[first,second]};
  const before=JSON.stringify(view);
  const flat=flattenCanvasDocument(view);
  assert.deepEqual(flat.content!.map(node=>node.type),['paragraph','paragraph','paragraph']);
  assert.deepEqual(canvasMetadata(flat)?.regions,[{id:id1,x:100,row:2,width:400,blockCount:2},{id:id2,x:600,row:12,width:300,blockCount:1}]);
  assert.deepEqual(flat.attrs!.annotations,view.attrs!.annotations);
  assert.equal(documentText(flat),documentText(view));
  assert.equal(documentHtml(flat),documentHtml(view));
  assert.equal(JSON.stringify(view),before);
  const reconstructed=ensureCanvasDocument(JSON.parse(JSON.stringify(flat)));
  assert.deepEqual(reconstructed,view);
  assert.equal(canvasMetadata(reconstructed)?.regions,undefined);
  assert.equal(flattenCanvasDocument(flat),flat);
  const oldRendererDoc={...flat,attrs:undefined};
  assert.equal(documentText(oldRendererDoc),'First\n\nSecond\n\n日本語');
  assert.match(documentHtml(oldRendererDoc),/<strong>First<\/strong>/);
  assert.doesNotThrow(()=>validateDocument(flat));
});

test('stored region mappings reject partial counts, duplicate shape IDs and malformed geometry',()=>{
  const flat=flattenCanvasDocument(ensureCanvasDocument(textDocument('One\n\nTwo'),{regionId:id1}));
  for(const attrs of [{blockCount:0},{blockCount:1},{blockCount:3},{blockCount:1.5},{x:Infinity},{width:23},{id:'bad'}]) {
    const doc=structuredClone(flat);const metadata=canvasMetadata(doc)!;metadata.regions![0]={...metadata.regions![0],...attrs};
    assert.throws(()=>validateCanvasDocument(doc));assert.throws(()=>validateDocument(doc));
  }
  const conflict=structuredClone(flat);canvasMetadata(conflict)!.rectangles.push({id:id1,x:0,row:0,width:20,heightRows:1});assert.throws(()=>validateCanvasDocument(conflict),/unique/);
  const mixed=ensureCanvasDocument(flat);(mixed.attrs!.canvas as {regions?:unknown}).regions=canvasMetadata(flat)!.regions;assert.throws(()=>validateCanvasDocument(mixed),/storage mapping/);
});
