import test from 'node:test';
import assert from 'node:assert/strict';
import type { Source } from '../lib/model.ts';
import { fileVersion, playbackLines, recordingFor, stamp, transcriptText, waveformPeaks } from '../lib/source-player.ts';

const text: Source = { id: 'text', title: 'Sample', type: 'text', segments: [
  { start: 1, end: 3, text: '海へ。' }, { start: 4, end: 8, text: '駅へ。' }, { start: 8, end: 10, text: '海へ。' },
] };
const clip: Source = { id: 'a', type: 'audio', title: 'Sea', localBlobId: 'one' };
const second: Source = { id: 'b', type: 'audio', title: 'Sea', url: '/api/files/two' };

test('a single named recording is suggested only for timed text', () => {
  assert.equal(recordingFor(text, [clip]), clip);
  assert.equal(recordingFor({ ...text, segments: [] }, [clip]), undefined);
  assert.equal(recordingFor(text, []), undefined);
  assert.equal(recordingFor(text, [clip, second]), undefined);
  assert.equal(recordingFor(second, [clip, second]), second);
});

test('explicit pairings survive reorder, upload and an unchanged snapshot, and reject replacements', () => {
  const pair = { transcript: text, recording: fileVersion(clip) };
  const uploaded = { ...clip, localBlobId: undefined, url: '/api/files/one' };
  assert.equal(recordingFor(structuredClone(text), [second, uploaded], pair), uploaded);
  assert.equal(recordingFor(text, [second], pair), undefined);
  assert.equal(recordingFor(text, [{ ...uploaded, url: '/api/files/new' }], pair), undefined);
  assert.equal(recordingFor({ ...text, segments: [{ start: 2, end: 3, text: '駅へ。' }] }, [clip], pair), undefined);
  assert.equal(recordingFor({ ...text, id: 'other' }, [clip], pair), undefined);
});

test('line navigation leaves silence unmarked and honors precise boundaries, not matching words', () => {
  const segments = text.segments!;
  assert.deepEqual(playbackLines(segments, 0), { current: -1, previous: -1, next: 0, replay: 0 });
  assert.deepEqual(playbackLines(segments, 1), { current: 0, previous: -1, next: 1, replay: 0 });
  assert.deepEqual(playbackLines(segments, 3), { current: -1, previous: 0, next: 1, replay: 0 });
  assert.deepEqual(playbackLines(segments, 8), { current: 2, previous: 1, next: -1, replay: 2 });
  assert.deepEqual(playbackLines(segments, 10), { current: -1, previous: 2, next: -1, replay: 2 });
  assert.deepEqual(playbackLines([segments[2], segments[0], segments[1]], 6), { current: 2, previous: 1, next: 0, replay: 2 });
  assert.deepEqual(playbackLines([], 6), { current: -1, previous: -1, next: -1, replay: -1 });
  assert.equal(stamp(3899.99), '64:59');
});

test('text files remain readable and JSON only exposes valid timed passages', () => {
  const raw = '00:00:01 --> 00:00:02\n海へ。';
  assert.deepEqual(transcriptText(raw, false), { text: raw });
  assert.deepEqual(transcriptText(raw, true), { text: raw });
  const json = JSON.stringify({ text: raw, segments: [null, 'wrong', { start: 4, end: 1, text: 'x' }, ...text.segments!] });
  assert.deepEqual(transcriptText(json, true), { text: raw, segments: text.segments });
  assert.deepEqual(transcriptText('{"text":"Sea","provenance":"Unverified ASR"}', true),
    { text: 'Sea', provenance: 'Unverified ASR' });
  assert.deepEqual(transcriptText(json, false), { text: json });
  assert.throws(() => transcriptText(JSON.stringify({ segments: Array(5001).fill(text.segments![0]) }), true), /5,000/);
});

test('waveform is derived from actual samples, keeping silence empty', () => {
  assert.deepEqual(waveformPeaks(new Float32Array(15)), []);
  assert.deepEqual(waveformPeaks(new Float32Array([0, 0, -.5, .25, 1, .1]), 3), [0, .5, 1]);
});
