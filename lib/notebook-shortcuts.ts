export interface NotebookShortcutEvent {
  key: string;
  code?: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  repeat?: boolean;
}

export interface NotebookShortcutContext {
  typing?: boolean;
  menuOpen?: boolean;
  nativeControl?: boolean;
  composing?: boolean;
  readOnly?: boolean;
}

export type NotebookToolShortcut = 'cursor' | 'text' | 'pan';

/** Resolve tools without taking ordinary input or native control activation. */
export function notebookToolShortcut(event: NotebookShortcutEvent, context: NotebookShortcutContext): NotebookToolShortcut | null {
  if (context.typing || context.menuOpen || context.nativeControl || context.composing || event.isComposing || event.keyCode === 229
    || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;

  // The caller must prevent default for every held-Space event, including
  // repeats, so the browser cannot scroll while temporary panning is active.
  if (event.key === ' ' || event.key === 'Space' || event.key === 'Spacebar' || event.code === 'Space') return 'pan';
  if (event.repeat) return null;
  if (event.key === '1' || event.code === 'Digit1' || event.code === 'Numpad1') return 'cursor';
  if (!context.readOnly && (event.key === '2' || event.code === 'Digit2' || event.code === 'Numpad2')) return 'text';
  return null;
}
