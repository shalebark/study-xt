import assert from 'node:assert/strict';
import test from 'node:test';
import { clientDOMRect, editorCoordinateFrame, editorScale, localDOMRect } from '../lib/editor-coordinates.ts';
import { annotationRect, layoutCorrectionAnnotations } from '../lib/correction-layout.ts';

const host = (scale: string | null, left = 120, top = -80) => ({
  closest: (selector: string) => {
    assert.equal(selector, '[data-canvas-zoom]');
    return scale === null ? null : { getAttribute: () => scale };
  },
  getBoundingClientRect: () => ({ left, top }),
  clientLeft: 3, clientTop: 2, scrollLeft: 11, scrollTop: 27,
}) as unknown as HTMLElement;

test('reads the closest zoom world independent of notebook/canvas classes and falls back outside it', () => {
  assert.equal(editorScale(host('0.5')), 0.5);
  assert.equal(editorScale(host('1.75')), 1.75);
  assert.equal(editorScale(host(null)), 1);
  assert.equal(editorScale(null), 1);
  for (const invalid of ['', '0', '-1', 'Infinity', 'NaN', '1.5x']) assert.equal(editorScale(host(invalid)), 1);
});

test('client geometry roundtrips through zoom without scaling border and scroll CSS units twice', () => {
  const original = annotationRect(42, 1530, 74, 19);
  for (const scale of [0.5, 1, 1.75, 2]) {
    const element = host(String(scale));
    const frame = editorCoordinateFrame(element);
    const client = clientDOMRect(original, frame);
    assert.equal(client.left, 120 + (42 + 3 - 11) * scale);
    assert.equal(client.top, -80 + (1530 + 2 - 27) * scale);
    assert.equal(client.width, 74 * scale);
    assert.equal(client.height, 19 * scale);
    assert.deepEqual(localDOMRect(client, frame), original);
  }
});

test('native canvas pan changes viewport portals while leaving document-local positions unchanged', () => {
  const anchor = annotationRect(100, 1800, 45, 18);
  const before = editorCoordinateFrame(host('0.5', 120, -80));
  const after = editorCoordinateFrame(host('0.5', 120, -656));
  const clientBefore = clientDOMRect(anchor, before);
  const clientAfter = clientDOMRect(anchor, after);
  assert.equal(clientAfter.top - clientBefore.top, -576);
  assert.deepEqual(localDOMRect(clientBefore, before), localDOMRect(clientAfter, after));
});

test('teacher label geometry is invariant across zoom while its viewport extent scales exactly once', () => {
  const ink = annotationRect(100, 1800, 45, 18);
  const blocker = annotationRect(70, 1778, 200, 18);
  const bounds = annotationRect(0, 0, 940, 6000);
  const writing = annotationRect(50, 0, 840, 5900);
  const placements = [0.5, 1, 1.75, 2].map(scale => {
    const frame = editorCoordinateFrame(host(String(scale)));
    const measuredInk = localDOMRect(clientDOMRect(ink, frame), frame);
    const [label] = layoutCorrectionAnnotations([{
      id: 'teacher', fragments: [measuredInk], fontSize: 16,
      naturalWidth: 65, lineHeight: 19, heightAtWidth: () => 19,
    }], [measuredInk, blocker], bounds, writing);
    assert.equal(label.placement, 'right');
    const displayed = clientDOMRect(label.rect, frame);
    assert.equal(displayed.width, label.rect.width * scale);
    assert.equal(displayed.height, 19 * scale);
    return label;
  });
  for (const placement of placements.slice(1)) assert.deepEqual(placement, placements[0]);
});
