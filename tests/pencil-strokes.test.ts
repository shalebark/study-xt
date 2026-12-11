import test from 'node:test';
import assert from 'node:assert/strict';
import { pencilStroke, graphiteGrain } from '../lib/pencil-strokes.ts';

test('graphite paths are stable, have curved caps and cover the full measured width', () => {
  for (const width of [8, 35, 100, 600]) {
    const path = pencilStroke(width, 2);
    assert.equal(path, pencilStroke(width, 2));
    assert.match(path, /^M0,/);
    assert.equal((path.match(/Q/g) ?? []).length, 2);
    assert.match(path, new RegExp(`${width.toFixed(2)},[-\\d.]+$`));
  }
  assert.equal(pencilStroke(0, 0), '');
  assert.equal(pencilStroke(Infinity, 0), '');
});

test('long marks wander throughout the middle while short marks stay calmer', () => {
  const spread = (path: string) => {
    const ys = [...path.matchAll(/L[\d.]+,(-?[\d.]+)/g)].map(m => Number(m[1]));
    return Math.max(...ys) - Math.min(...ys);
  };
  assert.ok(spread(pencilStroke(400, 0)) > 2);
  assert.ok(spread(pencilStroke(30, 0)) < .3);
  assert.notEqual(pencilStroke(400, 0), pencilStroke(400, 1));
});

test('graphite grain is deterministic and contains varied particle sizes and pressure', () => {
  const grain = graphiteGrain();
  assert.deepEqual(grain, graphiteGrain());
  assert.ok(new Set(grain.map(dot => dot.radius)).size > 100);
  assert.ok(grain.every(dot => dot.x >= 0 && dot.x < 32 && dot.y >= 0 && dot.y < 32 && dot.opacity > 0 && dot.opacity < 1));
});
