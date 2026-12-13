/** A tap can place writing. Scrolling, native long-press selection and a
 * second contact never authorize a document mutation. */
export interface NotebookContact {
  pointerId: number;
  clientX: number;
  clientY: number;
  timeStamp: number;
  scrollLeft: number;
  scrollTop: number;
}
export type NotebookDrag = 'move' | 'box';

export function isNotebookTap(start: NotebookContact, end: NotebookContact): boolean {
  return end.pointerId === start.pointerId
    && end.timeStamp >= start.timeStamp && end.timeStamp - start.timeStamp < 450
    && start.scrollLeft === end.scrollLeft && start.scrollTop === end.scrollTop
    && Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) <= 8;
}

/** An armed gesture has exactly one meaning, even over another kind of ink. */
export function notebookDragIntent(operation: NotebookDrag, hit: 'shape' | 'writing' | 'blank') {
  if (operation === 'box') return 'select-paper';
  if (hit === 'shape') return 'move';
  if (hit === 'writing') return 'select-writing';
  return null;
}
