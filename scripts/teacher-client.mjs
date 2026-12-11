import { readFileSync } from 'node:fs';
export function connection(local = process.env.NOTEBOOK_LOCAL === '1') {
  const config=JSON.parse(readFileSync(new URL('../.teacher-connection.json',import.meta.url),'utf8'));
  return {origin:local?'http://127.0.0.1:5173':config.origin,headers:{Authorization:`Bearer ${config.teacherToken}`,...(!local&&config.siteToken?{'OAI-Sites-Authorization':`Bearer ${config.siteToken}`}:{})}};
}
export async function teacherCall(name,args={},local=false) {
  const c=connection(local);
  // The hosted /mcp gateway expects platform OAuth. The credentialed bridge uses
  // the separate teacher REST surface, which accepts private service access.
  const response=await fetch(`${c.origin}/api/teacher`,{method:'POST',headers:{...c.headers,'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({name,arguments:args})});
  if (!response.ok) throw new Error(`Notebook access failed (${response.status}).`);
  const data=await response.json();
  if (data.error) throw new Error(typeof data.error==='string'?data.error:data.error.message);
  return {content:[{type:'text',text:JSON.stringify(data)}]};
}
