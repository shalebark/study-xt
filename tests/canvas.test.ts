import test from 'node:test';
import assert from 'node:assert/strict';
import { CANVAS_WIDTH, MAX_CANVAS_RECTANGLES, MIN_REGION_WIDTH, ROW_HEIGHT, canvasExtent, canvasMetadata, clampRegionWidth, clampRegionX, ensureCanvasDocument, ensureNotebookDocument, flattenCanvasDocument, flattenNotebookDocument, overviewGeometry, regionBounds, snapRow, validateCanvasDocument } from '../lib/canvas.ts';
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
  const unknown={...legacy,attrs:{canvas:{version:3,rectangles:[]}}};
  assert.throws(()=>ensureCanvasDocument(unknown,{regionId:id1}),/metadata/);
  assert.equal((unknown.attrs.canvas as {version:number}).version,3);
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

test('mixed notebooks round-trip ordinary main flow and stable floating creation order',()=>{
  const view:DocNode={type:'doc',attrs:{annotations:{version:1,initializedReviewIds:[]},canvas:{version:2,rectangles:[{id:id3,x:20,row:4,width:50,heightRows:2}]}},content:[
    {type:'notebookFlow',content:textDocument('Main one\n\nMain two').content},
    region(id1,'Floating first',400,20,300),region(id2,'Floating second\n\nMore',100,1,500),
  ]};
  const before=JSON.stringify(view),flat=flattenNotebookDocument(view);
  assert.deepEqual(flat.content!.map(node=>node.type),Array(5).fill('paragraph'));
  assert.deepEqual(canvasMetadata(flat),{version:2,rectangles:[{id:id3,x:20,row:4,width:50,heightRows:2}],flowBlockCount:2,regions:[{id:id1,x:400,row:20,width:300,blockCount:1},{id:id2,x:100,row:1,width:500,blockCount:2}]});
  assert.equal(documentText(flat),'Main one\n\nMain two\n\nFloating first\n\nFloating second\n\nMore');
  assert.equal(documentText(flat),documentText(view));
  assert.equal(documentHtml(flat),documentHtml(view));
  const reconstructed=ensureNotebookDocument(JSON.parse(JSON.stringify(flat)));
  assert.deepEqual(reconstructed,ensureNotebookDocument(view));
  assert.deepEqual(canvasMetadata(reconstructed),{version:2,rectangles:[{id:id3,x:20,row:4,width:50,heightRows:2}]});
  assert.equal(JSON.stringify(view),before);
  assert.equal(ensureNotebookDocument(reconstructed),reconstructed);
  assert.doesNotThrow(()=>validateDocument(view));assert.doesNotThrow(()=>validateDocument(flat));
});

test('legacy spatial mappings never activate floating areas in the ordinary notebook',()=>{
  const old=flattenCanvasDocument({type:'doc',attrs:{canvas:{version:1,rectangles:[]}},content:[region(id1,'First',300,10,400),region(id2,'Second',100,5,500)]});
  const before=JSON.stringify(old),view=ensureNotebookDocument(old);
  assert.equal(view.content!.length,1);assert.equal(view.content![0].type,'notebookFlow');
  assert.equal(documentText(view),'First\n\nSecond');
  const flat=flattenNotebookDocument(view);
  assert.deepEqual(canvasMetadata(flat),{version:1,rectangles:[]});
  assert.deepEqual(flat.content,old.content);
  assert.equal(JSON.stringify(old),before);
});

test('mixed view wrappers preserve main and floating opaque bindings and flatten after float deletion',()=>{
  const makeReview=(id:string,quote:string,start:number):Review=>({id,status:'reviewed',submittedAt:1,snapshot:textDocument('cat\n\nfloat'),snapshotText:'cat\n\nfloat',snapshotHash:'fixture',sources:[],corrections:[{id:'word',start,end:start+quote.length,quote,replacement:'replacement',explanation:'Fixture.'}]});
  const refs=(reviewId:string)=>[{type:'correctionAnchor',attrs:{reviewId,correctionId:'word'}}];
  const main=textDocument('cat'),floating=region(id1,'float',200,3,400);
  main.content![0].content![0].marks=refs('main');floating.content![0].content![0].marks=refs('floating');
  const view:DocNode={type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['main:reviewed','floating:reviewed']},canvas:{version:2,rectangles:[]}},content:[{type:'notebookFlow',content:main.content},floating]};
  const reviews=[makeReview('main','cat',0),makeReview('floating','float',5)];
  const flat=flattenNotebookDocument(view);
  assert.deepEqual(activeCorrections(flat,reviews).map(c=>[c.reviewId,c.start,c.end]),[['main',0,3],['floating',5,10]]);
  assert.deepEqual(activeCorrections(ensureNotebookDocument(flat),reviews),activeCorrections(flat,reviews));
  const removed=structuredClone(view);removed.content!.splice(1,1);
  const remaining=flattenNotebookDocument(removed);
  assert.equal(documentText(remaining),'cat');assert.equal(canvasMetadata(remaining)!.version,1);
  assert.deepEqual(activeCorrections(remaining,reviews).map(c=>c.reviewId),['main']);
  assert.deepEqual(remaining.attrs!.annotations,view.attrs!.annotations);
});

test('version 2 validates exact main-flow coverage and strict view topology',()=>{
  const view:DocNode={type:'doc',attrs:{canvas:{version:2,rectangles:[]}},content:[{type:'notebookFlow',content:textDocument('Main').content},region(id1,'Float',100,4,400)]};
  const flat=flattenNotebookDocument(view);
  for(const count of [0,1.5,3,undefined]) {
    const invalid=structuredClone(flat);(invalid.attrs!.canvas as Record<string,unknown>).flowBlockCount=count;assert.throws(()=>validateDocument(invalid));
  }
  const badCount=structuredClone(flat);canvasMetadata(badCount)!.regions![0].blockCount=2;assert.throws(()=>validateDocument(badCount));
  const wrongOrder=structuredClone(view);wrongOrder.content!.reverse();assert.throws(()=>validateDocument(wrongOrder));
  const duplicateFlow=structuredClone(view);duplicateFlow.content!.push({type:'notebookFlow',content:[{type:'paragraph'}]});assert.throws(()=>validateDocument(duplicateFlow));
  const mappedView=structuredClone(view);mappedView.attrs!.canvas=flat.attrs!.canvas;assert.throws(()=>validateDocument(mappedView),/storage mapping/);
  const malformedFlow=structuredClone(view);malformedFlow.content![0].attrs={x:100};assert.throws(()=>validateDocument(malformedFlow));
  const nested=structuredClone(view);nested.content![0].content!.push({type:'notebookFlow',content:[{type:'paragraph'}]});assert.throws(()=>validateDocument(nested));
});

test('primary geometry round-trips flat storage with or without floating writing',()=>{
  for(const floating of [false,true]) {
    const legacy=textDocument('Main one\n\nMain two');
    legacy.attrs={annotations:{version:1,initializedReviewIds:[]},unrelated:'retained'};
    const before=JSON.stringify(legacy),view=ensureNotebookDocument(legacy);
    assert.deepEqual(view.content![0].attrs,{x:0,row:0,width:940});
    view.content![0].attrs={x:120,row:8,width:600};
    if(floating)view.content!.push(region(id1,'Floating',20,3,400));
    const flat=flattenNotebookDocument(view);
    assert.deepEqual(canvasMetadata(flat),{version:2,rectangles:[],flowBlockCount:2,regions:floating?[{id:id1,x:20,row:3,width:400,blockCount:1}]:[],flow:{x:120,row:8,width:600}});
    assert.ok(flat.content!.every(node=>node.type==='paragraph'));
    assert.equal(documentText(flat),documentText(view));
    assert.equal(documentHtml(flat),documentHtml(view));
    assert.deepEqual(ensureNotebookDocument(flat),view);
    assert.deepEqual(canvasMetadata(ensureNotebookDocument(flat)),{version:2,rectangles:[]});
    assert.equal(JSON.stringify(legacy),before);
    assert.doesNotThrow(()=>validateDocument(flat));
    assert.doesNotThrow(()=>validateDocument(view));
    assert.deepEqual(canvasExtent(view,{flow:90}),{width:940,height:330});
  }
});

test('legacy primary views normalize defaults without changing canonical text or annotations',()=>{
  const view:DocNode={type:'doc',attrs:{canvas:{version:2,rectangles:[]},annotations:{version:1,initializedReviewIds:['r:reviewed']}},content:[{type:'notebookFlow',content:[{type:'paragraph',content:[{type:'text',text:'cat',marks:[{type:'correctionAnchor',attrs:{reviewId:'r',correctionId:'c'}}]}]}]}]};
  const before=JSON.stringify(view),normalized=ensureNotebookDocument(view);
  assert.notEqual(normalized,view);
  assert.deepEqual(normalized.content![0].attrs,{x:0,row:0,width:940});
  assert.equal(ensureNotebookDocument(normalized),normalized);
  assert.equal(JSON.stringify(view),before);
  const flat=flattenNotebookDocument(normalized);
  assert.deepEqual(canvasMetadata(flat),{version:1,rectangles:[]});
  assert.deepEqual(flat.content,view.content![0].content);
  assert.deepEqual(flat.attrs!.annotations,view.attrs!.annotations);
  const reset=structuredClone(normalized);reset.content![0].attrs={x:20,row:2,width:500};
  const moved=flattenNotebookDocument(reset);
  assert.equal(documentText(moved),'cat');
  assert.deepEqual(moved.content,flat.content);
  assert.deepEqual(moved.attrs!.annotations,flat.attrs!.annotations);
  reset.content![0].attrs={x:0,row:0,width:940};
  assert.deepEqual(flattenNotebookDocument(reset),flat);
});

test('primary geometry validation rejects unsafe view and canonical metadata equally',()=>{
  const view=ensureNotebookDocument(textDocument('Text'));
  for(const attrs of [{x:Infinity,row:0,width:940},{x:-1,row:0,width:940},{x:930,row:0,width:24},{x:0,row:0,width:23},{x:0,row:0,width:941},{x:0,row:.5,width:940},{x:0,row:-1,width:940},{x:0,row:100001,width:940},{x:0,row:0,width:940,id:id1},{x:100},{x:0,row:0,width:'940'}]) {
    const invalid=structuredClone(view);invalid.content![0].attrs=attrs;
    assert.throws(()=>validateDocument(invalid));
    const flat=textDocument('Text');flat.attrs={canvas:{version:2,rectangles:[],flowBlockCount:1,regions:[],flow:attrs}};
    assert.throws(()=>validateDocument(flat));
  }
  const mappedView=structuredClone(view);(mappedView.attrs!.canvas as Record<string,unknown>).flow={x:0,row:0,width:940};assert.throws(()=>validateDocument(mappedView),/storage mapping/);
  for(const attrs of [false,0,'',[]]) {
    const invalid=structuredClone(view);invalid.content![0].attrs=attrs as never;assert.throws(()=>validateDocument(invalid));
  }
  const old=textDocument('Text');old.attrs={canvas:{version:1,rectangles:[],flow:{x:0,row:0,width:940}}};assert.throws(()=>validateDocument(old),/metadata/);
  const missingMapping=textDocument('Text');missingMapping.attrs={canvas:{version:2,rectangles:[],flow:{x:20,row:1,width:500}}};assert.throws(()=>validateDocument(missingMapping),/block count/);
});
