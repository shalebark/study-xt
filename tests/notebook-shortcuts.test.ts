import assert from 'node:assert/strict';
import test from 'node:test';
import { notebookToolShortcut, type NotebookShortcutContext, type NotebookShortcutEvent } from '../lib/notebook-shortcuts.ts';

const events: NotebookShortcutEvent[] = [{ key: '1' }, { key: '2' }, { key: ' ' }];

test('number keys choose Cursor and Text without requiring physical key codes', () => {
  assert.equal(notebookToolShortcut({ key: '1' }, {}), 'cursor');
  assert.equal(notebookToolShortcut({ key: '2' }, {}), 'text');
  assert.equal(notebookToolShortcut({ key: '1', code: 'Digit1' }, {}), 'cursor');
  assert.equal(notebookToolShortcut({ key: '2', code: 'Digit2' }, {}), 'text');
});

test('optional physical number codes support keyboards without a usable key value', () => {
  for (const code of ['Digit1', 'Numpad1']) assert.equal(notebookToolShortcut({ key: 'Unidentified', code }, {}), 'cursor');
  for (const code of ['Digit2', 'Numpad2']) assert.equal(notebookToolShortcut({ key: 'Unidentified', code }, {}), 'text');
  assert.equal(notebookToolShortcut({ key: 'Unidentified' }, {}), null);
});

test('Space starts temporary pan and repeats remain handled to prevent native page scrolling', () => {
  for (const key of [' ', 'Space', 'Spacebar']) {
    assert.equal(notebookToolShortcut({ key }, {}), 'pan');
    assert.equal(notebookToolShortcut({ key, repeat: true }, {}), 'pan');
  }
  assert.equal(notebookToolShortcut({ key: 'Unidentified', code: 'Space', repeat: true }, {}), 'pan');
  assert.equal(notebookToolShortcut({ key: '1', repeat: true }, {}), null);
  assert.equal(notebookToolShortcut({ key: '2', code: 'Digit2', repeat: true }, {}), null);
});

test('typing, menus/dialogs and native controls retain all number and Space input', () => {
  for (const context of [{ typing: true }, { menuOpen: true }, { nativeControl: true }] satisfies NotebookShortcutContext[]) {
    for (const event of events) assert.equal(notebookToolShortcut(event, context), null);
    assert.equal(notebookToolShortcut({ key: ' ', repeat: true }, context), null);
    assert.equal(notebookToolShortcut({ key: 'Unidentified', code: 'Digit2' }, context), null);
  }
});

test('IME composition never switches tools through Enter-229 style or Space events', () => {
  for (const event of events) {
    assert.equal(notebookToolShortcut({ ...event, isComposing: true }, {}), null);
    assert.equal(notebookToolShortcut({ ...event, keyCode: 229 }, {}), null);
    assert.equal(notebookToolShortcut(event, { composing: true }), null);
  }
  assert.equal(notebookToolShortcut({ key: 'Unidentified', code: 'Space', keyCode: 229, repeat: true }, {}), null);
});

test('modified shortcuts preserve browser, operating system and native control behavior', () => {
  for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const) {
    for (const event of events) assert.equal(notebookToolShortcut({ ...event, [modifier]: true }, {}), null);
    assert.equal(notebookToolShortcut({ key: 'Unidentified', code: 'Digit2', [modifier]: true }, {}), null);
  }
});

test('read-only pages allow selecting and panning while rejecting Text creation', () => {
  assert.equal(notebookToolShortcut({ key: '1' }, { readOnly: true }), 'cursor');
  assert.equal(notebookToolShortcut({ key: ' ' }, { readOnly: true }), 'pan');
  assert.equal(notebookToolShortcut({ key: '2' }, { readOnly: true }), null);
  assert.equal(notebookToolShortcut({ key: 'Unidentified', code: 'Digit2' }, { readOnly: true }), null);
  assert.equal(notebookToolShortcut({ key: ' ' }, { readOnly: true, nativeControl: true }), null);
});

test('unrelated keys and explicit inactive guards do not accidentally take focus', () => {
  for (const key of ['Enter', 'Escape', 'Tab', 'ArrowUp', '3', 'a', '']) assert.equal(notebookToolShortcut({ key }, {}), null);
  assert.equal(notebookToolShortcut({ key: '2', isComposing: false, repeat: false }, {
    typing: false, menuOpen: false, nativeControl: false, composing: false, readOnly: false,
  }), 'text');
});
