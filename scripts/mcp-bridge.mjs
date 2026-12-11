import { createInterface } from 'node:readline';
import { teacherCall } from './teacher-client.mjs';
import { readFileSync } from 'node:fs';
const tools=JSON.parse(readFileSync(new URL('../lib/mcp-tools.json',import.meta.url),'utf8'));
// stdio MCP transport. Credentials stay in the ignored local connection file.
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
for await (const line of input) {
  if (!line.trim()) continue;
  let request;
  try {
    request=JSON.parse(line);
    if(request.id===undefined) continue;
    let result;
    if(request.method==='initialize') result={protocolVersion:request.params?.protocolVersion??'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'study-xt-teacher',version:'0.1.0'},instructions:'Teacher access. Preserve original writing; annotate exact submitted snapshots. Only record observed learner outcomes.'};
    else if(request.method==='server/discover') result={supportedVersions:['2026-07-28','2025-03-26'],capabilities:{tools:{}}};
    else if(request.method==='ping') result={};
    else if(request.method==='tools/list') result={tools};
    else if(request.method==='tools/call') {
      try {result=await teacherCall(request.params?.name,request.params?.arguments??{},process.env.NOTEBOOK_LOCAL==='1');}
      catch(e){result={isError:true,content:[{type:'text',text:e.message}]};}
    } else {process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32601,message:'Method not found.'}})+'\n');continue;}
    process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,result})+'\n');
  } catch(e) {
    if (request?.id!==undefined) process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32000,message:e.message}})+'\n');
    else process.stderr.write('Notebook bridge request failed.\n');
  }
}
