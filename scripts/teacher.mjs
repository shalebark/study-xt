import { teacherCall } from './teacher-client.mjs';
import { readFileSync } from 'node:fs';
const values=process.argv.slice(2);
const local=values.includes('--local');
const args=values.filter(v=>v!=='--local');
const [name='list_review_queue',file]=args;
try {
  const result=await teacherCall(name,file?JSON.parse(readFileSync(file,'utf8')):{},local);
  process.stdout.write(result.content.map(c=>c.text??'').join('\n')+'\n');
} catch(e) {process.stderr.write(e.message+'\n');process.exitCode=1;}
