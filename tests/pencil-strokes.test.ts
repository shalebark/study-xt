import test from 'node:test';
import assert from 'node:assert/strict';
import { pencilStroke, pencilStrokeKind, graphiteGrain } from '../lib/pencil-strokes.ts';

test('gesture mix favors I strokes and makes S strokes rare', () => {
  const counts = { I:0, C:0, S:0 };
  for (let seed=0; seed<100; seed++) counts[pencilStrokeKind(seed)]++;
  assert.deepEqual(counts, { I:70, C:25, S:5 });
});

test('strokes use one continuous I, C or S gesture without repeated wobble', () => {
  for (let seed=0; seed<20; seed++) {
    const path = pencilStroke(400, seed);
    const kind = pencilStrokeKind(seed);
    assert.equal((path.match(/Q/g) ?? []).length, kind === 'I' ? 0 : kind === 'C' ? 1 : 2);
    assert.equal(path, pencilStroke(400, seed));
    assert.match(path, /^M0,0 /);
    assert.match(path, /400\.00,-?[\d.]+$/);
  }
  assert.equal(pencilStroke(0,0), '');
  assert.equal(pencilStroke(Infinity,0), '');
});

test('short curved gestures stay calmer than long ones', () => {
  const controls = (path:string) => [...path.matchAll(/Q[\d.]+,(-?[\d.]+)/g)].map(m=>Math.abs(Number(m[1])));
  assert.ok(Math.max(...controls(pencilStroke(30,2))) < .5);
  assert.ok(Math.max(...controls(pencilStroke(400,2))) > 4);
});

test('fine grain is stable, evenly distributed and low contrast', () => {
  const grain = graphiteGrain();
  assert.deepEqual(grain, graphiteGrain());
  assert.equal(new Set(grain.map(dot => `${Math.floor(dot.x/1.6)}:${Math.floor(dot.y/1.6)}`)).size,400);
  assert.ok(grain.every(dot=>dot.radius>=.22 && dot.radius<=.4 && dot.opacity>=.18 && dot.opacity<=.38));
});
