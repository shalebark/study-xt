import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { connection } from './teacher-client.mjs';
const local=process.argv.includes('--local');
const folder=resolve(process.argv.find(v=>v.startsWith('--folder='))?.slice(9)||'../../podcasts/lets-talk-in-japanese-004');
const raw=JSON.parse(readFileSync(resolve(folder,'transcript.json'),'utf8'));
const c=connection(local);
async function call(path,init={}) {
  const response=await fetch(c.origin+path,{...init,headers:{...c.headers,...init.headers}});
  if (!response.ok) throw new Error(`Import failed (${response.status}): ${await response.text()}`);
  return response.json();
}
const {pages}=await call('/api/notebook');
const page=pages.find(p=>p.id==='first-page'&&!p.archived)||pages.find(p=>p.section==='student'&&!p.archived);
if (!page) throw new Error('Create a student page before importing.');
const audio=await call('/api/uploads',{method:'POST',headers:{'Content-Type':'audio/mpeg','X-Filename':'episode004.mp3','X-Upload-Id':'pilot-audio-v1'},body:readFileSync(resolve(folder,'episode004.mp3'))});
const sources=page.sources.filter(s=>!['pilot-audio','pilot-transcript'].includes(s.id));
sources.push({id:'pilot-transcript',title:'趣味 · Japanese transcript',type:'text',text:raw.text,segments:raw.segments.map(({start,end,text})=>({start,end,text})),provenance:`Let's Talk in Japanese! episode004「趣味(N4)」. Original local machine transcription; not manually verified. ${raw.model} @ ${raw.model_revision}. Source: ${raw.spotify_url}`});
sources.push({id:'pilot-audio',title:'趣味 · Episode audio',type:'audio',url:audio.url,mime:'audio/mpeg',provenance:`Original publisher audio from public RSS. ${raw.source_audio_url}`});
await call(`/api/pages/${page.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseRevision:page.revision,title:page.title,parentId:page.parentId,content:page.content,sources,archived:page.archived})});
console.log(`Imported the real pilot transcript and audio into the ${local?'local':'private hosted'} notebook. Learner writing was preserved.`);
