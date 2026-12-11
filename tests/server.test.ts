import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleApi, handleMcp, allPages, runTool, hasTeacherAccess, toolsList, type NotebookEnv } from '../lib/server.ts';
import { textDocument, documentText, hashDocument, validateCorrections } from '../lib/model.ts';
function setup() {
  const sqlite=new DatabaseSync(':memory:');
  for (const name of ['0000_notebook.sql','0001_hierarchy.sql']) sqlite.exec(readFileSync(new URL(`../drizzle/${name}`,import.meta.url),'utf8'));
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
