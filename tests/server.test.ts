import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleApi, handleMcp, allPages, runTool, hasTeacherAccess, toolsList, validateDocument, type NotebookEnv } from '../lib/server.ts';
import { textDocument, documentText, hashDocument, validateCorrections, validateReviewTarget, type DocNode } from '../lib/model.ts';
import { ensureCanvasDocument, ensureNotebookDocument, flattenCanvasDocument, flattenNotebookDocument } from '../lib/canvas.ts';
import { activeCorrections } from '../lib/annotations.ts';
function setup() {
  const sqlite=new DatabaseSync(':memory:');
  for (const name of ['0000_notebook.sql','0001_hierarchy.sql','0002_review_targets.sql']) sqlite.exec(readFileSync(new URL(`../drizzle/${name}`,import.meta.url),'utf8'));
  const DB={prepare(sql:string) {const stmt=sqlite.prepare(sql);let values:unknown[]=[];const api={bind(...args:unknown[]) {values=args;return api;},async first() {return stmt.get(...values as never[])??null;},async all() {return {results:stmt.all(...values as never[])};},async run() {const result=stmt.run(...values as never[]);return {meta:{changes:Number(result.changes)}};}};return api;}};
  const env={DB,TEACHER_TOKEN:'test-only-teacher-credential'} as unknown as NotebookEnv;
  async function request(path:string,method='GET',value?:unknown,teacher=false) {
    return handleApi(new Request(`https://notebook.test${path}`,{method,headers:{'oai-authenticated-user-id':'student','content-type':'application/json',...(teacher?{authorization:'Bearer test-only-teacher-credential'}:{})},...(value===undefined?{}:{body:JSON.stringify(value)})}),env);
  }
  return {env,request,sqlite};
}
const payload=(text:string,baseRevision=0,parentId:string|null=null)=>({title:'Writing',parentId,content:textDocument(text),sources:[],archived:false,baseRevision});
test('student cannot modify teacher pages or inject ownership/review results',async()=>{
  const {request,env}=setup();
  const result=await runTool(env,'write_teacher_page',{pageId:'teacher-note',title:'Teacher note',text:'Setup guidance.'},true) as {page:{id:string}};
  assert.equal((await request(`/api/pages/${result.page.id}`,'PUT',payload('forged',1))).status,403);
  assert.equal((await request('/api/pages/student-note','PUT',{...payload('hello'),section:'teacher'})).status,403);
  assert.equal((await request('/api/pages/student-note','PUT',{...payload('hello'),reviews:[]})).status,403);
  await assert.rejects(()=>runTool(env,'write_teacher_page',{title:'Forged',text:'x'},false),/Teacher credential/);
  assert.equal((await request('/api/teacher','POST',{name:'write_teacher_page',arguments:{title:'Forged',text:'x'}})).status,403);
});
test('review uses captured snapshot, preserves current writing, checks UTF-16 quotes, and is idempotent',async()=>{
  const {request,env}=setup();
  await request('/api/pages/p','PUT',payload('新しい文。'));
  const submitted=textDocument('日本語😀を勉強する。');
  const body={id:'review-1',snapshot:submitted,sources:[]};
  assert.equal((await request('/api/pages/p/reviews','POST',body)).status,200);
  assert.equal((await request('/api/pages/p/reviews','POST',body)).status,200);
  const p=(await allPages(env))[0],r=p.reviews[0];
  assert.equal(p.reviews.length,1); assert.equal(documentText(p.content),'新しい文。');
  assert.equal(r.snapshotHash,await hashDocument(submitted));
  const start=r.snapshotText.indexOf('を');
  const correction={id:'c',start,end:start+1,quote:'を',replacement:'も',explanation:'A test fixture, not a learner assessment.'};
  await assert.rejects(()=>runTool(env,'review_page',{pageId:'p',reviewId:r.id,snapshotHash:r.snapshotHash,corrections:[{...correction,start:start-1}]},true),/quote/);
  await runTool(env,'review_page',{pageId:'p',reviewId:r.id,snapshotHash:r.snapshotHash,corrections:[correction]},true);
  await request('/api/pages/p','PUT',payload('さらに書く。',1));
  const saved=(await allPages(env))[0]; assert.equal(saved.reviews[0].status,'reviewed');assert.equal(saved.reviews[0].corrections[0].quote,'を');assert.equal(documentText(saved.content),'さらに書く。');
});
test('stale saves return remote copy, duplicate identical writes succeed safely',async()=>{
  const {request}=setup();
  assert.equal((await request('/api/pages/p','PUT',payload('first'))).status,200);
  assert.equal((await request('/api/pages/p','PUT',payload('first'))).status,200);
  assert.equal((await request('/api/pages/p','PUT',payload('remote',1))).status,200);
  const conflict=await request('/api/pages/p','PUT',payload('local',1));assert.equal(conflict.status,409);
  const data=await conflict.json() as {page:{content:unknown}};assert.deepEqual(data.page.content,textDocument('remote'));
});
test('hierarchy cannot cross section, cycle, or archive parents before children',async()=>{
  const {request,env,sqlite}=setup();
  await request('/api/pages/a','PUT',payload('a'));
  await request('/api/pages/b','PUT',payload('b',0,'a'));
  assert.equal((await request('/api/pages/a','PUT',payload('a',1,'b'))).status,400);
  assert.equal((await request('/api/pages/a','PUT',{...payload('a',1),archived:true})).status,409);
  await runTool(env,'write_teacher_page',{pageId:'t',title:'Teacher',text:'Setup guidance.'},true);
  assert.equal((await request('/api/pages/c','PUT',payload('c',0,'t'))).status,400);
  assert.throws(()=>sqlite.prepare('UPDATE pages SET parent_id=? WHERE id=?').run('b','a'),/cycle/);
});
test('MCP exposes reads to student but teacher mutations require separate bearer',async()=>{
  const {env}=setup();
  const req=(name:string,token?:string)=>new Request('https://notebook.test/mcp',{method:'POST',headers:{'content-type':'application/json','oai-authenticated-user-id':'student',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{title:'Fixture',text:'Fixture only'}}})});
  const denied=await (await handleMcp(req('write_teacher_page'),env)).json() as {result:{isError:boolean}};
  assert.equal(denied.result.isError,true);
  const accepted=await (await handleMcp(req('write_teacher_page','test-only-teacher-credential'),env)).json() as {result:{isError?:boolean}};
  assert.equal(accepted.result.isError,undefined);
  assert.equal(hasTeacherAccess(req('x','wrong'),env),false);
});
test('hosted anonymous requests have no localhost auth fallback',async()=>{
  const {env}=setup(); env.NOTEBOOK_LOCAL_PREVIEW='1';
  assert.equal((await handleApi(new Request('https://notebook.test/api/notebook'),env)).status,401);
  assert.equal((await handleApi(new Request('http://localhost:5173/api/notebook'),env)).status,200);
});
test('correction validation rejects overlaps and unmatched quotes',()=>{
  assert.throws(()=>validateCorrections('abc',[{id:'a',start:0,end:2,quote:'ab',replacement:'x',explanation:''},{id:'b',start:1,end:3,quote:'bc',replacement:'y',explanation:''}]),/overlap/);
});
test('stdio MCP catalog matches the server tool schemas',()=>{
  assert.deepEqual(JSON.parse(readFileSync(new URL('../lib/mcp-tools.json',import.meta.url),'utf8')),toolsList);
});

test('selection submissions retain full context, round-trip their target, and include target in retry identity',async()=>{
  const {request,env}=setup();
  const snapshot=textDocument('日本語😀を勉強する。別の文。');
  const text=documentText(snapshot);
  await request('/api/pages/selected','PUT',payload(text));
  const start=text.indexOf('勉強');
  const target={start,end:start+2,quote:'勉強'};
  const submission={id:'selected-r1',snapshot,sources:[],target};
  assert.equal((await request('/api/pages/selected/reviews','POST',submission)).status,200);
  assert.equal((await request('/api/pages/selected/reviews','POST',submission)).status,200);
  const other={start:0,end:3,quote:'日本語'};
  assert.equal((await request('/api/pages/selected/reviews','POST',{...submission,target:other})).status,409);
  assert.equal((await request('/api/pages/selected/reviews','POST',{...submission,id:'selected-r2',target:other})).status,200);
  const page=(await allPages(env)).find(p=>p.id==='selected')!;
  assert.equal(page.reviews.length,2);
  assert.deepEqual(page.reviews.find(r=>r.id==='selected-r1')!.target,target);
  assert.equal(page.reviews[0].snapshotText,text);
  const queue=await runTool(env,'list_review_queue',{},false) as {review:{target:unknown}}[];
  assert.equal(queue.length,2);
  assert.ok(queue.some(item=>JSON.stringify(item.review.target)===JSON.stringify(target)));
});

test('server deduplicates pending live passage coverage despite seeded JSON, prefix edits, sources and subranges',async()=>{
  const {request,env}=setup(),text='cat | cat',snapshot=textDocument(text);
  await request('/api/pages/coverage','PUT',payload(text));
  const submit=(id:string,snapshot:DocNode,target:{start:number;end:number;quote:string},sources:unknown[]=[])=>request('/api/pages/coverage/reviews','POST',{id,snapshot,target,sources});
  assert.equal((await submit('first',snapshot,{start:0,end:3,quote:'cat'})).status,200);
  const seeded:DocNode={type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['first:marked']}},content:[{type:'paragraph',content:[{type:'text',text:'new '},{type:'text',text:'cat',marks:[{type:'reviewAnchor',attrs:{reviewId:'first'}}]},{type:'text',text:' | cat'}]}]};
  const current={...payload('',1),content:seeded};assert.equal((await request('/api/pages/coverage','PUT',current)).status,200);
  assert.equal((await submit('again',seeded,{start:4,end:7,quote:'cat'},[{id:'source',title:'More context',type:'text',text:'Fixture.'}])).status,200);
  assert.equal((await submit('part',seeded,{start:5,end:7,quote:'at'})).status,200);
  let page=(await allPages(env)).find(page=>page.id==='coverage')!;
  assert.equal(page.reviews.length,1);
  assert.equal((await submit('other-location',seeded,{start:10,end:13,quote:'cat'})).status,200);
  page=(await allPages(env)).find(page=>page.id==='coverage')!;assert.equal(page.reviews.length,2);
  const removed=textDocument('new cat | cat');removed.attrs={annotations:{version:1,initializedReviewIds:['first:marked']}};
  assert.equal((await submit('retyped',removed,{start:4,end:7,quote:'cat'})).status,200);
  page=(await allPages(env)).find(page=>page.id==='coverage')!;assert.equal(page.reviews.length,3);
  const invalidReuse=await submit('first',seeded,{start:4,end:7,quote:'cat'});assert.equal(invalidReuse.status,409,'coverage cannot mask reuse of an existing ID for different content');
});

test('server pending coverage uses unseeded exact text, unions adjacent targets, and permits completed passages again',async()=>{
  const {request,env}=setup(),text='abcdefghij',snapshot=textDocument(text);
  await request('/api/pages/union','PUT',payload(text));
  for(const [id,start,end] of [['left',0,5],['right',5,10]] as const){
    assert.equal((await request('/api/pages/union/reviews','POST',{id,snapshot,sources:[],target:{start,end,quote:text.slice(start,end)}})).status,200);
  }
  const styled=structuredClone(snapshot);styled.content![0].content![0].marks=[{type:'bold'}];
  const submission={id:'covered',snapshot:styled,sources:[],target:{start:0,end:10,quote:text}};
  assert.equal((await request('/api/pages/union/reviews','POST',submission)).status,200);
  let page=(await allPages(env)).find(page=>page.id==='union')!;assert.equal(page.reviews.length,2);
  for(const review of page.reviews)await runTool(env,'review_page',{pageId:page.id,reviewId:review.id,snapshotHash:review.snapshotHash,corrections:[]},true);
  assert.equal((await request('/api/pages/union/reviews','POST',submission)).status,200);
  page=(await allPages(env)).find(page=>page.id==='union')!;assert.equal(page.reviews.length,3);
});

test('teacher corrections cannot escape a selected passage while legacy reviews stay readable',async()=>{
  const {request,env}=setup();
  const snapshot=textDocument('趣味は読書です。別の文。'),text=documentText(snapshot);
  await request('/api/pages/selected','PUT',payload(text));
  const start=text.indexOf('読書'),target={start,end:start+2,quote:'読書'};
  await request('/api/pages/selected/reviews','POST',{id:'selected-r',snapshot,sources:[],target});
  const review=(await allPages(env)).find(p=>p.id==='selected')!.reviews[0];
  const args={pageId:'selected',reviewId:review.id,snapshotHash:review.snapshotHash};
  await assert.rejects(()=>runTool(env,'review_page',{...args,corrections:[{id:'outside',start:0,end:2,quote:'趣味',replacement:'x',explanation:'Test fixture.'}]},true),/within the selected/);
  await runTool(env,'review_page',{...args,corrections:[{id:'inside',start,end:start+2,quote:'読書',replacement:'料理',explanation:'Test fixture.'}]},true);
  const page=(await allPages(env)).find(p=>p.id==='selected')!;
  assert.equal(documentText(page.content),text);
  assert.deepEqual(page.reviews[0].target,target);
  await request('/api/pages/selected/reviews','POST',{id:'legacy-r',snapshot,sources:[]});
  assert.equal((await allPages(env)).find(p=>p.id==='selected')!.reviews.find(r=>r.id==='legacy-r')!.target,undefined);
});

test('review selections reject stale quotes, empty ranges, and split UTF-16 characters',async()=>{
  const {request}=setup();
  const snapshot=textDocument('日本語😀です。'),text=documentText(snapshot);
  await request('/api/pages/selected','PUT',payload(text));
  const emoji=text.indexOf('😀');
  for (const target of [{start:0,end:1,quote:'違う'},{start:0,end:0,quote:''},{start:emoji,end:emoji+1,quote:text.slice(emoji,emoji+1)},{start:0,end:text.length+1,quote:text}]) {
    assert.equal((await request('/api/pages/selected/reviews','POST',{id:crypto.randomUUID(),snapshot,sources:[],target})).status,400);
  }
  assert.deepEqual(validateReviewTarget(text,{start:emoji,end:emoji+2,quote:'😀'}),{start:emoji,end:emoji+2,quote:'😀'});
});

test('selected text styles accept only bounded font sizes and literal hex colors',()=>{
  const styled=(type:string,attrs:Record<string,unknown>):DocNode=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'日本語',marks:[{type,attrs}]}]}]});
  assert.doesNotThrow(()=>validateDocument(styled('textStyle',{color:'#aabbCC',fontSize:'22px'})));
  assert.doesNotThrow(()=>validateDocument(styled('textStyle',{color:null,fontSize:null})));
  assert.doesNotThrow(()=>validateDocument(styled('highlight',{color:'#ffe8a1'})));
  for (const attrs of [{color:'red'},{color:'url(https://evil.test)'},{color:'#abc'},{fontSize:'100px'},{fontSize:'22px;position:fixed'},{fontSize:'7px'},{fontSize:'37px'},{fontSize:'08px'},{fontSize:'8.5px'},{style:'background:red'}]) assert.throws(()=>validateDocument(styled('textStyle',attrs)));
  for (let size=8;size<=36;size++) assert.doesNotThrow(()=>validateDocument(styled('textStyle',{fontSize:`${size}px`})));
  assert.throws(()=>validateDocument(styled('highlight',{color:'#ffe8a1',fontSize:'22px'})));
  for (const fontFamily of ['handwriting','serif','sans',null]) assert.doesNotThrow(()=>validateDocument(styled('textStyle',{fontFamily})));
  for (const fontFamily of ['Comic Sans','serif;position:fixed','url(https://evil.test)','']) assert.throws(()=>validateDocument(styled('textStyle',{fontFamily})));
});

test('student decoration colors persist independently and invalid line-style attrs are rejected',async()=>{
  const {request}=setup();
  const content={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'color sample',marks:[
    {type:'textStyle',attrs:{color:'#26231f'}},
    {type:'underline',attrs:{color:'#9f2923'}},
    {type:'strike',attrs:{color:'#337ea9'}},
  ]}]}]};
  const body={...payload('unused'),content};
  assert.equal((await request('/api/pages/decoration-colors','PUT',body)).status,200);
  let notebook=await (await request('/api/notebook')).json() as {pages:{id:string;content:DocNode}[]};
  assert.deepEqual(notebook.pages.find(page=>page.id==='decoration-colors')!.content,content);
  const changed=structuredClone(content);changed.content[0].content[0].marks[1].attrs.color='#448361';
  assert.equal((await request('/api/pages/decoration-colors','PUT',{...body,baseRevision:1,content:changed})).status,200);
  notebook=await (await request('/api/notebook')).json() as {pages:{id:string;content:DocNode}[]};
  const marks=notebook.pages.find(page=>page.id==='decoration-colors')!.content.content![0].content![0].marks!;
  assert.equal(marks.find(mark=>mark.type==='textStyle')!.attrs!.color,'#26231f');
  assert.equal(marks.find(mark=>mark.type==='underline')!.attrs!.color,'#448361');
  assert.equal(marks.find(mark=>mark.type==='strike')!.attrs!.color,'#337ea9');
  for(const type of ['underline','strike']){
    const doc=(attrs:Record<string,unknown>)=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'x',marks:[{type,attrs}]}]}]});
    assert.doesNotThrow(()=>validateDocument(doc({color:null})));
    for(const attrs of [{color:'red'},{color:'#abc'},{color:'url(https://evil.test)'},{color:'#ff0000;position:fixed'},{color:'#ff0000',fontSize:'20px'},{color:'#ff0000',style:'color:blue'}])assert.throws(()=>validateDocument(doc(attrs)));
  }
});

test('persisted correction marks and point atoms require real immutable teacher references; removal and undo round-trip',async()=>{
  const {request,env}=setup();
  await request('/api/pages/anchored','PUT',payload('cat'));
  await request('/api/pages/anchored/reviews','POST',{id:'r_anchor',snapshot:textDocument('cat'),sources:[],target:{start:0,end:3,quote:'cat'}});
  const submission=(await allPages(env)).find(p=>p.id==='anchored')!.reviews[0];
  await runTool(env,'review_page',{pageId:'anchored',reviewId:'r_anchor',snapshotHash:submission.snapshotHash,corrections:[{id:'c_word',start:0,end:3,quote:'cat',replacement:'dog',explanation:'Fixture.'},{id:'c_point',start:3,end:3,quote:'',replacement:'!',explanation:'Fixture insertion.'}]},true);
  const content:DocNode={type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['r_anchor:marked','r_anchor:reviewed']}},content:[{type:'paragraph',content:[{type:'text',text:'cat',marks:[{type:'correctionAnchor',attrs:{reviewId:'r_anchor',correctionId:'c_word'}},{type:'reviewAnchor',attrs:{reviewId:'r_anchor'}}]},{type:'correctionPoint',attrs:{reviewId:'r_anchor',correctionId:'c_point'}}]}]};
  assert.equal((await request('/api/pages/anchored','PUT',{...payload('cat',1),content})).status,200);
  const removed:DocNode={...textDocument('cat again'),attrs:content.attrs};
  assert.equal((await request('/api/pages/anchored','PUT',{...payload('cat again',2),content:removed})).status,200);
  assert.equal((await request('/api/pages/anchored','PUT',{...payload('cat',3),content})).status,200);
  assert.equal(documentText((await allPages(env)).find(p=>p.id==='anchored')!.content),'cat');
  assert.equal((await request('/api/pages/other','PUT',{...payload('cat'),content})).status,400);
  const forged=structuredClone(content);forged.content![0].content![0].marks![0].attrs!.correctionId='invented';
  assert.equal((await request('/api/pages/anchored','PUT',{...payload('cat',4),content:forged})).status,400);
  const stale=structuredClone(content);stale.content![0].content![0].text='cow';
  assert.equal((await request('/api/pages/anchored','PUT',{...payload('cow',4),content:stale})).status,400);
});

test('pending student anchors can save before their review job, but cannot claim reviewed outcomes',async()=>{
  const {request}=setup();
  const content:DocNode={type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['offline_pending:marked']}},content:[{type:'paragraph',content:[{type:'text',text:'A pending passage.',marks:[{type:'reviewAnchor',attrs:{reviewId:'offline_pending'}}]}]}]};
  assert.equal((await request('/api/pages/pending','PUT',{...payload('A pending passage.'),content})).status,200);
  assert.equal((await request('/api/pages/pending/reviews','POST',{id:'offline_pending',snapshot:content,sources:[],target:{start:0,end:18,quote:'A pending passage.'}})).status,200);
  const forged=structuredClone(content);forged.attrs!.annotations={version:1,initializedReviewIds:['offline_pending:reviewed']};
  assert.equal((await request('/api/pages/pending','PUT',{...payload('A pending passage.',1),content:forged})).status,400);
  assert.throws(()=>validateDocument({type:'doc',content:[{type:'correctionPoint',attrs:{reviewId:'offline_pending',correctionId:'x'}}]}));
  assert.throws(()=>validateDocument({type:'doc',content:[{type:'paragraph',content:[{type:'correctionPoint',attrs:{reviewId:'x',correctionId:'x',replacement:'fake'}}]}]}));
});

test('leaf nodes cannot hide annotation references outside the binding collector',()=>{
  const hidden:DocNode={type:'paragraph',content:[{type:'correctionPoint',attrs:{reviewId:'unknown_review',correctionId:'unknown_correction'}}]};
  for (const type of ['text','hardBreak','horizontalRule','image','correctionPoint']) {
    const leaf:DocNode={type,content:[hidden],...(type==='text'?{text:'visible'}:{}),...(type==='image'?{attrs:{src:'/api/files/fixture'}}:{}),...(type==='correctionPoint'?{attrs:{reviewId:'known',correctionId:'known'}}:{})};
    assert.throws(()=>validateDocument({type:'doc',content:[{type:'paragraph',content:[leaf]}]}),/Leaf document nodes/);
  }
  assert.throws(()=>validateDocument({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'plain',content:[]}]}]}),/Leaf document nodes/);
});

test('legacy reviews and annotation references survive canvas wrapping and spatial edits through the API',async()=>{
  const {request,env}=setup();
  const snapshot=textDocument('猫です。');
  await request('/api/pages/canvas-page','PUT',{...payload('猫です。'),content:snapshot});
  await request('/api/pages/canvas-page/reviews','POST',{id:'canvas-review',snapshot,sources:[],target:{start:0,end:1,quote:'猫'}});
  const submission=(await allPages(env)).find(p=>p.id==='canvas-page')!.reviews[0];
  await runTool(env,'review_page',{pageId:'canvas-page',reviewId:submission.id,snapshotHash:submission.snapshotHash,corrections:[{id:'word',start:0,end:1,quote:'猫',replacement:'犬',explanation:'Canvas fixture.'}]},true);
  const canvas=ensureCanvasDocument(snapshot,{regionId:'00000000-0000-4000-8000-000000000001'});
  canvas.attrs!.annotations={version:1,initializedReviewIds:['canvas-review:marked','canvas-review:reviewed']};
  canvas.attrs!.canvas={version:1,rectangles:[{id:'00000000-0000-4000-8000-000000000002',x:20,row:2,width:60,heightRows:3}]};
  canvas.content![0].attrs={...canvas.content![0].attrs,x:100,row:8,width:400};
  canvas.content![0].content![0].content=[{type:'text',text:'猫',marks:[{type:'correctionAnchor',attrs:{reviewId:'canvas-review',correctionId:'word'}},{type:'reviewAnchor',attrs:{reviewId:'canvas-review'}}]},{type:'text',text:'です。'}];
  assert.equal((await request('/api/pages/canvas-page','PUT',{...payload('猫です。',1),content:canvas})).status,200);
  const stored=(await allPages(env)).find(p=>p.id==='canvas-page')!;
  assert.equal(documentText(stored.content),'猫です。');
  assert.equal(stored.content.content![0].attrs!.row,8);
  assert.deepEqual(stored.content.attrs!.canvas,canvas.attrs!.canvas);
  assert.deepEqual(stored.reviews[0].snapshot,snapshot);
  assert.equal(stored.reviews[0].snapshotHash,submission.snapshotHash);
  assert.deepEqual(activeCorrections(stored.content,stored.reviews).map(c=>({start:c.start,end:c.end,quote:c.quote})),[{start:0,end:1,quote:'猫'}]);
  const flat=flattenCanvasDocument(stored.content);
  assert.equal((await request('/api/pages/canvas-page','PUT',{...payload('猫です。',2),content:flat})).status,200);
  const compatible=(await allPages(env)).find(p=>p.id==='canvas-page')!;
  assert.equal(compatible.content.content!.some(node=>node.type==='canvasRegion'),false);
  assert.deepEqual(compatible.reviews[0].snapshot,snapshot);
  assert.equal(compatible.reviews[0].snapshotHash,submission.snapshotHash);
  assert.deepEqual(ensureCanvasDocument(compatible.content),stored.content);
});

test('mixed main-flow and floating storage keeps ordinary text, review offsets and immutable snapshots',async()=>{
  const {request,env}=setup();
  const snapshot=textDocument('Main\n\nFloat');
  snapshot.attrs={canvas:{version:2,rectangles:[],flowBlockCount:1,regions:[{id:'00000000-0000-4000-8000-000000000001',x:200,row:4,width:400,blockCount:1}]}};
  assert.equal((await request('/api/pages/mixed','PUT',{...payload('Main\n\nFloat'),content:snapshot})).status,200);
  await request('/api/pages/mixed/reviews','POST',{id:'mixed-review',snapshot,sources:[],target:{start:6,end:11,quote:'Float'}});
  const submission=(await allPages(env)).find(p=>p.id==='mixed')!.reviews[0];
  await runTool(env,'review_page',{pageId:'mixed',reviewId:submission.id,snapshotHash:submission.snapshotHash,corrections:[{id:'word',start:6,end:11,quote:'Float',replacement:'Floating',explanation:'Fixture.'}]},true);
  const view=ensureNotebookDocument(snapshot);
  view.attrs!.annotations={version:1,initializedReviewIds:['mixed-review:marked','mixed-review:reviewed']};
  view.content![1].attrs!.row=8;
  view.content![1].content![0].content![0].marks=[{type:'correctionAnchor',attrs:{reviewId:'mixed-review',correctionId:'word'}},{type:'reviewAnchor',attrs:{reviewId:'mixed-review'}}];
  const flat=flattenNotebookDocument(view);
  assert.equal((await request('/api/pages/mixed','PUT',{...payload('Main\n\nFloat',1),content:flat})).status,200);
  const stored=(await allPages(env)).find(p=>p.id==='mixed')!;
  assert.deepEqual(stored.content.content!.map(node=>node.type),['paragraph','paragraph']);
  assert.deepEqual(stored.reviews[0].snapshot,snapshot);assert.equal(stored.reviews[0].snapshotHash,submission.snapshotHash);
  assert.deepEqual(activeCorrections(stored.content,stored.reviews).map(c=>[c.start,c.end,c.quote]),[[6,11,'Float']]);
  assert.deepEqual(ensureNotebookDocument(stored.content),view);
});
