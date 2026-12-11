"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Headphones, Image as ImageIcon, Paperclip, Plus, Search, Trash2, Upload, X } from "lucide-react";
import type { Page, Source } from "@/lib/model";
import { addBlob, getBlob } from "@/lib/store";

function sourceIcon(source:Source,size=18){return source.type==="audio"?<Headphones size={size}/>:source.type==="image"?<ImageIcon size={size}/>:<FileText size={size}/>;}
function stamp(value:number){const minutes=Math.floor(value/60);return `${minutes}:${Math.floor(value%60).toString().padStart(2,"0")}`;}

export default function SourcesPanel({page,readOnly,onChange,onClose}:{page:Page;readOnly:boolean;onChange:(sources:Source[])=>Promise<void>;onClose:()=>void}){
  const [activeId,setActiveId]=useState<string|null>(page.sources[0]?.id??null);
  const [adding,setAdding]=useState(false);
  const [mode,setMode]=useState<"text"|"file">("text");
  const [title,setTitle]=useState("");const [text,setText]=useState("");
  const [query,setQuery]=useState("");const [error,setError]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [assetUrl,setAssetUrl]=useState<string|null>(null);
  const [currentTime,setCurrentTime]=useState(0);
  const fileInput=useRef<HTMLInputElement>(null);const audio=useRef<HTMLAudioElement>(null);const closeButton=useRef<HTMLButtonElement>(null);
  const source=page.sources.find(s=>s.id===activeId)??page.sources[0];
  const assetSource=source?.type==="text"&&source.segments?.length?page.sources.find(s=>s.type==="audio")??source:source;
  useEffect(()=>{if(window.matchMedia("(max-width: 950px)").matches)closeButton.current?.focus();},[]);
  useEffect(()=>{setActiveId(page.sources[0]?.id??null);setQuery("");setAdding(false);setError(null);},[page.id]);
  useEffect(()=>{
    let disposed=false;let objectUrl:string|undefined;
    setAssetUrl(assetSource?.url??null);setCurrentTime(0);
    if(assetSource?.localBlobId)getBlob(assetSource.localBlobId).then(blob=>{if(blob&&!disposed){objectUrl=URL.createObjectURL(blob);setAssetUrl(objectUrl);}}).catch(()=>{if(!disposed&&!assetSource.url)setError("This attachment could not be opened on this device.");});
    return()=>{disposed=true;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[assetSource?.id,assetSource?.url,assetSource?.localBlobId]);
  const segments=useMemo(()=>source?.segments?.filter(s=>!query||s.text.toLocaleLowerCase().includes(query.toLocaleLowerCase()))??[],[source?.segments,query]);
  async function attachFile(file:File){
    if(file.size>20*1024*1024){setError("Choose a file smaller than 20 MB.");return;}
    setBusy(true);setError(null);
    try{
      const id=crypto.randomUUID();let next:Source;
      const ext=file.name.split(".").at(-1)?.toLowerCase();
      if(file.type.startsWith("text/")||["txt","md","json","srt","vtt"].includes(ext??"")){
        if(file.size>1_000_000)throw new Error("Text sources can be up to 1 MB.");
        const raw=await file.text();if(raw.length>400_000)throw new Error("Text sources can contain up to 400,000 characters.");next={id,title:file.name,type:"text",text:raw,mime:file.type||"text/plain"};
        if(ext==="json"){try{const parsed=JSON.parse(raw);if(typeof parsed.text==="string")next.text=parsed.text;if(Array.isArray(parsed.segments))next.segments=parsed.segments.filter((s:unknown)=>!!s&&typeof s==="object"&&typeof(s as {text?:unknown}).text==="string"&&typeof(s as {start?:unknown}).start==="number"&&typeof(s as {end?:unknown}).end==="number").map((s:{start:number;end:number;text:string})=>({start:s.start,end:s.end,text:s.text}));}catch{/* Keep JSON readable as plain text if it is not a transcript. */}}
      }else{
        const type=file.type.startsWith("audio/")||["mp3","m4a","wav","ogg"].includes(ext??"")?"audio":file.type.startsWith("image/")?"image":ext==="pdf"?"pdf":null;
        if(!type)throw new Error("Choose text, a transcript, audio, an image, or a PDF.");
        next={id,title:file.name,type,mime:file.type,localBlobId:await addBlob(file)};
      }
      await onChange([...page.sources,next]);setActiveId(id);setAdding(false);
    }catch(e){setError(e instanceof Error?e.message:"Could not attach this file.");}finally{setBusy(false);if(fileInput.current)fileInput.current.value="";}
  }
  async function attachText(){
    if(!text.trim())return;setBusy(true);setError(null);
    try{const next:Source={id:crypto.randomUUID(),title:title.trim()||"Text source",type:"text",text};await onChange([...page.sources,next]);setActiveId(next.id);setTitle("");setText("");setAdding(false);}catch(e){setError(e instanceof Error?e.message:"Could not save this source.");}finally{setBusy(false);}
  }
  const hasAudio=assetSource?.type==="audio";
  return <aside className="sources-panel" aria-label="Sources" onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();onClose();}}}>
    <div className="sources-heading"><div><span className="eyebrow">Beside your writing</span><h2><Paperclip size={18}/>Sources <span className="quiet-count">{page.sources.length}</span></h2></div><button ref={closeButton} className="icon-button" onClick={onClose} aria-label="Close sources"><X size={19}/></button></div>
    <div className="sources-scroll">
      {page.sources.length>0&&<div className="source-list">{page.sources.map(s=><button key={s.id} className={`source-item ${s.id===source?.id?"active":""}`} onClick={()=>{setActiveId(s.id);setQuery("");setAdding(false);setError(null);}} aria-pressed={s.id===source?.id}>{sourceIcon(s)}<span><strong>{s.title}</strong><small>{s.segments?.length?"Transcript":s.type==="audio"?"Audio":s.type==="pdf"?"PDF":s.type==="image"?"Image":"Text source"}</small></span></button>)}</div>}
      {!readOnly&&<button className={`add-source-button ${adding?"active":""}`} onClick={()=>{setAdding(!adding);setError(null);}}><Plus size={16}/>{adding?"Cancel new source":"Add a source"}</button>}
      {adding&&!readOnly&&<div className="source-composer"><div className="segmented-control"><button aria-pressed={mode==="text"} onClick={()=>setMode("text")}><FileText size={15}/>Paste text</button><button aria-pressed={mode==="file"} onClick={()=>setMode("file")}><Upload size={15}/>Upload</button></div>{mode==="text"?<><label className="field-label" htmlFor="source-title">Title</label><input id="source-title" value={title} onChange={e=>setTitle(e.target.value)} maxLength={150} placeholder="e.g. Episode transcript"/><label className="field-label" htmlFor="source-text">Source text · up to 400,000 characters</label><textarea id="source-text" rows={9} value={text} onChange={e=>setText(e.target.value)} maxLength={400_000} placeholder="Paste a transcript, an excerpt, or some context…"/><button className="primary-button full-width" disabled={!text.trim()||busy} onClick={attachText}>{busy?"Saving…":"Attach text"}</button></>:<><input ref={fileInput} type="file" className="sr-only" accept=".txt,.md,.json,.srt,.vtt,.pdf,audio/*,image/*" onChange={e=>{const file=e.target.files?.[0];if(file)void attachFile(file);}}/><button className="upload-area" disabled={busy} onClick={()=>fileInput.current?.click()}><Upload size={24}/><strong>{busy?"Attaching…":"Choose a file"}</strong><span>Text, transcripts, audio, images or PDF<br/>Up to 20 MB · text up to 1 MB / 400,000 characters</span></button></>}</div>}
      {error&&<p className="inline-error" role="alert">{error}</p>}
      {!adding&&source&&<div className="source-detail"><div className="source-detail-heading"><h3>{source.title}</h3>{!readOnly&&<button className="icon-button subtle-danger" aria-label={`Remove ${source.title} from this page`} title="Remove source from this page" onClick={async()=>{try{await onChange(page.sources.filter(s=>s.id!==source.id));}catch(e){setError(e instanceof Error?e.message:"Could not remove source.");}}}><Trash2 size={15}/></button>}</div>{source.provenance&&<details className="source-provenance"><summary>{/machine transcription|not manually verified|unverified/i.test(source.provenance)?"Unverified transcript · Source details":"Source details"}</summary><p>{source.provenance}</p></details>}
        {hasAudio&&assetUrl&&<audio ref={audio} className="source-audio" controls preload="metadata" src={assetUrl} onTimeUpdate={e=>setCurrentTime(e.currentTarget.currentTime)}/>}
        {source.type==="image"&&assetUrl&&<img className="source-image" src={assetUrl} alt={source.title}/>}
        {source.type==="pdf"&&assetUrl&&<div className="source-pdf-wrap"><iframe className="source-pdf" src={assetUrl} title={source.title} sandbox="allow-same-origin"/><a className="source-file-link" href={assetUrl} target="_blank" rel="noreferrer">Open PDF</a></div>}
        {source.segments?.length?<><div className="source-transcript-heading"><span className="eyebrow">Transcript</span><span className="subtle">{source.segments.length} passages</span></div><label className="source-search"><Search size={15}/><input aria-label="Find in transcript" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find in transcript…"/></label><div className="transcript-passages">{segments.map((segment,index)=><div key={`${segment.start}-${index}`} className={`transcript-passage ${hasAudio&&currentTime>=segment.start&&currentTime<segment.end?"playing":""}`}><button className="transcript-time" disabled={!hasAudio||!assetUrl} title={hasAudio?`Play from ${stamp(segment.start)}`:"Timestamp"} onClick={()=>{if(audio.current){audio.current.currentTime=segment.start;void audio.current.play().catch(()=>setError("Press play on the audio player to begin."));}}}>{stamp(segment.start)}</button><p lang="ja">{segment.text}</p></div>)}{!segments.length&&<p className="subtle">No matching passages.</p>}</div></>:source.text?<div className="source-text" lang="ja">{source.text}</div>:source.type==="audio"?<p className="subtle source-audio-hint">Listen beside your page. Add a transcript as another source whenever you have one.</p>:null}
      </div>}
      {!page.sources.length&&!adding&&<div className="sources-empty"><Paperclip size={30} strokeWidth={1.2}/><h3>Keep the context close.</h3><p>{readOnly?"Sources added by your teacher will appear here.":"Transcripts, readings and recordings live beside this page, so you can stay with your writing."}</p></div>}
    </div>
    <div className="sources-bottom"><span className="small-pencil-mark">✎</span><span>{readOnly?"These sources belong to your teacher’s page.":"Sources give your teacher the full picture."}</span></div>
  </aside>;
}
