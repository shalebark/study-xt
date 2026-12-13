"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import {
  AudioLines, ChevronDown, FileText, Headphones, Image as ImageIcon, Link2, Maximize2, PanelRightClose,
  Pause, Play, Plus, Repeat1, Repeat, RotateCcw, RotateCw, Search, SkipBack, SkipForward,
  Trash2, Upload, X,
} from 'lucide-react';
import type { Page, Source } from '@/lib/model';
import { addBlob, getBlob, getPage } from '@/lib/store';
import {
  fileVersion, playbackLines, recordingFor, stamp, transcriptText, waveformPeaks,
  type Pairing, type Segment,
} from '@/lib/source-player';

type PagePlayerState = {
  sourceId?: string;
  positions: Map<string, number>;
  recordings: Map<string, Pairing>;
  speed: number;
};

// View preferences stay in the current notebook session, outside page data and review snapshots.
export function useSourceHistory(userId: string | null) {
  const history = useMemo(() => new Map<string, PagePlayerState>(), [userId]);
  useEffect(() => {
    for (const id of history.keys()) {
      const page = getPage(id);
      if (!page || page.archived) history.delete(id);
    }
  });
  return history;
}

interface SourcesProps {
  page: Page;
  readOnly: boolean;
  onChange: (sources: Source[]) => Promise<void>;
  onClose: () => void;
  onMinimize: () => void;
  onExpand: () => void;
  view: 'full' | 'mini' | 'closed';
  history?: ReturnType<typeof useSourceHistory>;
}

const noLines: Segment[] = [];
const isUnverified = (s: Source) => /machine transcription|not manually verified|unverified|\bASR\b/i.test(s.provenance ?? '');
const recordedName = (s: Source) => s.title.replace(/\.(mp3|m4a|wav|ogg|aac|flac|webm)$/i, '') || s.title;

// Using the transport with a pointer should leave the next keystroke in the note.
// Keyboard users can still tab to these controls and activate them normally.
function keepWriting(e: MouseEvent<HTMLElement>) {
  const active = document.activeElement;
  if (active instanceof HTMLElement && (active.isContentEditable || active.matches('.page-title'))) e.preventDefault();
}

function SourceIcon({ source }: { source: Source }) {
  const Icon = source.type === 'audio' ? Headphones : source.type === 'image' ? ImageIcon : FileText;
  return <Icon size={18} />;
}

async function importFile(file: File): Promise<Source> {
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose a file smaller than 20 MB.');
  const ext = file.name.split('.').at(-1)?.toLowerCase() ?? '';
  const base = { id: crypto.randomUUID(), title: file.name, mime: file.type };
  if (file.type.startsWith('text/') || ['txt', 'md', 'json', 'srt', 'vtt'].includes(ext)) {
    if (file.size > 1_000_000) throw new Error('Text sources can be up to 1 MB.');
    const raw = await file.text();
    if (raw.length > 400_000) throw new Error('Text sources can contain up to 400,000 characters.');
    return { ...base, type: 'text', mime: file.type || 'text/plain', ...transcriptText(raw, ext === 'json') };
  }
  const type = file.type.startsWith('audio/') || ['mp3', 'm4a', 'wav', 'ogg'].includes(ext) ? 'audio'
    : file.type.startsWith('image/') ? 'image' : ext === 'pdf' ? 'pdf' : null;
  if (!type) throw new Error('Choose text, a transcript, audio, an image, or a PDF.');
  return { ...base, type, localBlobId: await addBlob(file) };
}

function SourceComposer({ attach, busy }: { attach: (source: Promise<Source>) => void; busy: boolean }) {
  const [mode, setMode] = useState<'text' | 'file'>('text');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  return <div className="sp-form">
    <div className="sp-mode">
      <button aria-pressed={mode === 'text'} onClick={() => setMode('text')}><FileText size={16} />Paste text</button>
      <button aria-pressed={mode === 'file'} onClick={() => setMode('file')}><Upload size={16} />Upload</button>
    </div>
    {mode === 'text' ? <>
      <label>Title<input value={title} onChange={e => setTitle(e.target.value)} maxLength={150} placeholder="Episode transcript" /></label>
      <label>Source text · up to 400,000 characters
        <textarea rows={9} value={text} onChange={e => setText(e.target.value)} maxLength={400_000} placeholder="Paste a transcript, an excerpt, or some context…" />
      </label>
      <button className="sp-primary" disabled={!text.trim() || busy} onClick={() => attach(Promise.resolve({
        id: crypto.randomUUID(), title: title.trim() || 'Text source', type: 'text', text,
      }))}>{busy ? 'Saving…' : 'Attach text'}</button>
    </> : <>
      <input ref={input} type="file" hidden accept=".txt,.md,.json,.srt,.vtt,.pdf,audio/*,image/*" onChange={e => {
        const file = e.target.files?.[0];
        if (file) attach(importFile(file));
        e.target.value = '';
      }} />
      <button className="sp-upload" disabled={busy} onClick={() => input.current?.click()}>
        <Upload size={25} /><strong>{busy ? 'Attaching…' : 'Choose a file'}</strong>
        <span>Text, transcripts, audio, images or PDF<br />Up to 20 MB · text up to 1 MB / 400,000 characters</span>
      </button>
    </>}
  </div>;
}

// Resolve the local copy first. An upload acknowledgment must not replace a playing blob URL.
function useAsset(file: Source | undefined, online: boolean, retry: number) {
  const id = file?.localBlobId;
  const [local, setLocal] = useState<{ id: string; retry: number; url?: string; blob?: Blob }>();
  useEffect(() => {
    if (!id) { setLocal(undefined); return; }
    let disposed = false;
    let url: string | undefined;
    getBlob(id).then(blob => {
      if (disposed) return;
      if (blob) url = URL.createObjectURL(blob);
      setLocal({ id, retry, url, blob });
    }).catch(() => { if (!disposed) setLocal({ id, retry }); });
    return () => { disposed = true; if (url) URL.revokeObjectURL(url); };
  }, [id, retry]);
  const waiting = !!id && (local?.id !== id || local.retry !== retry);
  const cached = id && !waiting ? local : undefined;
  const remote = !waiting && online ? file?.url : undefined;
  return { url: cached?.url ?? remote, blob: cached?.blob, waiting, offline: !!file?.url && !online && !cached?.url };
}

// For small local clips only. Larger and streamed recordings retain the native seek range.
function Waveform({ blob, duration, progress }: { blob?: Blob; duration: number; progress: number }) {
  const [peaks, setPeaks] = useState<number[]>([]);
  useEffect(() => {
    setPeaks([]);
    if (!blob || !duration || duration > 180 || blob.size > 4 * 1024 * 1024 || !window.OfflineAudioContext) return;
    let disposed = false;
    const timer = window.setTimeout(async () => {
      try {
        const data = await blob.arrayBuffer();
        if (disposed) return;
        const clip = await new OfflineAudioContext(1, 1, 12000).decodeAudioData(data);
        if (!disposed) setPeaks(waveformPeaks(clip.getChannelData(0)));
      } catch { /* The native range also works with codecs Web Audio cannot decode. */ }
    }, 300);
    return () => { disposed = true; clearTimeout(timer); };
  }, [blob, duration]);
  return peaks.length ? <div className="sp-wave" aria-hidden="true">{peaks.map((peak, i) =>
    <i key={i} className={i / peaks.length < progress ? 'played' : ''} style={{ height: Math.max(2, peak * 34) }} />
  )}</div> : null;
}

function Provenance({ source }: { source: Source }) {
  return source.provenance ? <details className="sp-details">
    <summary>{isUnverified(source) ? 'Unverified' : 'Source details'}</summary>
    <p>{source.provenance}</p>
  </details> : null;
}

interface TranscriptProps {
  source: Source;
  current: number;
  duration: number;
  visible: boolean;
  playLine: (index: number) => void;
}

// A player tick only changes the range and time. Rebuild the transcript on line or filter changes.
const Transcript = memo(function Transcript({ source, current, duration, visible, playLine }: TranscriptProps) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState(false);
  const [manual, setManual] = useState(false);
  const [resume, setResume] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const findButton = useRef<HTMLButtonElement>(null);
  const segments = source.segments ?? noLines;
  const match = query.trim().toLocaleLowerCase();
  const results = useMemo(() => segments.map((s, i) => ({ ...s, i }))
    .filter(s => !match || s.text.toLocaleLowerCase().includes(match)), [match, segments]);
  const text = useMemo(() => !segments.length && match
    ? source.text?.split('\n').filter(line => line.toLocaleLowerCase().includes(match)).join('\n')
    : source.text, [match, segments.length, source.text]);

  useLayoutEffect(() => {
    if (!visible || manual || match) return;
    const node = list.current, line = node?.querySelector('[aria-current]');
    if (!node || !line) return;
    const area = node.getBoundingClientRect(), r = line.getBoundingClientRect();
    if (r.top < area.top || r.bottom > area.bottom - 6) node.scrollTop += r.top - area.top - area.height / 3;
  }, [current, visible, manual, match, resume]);
  function closeSearch() {
    setSearch(false); setQuery(''); findButton.current?.focus();
  }
  function detach() {
    if (segments.length && duration && list.current && list.current.scrollHeight > list.current.clientHeight) setManual(true);
  }
  return <section className="sp-transcript" aria-label={segments.length ? 'Transcript' : 'Source text'} onKeyDown={e => {
    if (search && e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.stopPropagation(); e.preventDefault(); closeSearch();
    }
  }}>
    <div className="sp-row">
      <strong title={source.title}>{segments.length ? 'Transcript' : 'Text'}</strong>
      <Provenance source={source} />
      <button ref={findButton} className="sp-find" aria-label={segments.length ? 'Search transcript' : 'Search text'} aria-expanded={search}
        onClick={() => {
          if (search) closeSearch();
          else { setSearch(true); requestAnimationFrame(() => field.current?.focus()); }
        }}><Search size={18} /></button>
    </div>
    {search && <label className="sp-search"><Search size={16} /><input ref={field} type="search"
      aria-label={segments.length ? 'Find in transcript' : 'Find in text'}
      placeholder={segments.length ? 'Find in transcript' : 'Find in text'} value={query}
      onChange={e => { setQuery(e.target.value); if (list.current) list.current.scrollTop = 0; }} /></label>}
    <div ref={list} className="sp-lines" tabIndex={0} onWheel={detach} onTouchMove={detach}
      onKeyDown={e => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) detach(); }}>
      {segments.length ? results.map(s => <div key={s.i} className="sp-line" aria-current={s.i === current ? 'true' : undefined}
        onClick={e => {
          if (s.start >= duration || (e.target as Element).closest('button')) return;
          const selection = window.getSelection();
          if (selection?.isCollapsed || !selection?.containsNode(e.currentTarget, true)) playLine(s.i);
        }}>
        <button aria-label={'Play from ' + stamp(s.start)} title={'Play from ' + stamp(s.start)}
          disabled={!duration || s.start >= duration} onClick={() => playLine(s.i)}>{stamp(s.start)}</button>
        <p lang="ja">{s.text}</p>
      </div>) : <p className="sp-text" lang="ja">{text}</p>}
      {match && !(segments.length ? results.length : text) && <p className="sp-message" role="status">No matching passages.</p>}
    </div>
    {duration > 0 && segments.length > 0 && (manual || match) && <button className="sp-return"
      onClick={() => { setManual(false); setQuery(''); setResume(r => r + 1); list.current?.focus({ preventScroll: true }); }}>
      Current line <AudioLines size={16} />
    </button>}
  </section>;
});

export default function SourcesPanel({ page, readOnly, onChange, onClose, view, onExpand, onMinimize, history }: SourcesProps) {
  const { sources } = page;
  const session = useMemo<PagePlayerState>(() => history?.get(page.id) ?? {
    positions: new Map(), recordings: new Map(), speed: 1,
  }, [page.id, history]);
  const [activeId, setActiveId] = useState(session.sourceId);
  const [opened, setOpened] = useState(view !== 'closed');
  const [panel, setPanel] = useState<'detail' | 'library' | 'add'>('detail');
  const [pairs, setPairs] = useState(session.recordings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [retry, setRetry] = useState(0);
  const [imageError, setImageError] = useState<string>();
  const [failed, setFailed] = useState('');
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(session.speed);
  const [loop, setLoop] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const picture = useRef<HTMLDialogElement>(null);
  const library = useRef<HTMLButtonElement>(null);

  const first = sources.find(s => s.segments?.length) ?? sources[0];
  const source = sources.find(s => s.id === activeId) ?? first;
  const lines = source?.segments ?? noLines;
  const recordings = useMemo(() => sources.filter(s => s.type === 'audio'), [sources]);
  const recording = useMemo(() => recordingFor(source, recordings, pairs.get(source?.id)), [source, recordings, pairs]);
  const version = recording ? fileVersion(recording) : '';
  const images = useMemo(() => sources.filter(s => s.type === 'image'), [sources]);
  const art = source?.type === 'image' ? source : recording && images.length === 1 ? images[0] : undefined;
  const attachment = source?.type === 'pdf' ? source : art;
  const media = useAsset(view === 'closed' ? undefined : recording, online, retry);
  const visual = useAsset(view === 'closed' ? undefined : attachment, online, retry);
  const pictureUrl = visual.url !== imageError ? visual.url : undefined;
  const readable = panel === 'detail' && view === 'full';
  const canPlay = !!media.url && !failed;
  const { current, previous, next, replay } = playbackLines(view === 'closed' ? noLines : lines, time);
  const repeated = loop === null ? undefined : lines[loop];
  const title = recording ? recordedName(recording) : source?.title;

  useEffect(() => {
    history?.set(page.id, session);
    session.sourceId = source?.id;
    session.recordings = pairs;
    session.speed = speed;
    for (const key of session.positions.keys()) {
      if (!recordings.some(file => fileVersion(file) === key)) session.positions.delete(key);
    }
    if ([...pairs.keys()].some(id => !sources.some(s => s.id === id))) {
      setPairs(new Map([...pairs].filter(([id]) => sources.some(s => s.id === id))));
    }
  }, [history, page.id, session, source?.id, sources, recordings, pairs, speed]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useLayoutEffect(() => {
    const player = audio.current;
    setTime(session.positions.get(version) ?? 0);
    setDuration(0); setPlaying(false); setFailed('');
    return () => {
      if (player && player.currentTime > 0 && !player.ended) session.positions.set(version, player.currentTime);
      player?.pause();
    };
  }, [version, media.url, session, retry]);
  useEffect(() => { setLoop(null); }, [source?.id, version]);
  useEffect(() => {
    if (view !== 'full') {
      setPanel('detail'); picture.current?.close();
    }
    if (view !== 'closed') setOpened(true);
  }, [view]);
  useEffect(() => {
    // The selected file may have been removed on another device while the player was minimized.
    if (view === 'mini' && !recording) onClose();
  }, [view, recording, onClose]);

  function play() {
    const player = audio.current;
    if (!player) return;
    player.play().catch(e => {
      if (audio.current === player && e.name !== 'AbortError') setFailed('Could not play this recording.');
    });
  }
  const goToLine = useCallback((index: number) => {
    const player = audio.current, line = lines[index];
    if (!player || !line || line.start >= player.duration) return;
    setLoop(old => old === null || line.end <= line.start ? null : index);
    player.currentTime = line.start; setTime(line.start); play();
  }, [lines]);

  // timeupdate alone is too sparse for short phrases. Re-arm at the line boundary on each seek.
  useEffect(() => {
    const player = audio.current;
    if (!playing || !player || !repeated || repeated.end <= repeated.start) return;
    const delay = (Math.min(repeated.end, duration) - player.currentTime) / speed * 1000;
    const timer = window.setTimeout(() => {
      if (!player.paused && !player.seeking && player.currentTime >= repeated.end - .025) player.currentTime = repeated.start;
    }, Math.max(0, delay));
    return () => clearTimeout(timer);
  }, [time, duration, speed, playing, repeated]);

  function selectSource(id: string) {
    setActiveId(id); setPanel('detail'); setError('');
    library.current?.focus({ preventScroll: true });
  }
  async function changeSource(pending: Promise<Source> | null, removeId?: string) {
    if (busy || readOnly) return;
    setBusy(true); setError('');
    try {
      const added = await pending;
      const latest = getPage(page.id)?.sources ?? sources;
      if (added && latest.length >= 60) throw new Error('A page can hold up to 60 sources.');
      const updated = added ? [...latest, added] : latest.filter(s => s.id !== removeId);
      await onChange(updated);
      if (added) {
        const texts = updated.filter(s => s.segments?.length);
        const paired = added.type === 'audio' && texts.length === 1 && !latest.some(s => s.type === 'audio');
        selectSource(paired ? texts[0].id : added.id);
      }
      else if (!updated.length) setPanel('detail');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update sources.');
    } finally { setBusy(false); }
  }
  function escape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.keyCode === 229 || picture.current?.open) return;
    e.stopPropagation();
    if (panel !== 'detail') {
      setPanel('detail'); setError(''); library.current?.focus();
    } else onClose();
  }
  function restart() { setFailed(''); setRetry(i => i + 1); }
  if (!opened && view === 'closed') return null;
  const toggle = <button className="sp-play" aria-label={playing ? 'Pause' : 'Play'} disabled={!canPlay}
    onClick={() => playing ? audio.current?.pause() : play()}>
    {playing ? <Pause size={20} /> : <Play size={20} />}
  </button>;
  const back = <button aria-label={lines.length ? 'Replay line' : 'Go back 10 seconds'} disabled={!canPlay || !duration}
    onClick={() => {
      if (lines.length) goToLine(replay);
      else if (audio.current) { audio.current.currentTime = Math.max(0, time - 10); play(); }
    }}><RotateCcw size={18} /></button>;
  const close = <button className="sp-close" aria-label={recording ? 'Close sources and pause' : 'Close sources'} title="Close sources"
    onClick={() => { audio.current?.pause(); onClose(); }}><X size={18} /></button>;
  const unplayable = media.offline ? 'Connect to play' : failed || 'Recording unavailable';
  const disabled = !canPlay || !duration;
  return <>
    <aside className="source-mini" aria-label="Compact player" hidden={view !== 'mini' || !recording}
      onKeyDown={escape} onMouseDown={keepWriting}>
      <button className="sp-reopen" aria-label="Reopen sources" onClick={onExpand}>
        {art && pictureUrl && <img src={pictureUrl} alt="" onError={() => setImageError(pictureUrl)} />}
        <span>{title}</span><time>{canPlay || media.waiting ? stamp(time) : unplayable}</time>
      </button>
      {back}{toggle}{close}
    </aside>
    <aside className="sources-panel sp-panel" aria-label="Sources" hidden={view !== 'full'} onKeyDown={escape}>
      <div className="sp-head">
        <button ref={library} className="sp-title" aria-expanded={panel === 'library'} onClick={() => {
          setPanel(panel === 'detail' ? 'library' : 'detail'); setError('');
        }}>Sources<ChevronDown size={15} /></button>
        {recording && <button className="sp-minimize" onClick={onMinimize} aria-label="Minimize" title="Keep listening">
          <PanelRightClose size={16} />Minimize
        </button>}
        {close}
      </div>
      {error && <p className="sp-error" role="alert">{error}</p>}
      {/* The same transport exposes browser volume and playback options in the library. */}
      {recording && media.url && <audio key={version + ':' + retry} ref={audio} hidden={panel !== 'library'} controls
        aria-label={recording.title} src={media.url} onRateChange={e => setSpeed(e.currentTarget.playbackRate)} preload="metadata"
        loop={!lines.length && loop !== null}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onLoadedMetadata={e => {
          const player = e.currentTarget;
          player.playbackRate = speed;
          const saved = session.positions.get(version) || 0;
          if (saved > 0 && saved < player.duration) player.currentTime = saved;
          setTime(player.currentTime);
        }}
        onDurationChange={e => { if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration); }}
        onTimeUpdate={e => {
          const player = e.currentTarget;
          if (repeated && !player.paused && !player.seeking && player.currentTime >= repeated.end) player.currentTime = repeated.start;
          session.positions.set(version, player.currentTime); setTime(player.currentTime);
        }}
        onEnded={() => {
          if (repeated && loop !== null) goToLine(loop);
          else { session.positions.delete(version); setPlaying(false); }
        }}
        onError={() => { setPlaying(false); setFailed('Could not load this recording.'); }}
      />}
      {panel === 'library' && <div className="sp-library">
        {sources.map(s => <div className="sp-item" key={s.id}>
          <button aria-current={s.id === source?.id ? 'true' : undefined} onClick={() => selectSource(s.id)}>
            <SourceIcon source={s} />
            <span>{s.title}<small>{s.segments?.length ? 'Transcript' : s.type === 'pdf' ? 'PDF' : s.type}</small></span>
          </button>
          {!readOnly && <button disabled={busy} aria-label={'Remove ' + s.title + ' from this page'} title="Remove source from this page"
            onClick={() => void changeSource(null, s.id)}><Trash2 size={16} /></button>}
        </div>)}
        {!readOnly && <button className="sp-add" onClick={() => setPanel('add')}><Plus size={17} />Add a source</button>}
        {!sources.length && readOnly && <p className="sp-message">No sources</p>}
      </div>}
      {panel === 'add' && !readOnly && <div className="sp-library">
        <button className="sp-add" onClick={() => { setPanel('library'); setError(''); }}><X size={16} />Cancel new source</button>
        <SourceComposer attach={p => void changeSource(p)} busy={busy} />
      </div>}
      <div className="sp-content" hidden={panel !== 'detail'}>
        {!source ? <div className="sp-empty">
          <p>No sources</p>
          {!readOnly && <button className="sp-add" onClick={() => setPanel('add')}><Plus size={17} />Add a source</button>}
        </div> : <>
          {art && pictureUrl && <button className={'sp-art' + (source.type === 'image' ? ' sp-original' : '')}
            aria-label={'Enlarge ' + art.title} onClick={() => picture.current?.showModal()}>
            <img src={pictureUrl} alt={art.title} onError={() => setImageError(pictureUrl)} /><span><Maximize2 size={15} /></span>
          </button>}
          {attachment && !visual.waiting && !pictureUrl && !recording && <p className="sp-message">
            {visual.offline ? 'Connect to view ' : 'Could not open '}{attachment.title}
            <button onClick={() => { setImageError(undefined); restart(); }}>Retry</button>
          </p>}
          <div className="sp-track">
            <h3 title={recording?.title ?? source.title}>{title}</h3>
            <button onClick={() => setPanel('library')}><Link2 size={15} />{sources.length} {sources.length === 1 ? 'source' : 'sources'}</button>
          </div>
          {source.type !== 'text' && <Provenance source={source} />}
          {!!lines.length && recordings.length > 0 && (recordings.length > 1 || !recording) &&
            <label className="sp-pair">Recording
              <select aria-label="Choose audio" value={recording?.id ?? ''} onChange={e => {
                const file = recordings.find(s => s.id === e.target.value);
                if (file) setPairs(new Map(pairs).set(source.id, { transcript: source, recording: fileVersion(file) }));
              }}>
                <option value="" disabled>Choose audio</option>
                {recordings.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title}</option>)}
              </select>
            </label>}
          {recording && <>
            {!canPlay && !media.waiting && <p className="sp-error" role="alert">{unplayable}
              <button onClick={restart}>Retry</button>
            </p>}
            <div className="sp-progress" style={{ '--sp-progress': (duration ? time / duration * 100 : 0) + '%' } as CSSProperties}>
              <Waveform blob={media.blob} duration={duration} progress={duration ? time / duration : 0} />
              <input aria-label="Playback position" type="range" min={0} max={duration || 1} step={0.1}
                value={duration ? Math.min(time, duration) : 0} aria-valuetext={stamp(time)} disabled={disabled}
                onChange={e => {
                  if (!audio.current) return;
                  const target = +e.target.value;
                  if (lines.length) setLoop(null);
                  audio.current.currentTime = target; setTime(target);
                }} />
            </div>
            <div className="sp-times"><time>{stamp(time)}</time><time>{duration ? stamp(Math.round(duration)) : '–:––'}</time></div>
            <div className="sp-transport" onMouseDown={keepWriting}>
              <button aria-label={'Playback speed ' + speed + '×'} title="Playback speed" disabled={!canPlay} onClick={() => {
                const rate = speed === 1 ? 1.25 : speed === 1.25 ? .75 : 1;
                setSpeed(rate); if (audio.current) audio.current.playbackRate = rate;
              }}>{speed}×</button>
              {lines.length ? <button aria-label="Previous line" disabled={disabled || previous < 0} onClick={() => goToLine(previous)}>
                <SkipBack size={20} />
              </button> : back}
              {toggle}
              {lines.length ? <button aria-label="Next line" disabled={disabled || next < 0 || lines[next].start >= duration}
                onClick={() => goToLine(next)}><SkipForward size={20} /></button> :
                <button aria-label="Skip ahead 10 seconds" disabled={disabled}
                  onClick={() => { if (audio.current) audio.current.currentTime = Math.min(duration, time + 10); }}>
                  <RotateCw size={18} />
                </button>}
              <button aria-label={lines.length ? 'Loop this line' : 'Loop recording'} aria-pressed={loop !== null}
                disabled={disabled || (!!lines.length && current < 0 && loop === null)}
                onClick={() => setLoop(loop === null ? current : null)}>
                {lines.length ? <Repeat1 size={20} /> : <Repeat size={20} />}
              </button>
            </div>
          </>}
          {source.type === 'text' && <Transcript key={source.id} source={source} current={disabled ? -1 : current}
            duration={disabled ? 0 : duration} visible={readable} playLine={goToLine} />}
          {source.type === 'pdf' && visual.url && <div className="sp-pdf">
            <a href={visual.url} target="_blank" rel="noreferrer">Open PDF</a>
            <iframe src={visual.url} title={source.title} sandbox="allow-same-origin" />
          </div>}
        </>}
      </div>
      {art && pictureUrl && <dialog ref={picture} className="sp-photo" aria-label={art.title}
        onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}>
        <img src={pictureUrl} alt={art.title} /><button aria-label="Close picture" onClick={() => picture.current?.close()}><X size={18} /></button>
      </dialog>}
    </aside>
  </>;
}
