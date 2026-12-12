import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';

export const notebookEmptyRegionCleanupKey = 'notebook:prune-empty-regions';

function caretRegionId(selection:EditorState['selection']):unknown {
  if (!selection.empty) return null;
  for (let depth=selection.$from.depth;depth>0;depth--) {
    const node = selection.$from.node(depth);
    if (node.type.name === 'canvasRegion') return node.attrs.id;
  }
  return null;
}

function hasVisibleWriting(region:ProseMirrorNode):boolean {
  let visible = false;
  region.descendants(node => {
    if (visible) return false;
    if (node.isText) {
      if (/\S/u.test(node.text ?? '')) visible = true;
      return false;
    }
    // An insertion correction has no text but remains teacher-owned content.
    if (node.type.name === 'correctionPoint' || (node.isAtom && node.type.name !== 'hardBreak')) {
      visible = true;
      return false;
    }
  });
  return visible;
}

/** Explicit lifecycle cleanup, never an append plugin: Undo may restore empties. */
export function pruneEmptyNotebookRegions(
  state:EditorState,
  { keepRegionId = null }:{ keepRegionId?:string|null } = {},
):Transaction|null {
  const removable:{from:number;to:number;id:unknown}[] = [];
  state.doc.forEach((node,position) => {
    if (node.type.name !== 'canvasRegion') return;
    if (typeof keepRegionId === 'string' && node.attrs.id === keepRegionId) return;
    if (!hasVisibleWriting(node)) removable.push({from:position,to:position+node.nodeSize,id:node.attrs.id});
  });
  if (!removable.length) return null;
  const transaction = closeHistory(state.tr);
  // Every range uses the original document; descending deletes keep it valid.
  for (let index=removable.length-1;index>=0;index--) transaction.delete(removable[index].from,removable[index].to);
  // Deleting an earlier empty area clears PM's pending typing marks even when
  // the mapped caret stays in the same active writing. Restore only that case.
  if (state.storedMarks !== null && typeof keepRegionId === 'string'
      && caretRegionId(state.selection) === keepRegionId
      && caretRegionId(transaction.selection) === keepRegionId) {
    transaction.setStoredMarks(state.storedMarks);
  }
  return transaction.setMeta(notebookEmptyRegionCleanupKey,{
    regionIds:removable.map(region => region.id).filter((id):id is string => typeof id === 'string'),
  });
}
