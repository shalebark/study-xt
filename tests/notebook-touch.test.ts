import assert from 'node:assert/strict';
import test from 'node:test';
import { isNotebookTap, notebookDragIntent, type NotebookContact } from '../lib/notebook-touch.ts';

test('a stationary tap tolerates slight finger motion but rejects scrolling and native selection', () => {
  const start: NotebookContact = { pointerId: 2, clientX: 80, clientY: 101, scrollLeft: 8, scrollTop: 900, timeStamp: 100 };
  const end = { ...start, timeStamp: 225, clientX: 85, clientY: 105 };
  assert.equal(isNotebookTap(start, end), true);
  for (const change of [{ pointerId: 3 }, { timeStamp: 650 }, { scrollLeft: 10 }, { scrollTop: 880 }, { clientY: 120 }]) {
    assert.equal(isNotebookTap(start, { ...end, ...change }), false);
  }
});

test('touch move cannot create a new area or marquee, and box select cannot move content', () => {
  assert.equal(notebookDragIntent('move', 'blank'), null);
  assert.equal(notebookDragIntent('move', 'shape'), 'move');
  assert.equal(notebookDragIntent('move', 'writing'), 'select-writing');
  for (const hit of ['shape', 'writing', 'blank'] as const) {
    assert.equal(notebookDragIntent('box', hit), 'select-paper');
  }
});
