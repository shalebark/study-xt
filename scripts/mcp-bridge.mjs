import { createInterface } from 'node:readline';
import { connection } from './teacher-client.mjs';
// stdio MCP transport. Credentials stay in the ignored local connection file.
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
for await (const line of input) {
  if (!line.trim()) continue;
  let request;
  try {
    request=JSON.parse(line);
    const c=connection();
    const response=await fetch(`${c.origin}/mcp`,{method:'POST',headers:{...c.headers,'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(request)});
    if (response.status===202) continue;
    if (!response.ok) throw new Error(`Notebook access failed (${response.status}).`);
    const result=await response.json();
    if (request.id!==undefined) process.stdout.write(JSON.stringify(result)+'\n');
  } catch(e) {
    if (request?.id!==undefined) process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32000,message:e.message}})+'\n');
    else process.stderr.write('Notebook bridge request failed.\n');
  }
}
