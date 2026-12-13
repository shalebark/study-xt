import type { Source } from './model.ts';

export type Segment = NonNullable<Source['segments']>[number];
export type Pairing = { transcript: Source; recording: string };

/** The device blob and its acknowledged upload are the same immutable file. */
export function fileVersion(source: Source) {
  return JSON.stringify([source.id, source.url ?? (source.localBlobId ? '/api/files/' + source.localBlobId : '')]);
}

export function recordingFor(source: Source | undefined, recordings: Source[], pairing?: Pairing) {
  if (source?.type === 'audio') return source;
  if (!source?.segments?.length) return undefined;
  if (!pairing) return recordings.length === 1 ? recordings[0] : undefined;
  const old = pairing.transcript;
  if (old.id !== source.id || old.text !== source.text || old.url !== source.url) return undefined;
  const lines = source.segments;
  if (old.segments !== lines && (old.segments?.length !== lines.length || old.segments.some((s, i) =>
    s.start !== lines[i].start || s.end !== lines[i].end || s.text !== lines[i].text))) return undefined;
  return recordings.find(audio => fileVersion(audio) === pairing.recording);
}

export function stamp(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

/** Keep transcript order for reading. Navigation follows time, including gaps. */
export function playbackLines(segments: readonly Segment[], time: number) {
  let current = -1, previous = -1, next = -1;
  for (const [i, line] of segments.entries()) {
    if (line.start <= time && time < line.end && (current < 0 || line.start > segments[current].start)) current = i;
    if (line.start > time && (next < 0 || line.start < segments[next].start)) next = i;
  }
  for (const [i, line] of segments.entries()) {
    const earlier = current >= 0 ? line.start < segments[current].start : line.start <= time;
    if (earlier && (previous < 0 || line.start > segments[previous].start)) previous = i;
  }
  return { current, previous, next, replay: current >= 0 ? current : previous >= 0 ? previous : next };
}

export function transcriptText(raw: string, json: boolean): Pick<Source, 'text' | 'segments' | 'provenance'> {
  if (!json) return { text: raw };
  let data;
  try { data = JSON.parse(raw); }
  catch { return { text: raw }; }
  const parsed: Pick<Source, 'text' | 'segments' | 'provenance'> = { text: typeof data?.text === 'string' ? data.text : raw };
  if (typeof data?.provenance === 'string') parsed.provenance = data.provenance;
  if (!Array.isArray(data?.segments)) return parsed;
  const segments = data.segments.filter((s: Segment) => s && typeof s.text === 'string' &&
    Number.isFinite(s.start) && Number.isFinite(s.end) && s.start >= 0 && s.end >= s.start)
    .map(({ start, end, text }: Segment) => ({ start, end, text }));
  if (segments.length > 5000) throw new Error('A transcript can contain up to 5,000 passages.');
  return { ...parsed, segments };
}

/** One peak per time bucket, normalized within this recording. */
export function waveformPeaks(samples: Float32Array, count = 84) {
  const peaks = Array<number>(count).fill(0);
  for (let i = 0; i < samples.length; i++) {
    const bucket = Math.floor(i * count / samples.length);
    peaks[bucket] = Math.max(peaks[bucket], Math.abs(samples[i]));
  }
  const maximum = Math.max(...peaks);
  return maximum ? peaks.map(p => p / maximum) : [];
}
