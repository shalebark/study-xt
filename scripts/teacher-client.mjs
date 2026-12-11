import { readFileSync } from 'node:fs';
export function connection(local = process.env.NOTEBOOK_LOCAL === '1') {
  const config=JSON.parse(readFileSync(new URL('../.teacher-connection.json',import.meta.url),'utf8'));
  return {origin:local?'http://127.0.0.1:5173':config.origin,headers:{Authorization:`Bearer ${config.teacherToken}`,...(!local&&config.siteToken?{'OAI-Sites-Authorization':`Bearer ${config.siteToken}`}:{})}};
}
export async function teacherCall(name,args={},local=false) {
  const c=connection(local);
  const response=await fetch(`${c.origin}/mcp`,{method:'POST',headers:{...c.headers,'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:crypto.randomUUID(),method:'tools/call',params:{name,arguments:args}})});
  if (!response.ok) throw new Error(`Notebook access failed (${response.status}).`);
  const data=await response.json();
  if (data.error) throw new Error(data.error.message);
  if (data.result?.isError) throw new Error(data.result.content?.map(c=>c.text??'').join('\n')||'Tool failed.');
  return data.result;
}
