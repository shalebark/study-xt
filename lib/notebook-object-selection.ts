import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface NotebookObjectSelectionRange { from:number; to:number }
export interface NotebookObjectSelection {
  ranges:NotebookObjectSelectionRange[];
  regionIds:string[];
}

export const notebookObjectSelectionKey = new PluginKey<NotebookObjectSelection>('notebook-object-selection');
const emptySelection = ():NotebookObjectSelection => ({ ranges:[], regionIds:[] });

function normalizedSelection(selection:NotebookObjectSelection|null, doc:ProseMirrorNode):NotebookObjectSelection {
  if (!selection) return emptySelection();
  const limit = doc.content.size;
  const sorted = selection.ranges.flatMap(range => {
    if (!Number.isInteger(range.from) || !Number.isInteger(range.to)) return [];
    const from = Math.max(0,Math.min(limit,Math.min(range.from,range.to)));
    const to = Math.max(0,Math.min(limit,Math.max(range.from,range.to)));
    return to > from ? [{ from,to }] : [];
  }).sort((a,b) => a.from-b.from || a.to-b.to);
  const ranges:NotebookObjectSelectionRange[] = [];
  for (const range of sorted) {
    const previous = ranges[ranges.length-1];
    if (previous && range.from <= previous.to) previous.to = Math.max(previous.to,range.to);
    else ranges.push({ ...range });
  }
  return { ranges,regionIds:[...new Set(selection.regionIds.filter(id => typeof id === 'string' && id.length > 0))] };
}

/** Explicitly retain selected writing through a known cleanup transaction. */
export function mapNotebookObjectSelection(selection:NotebookObjectSelection|null, transaction:Transaction):NotebookObjectSelection {
  const original=normalizedSelection(selection,transaction.before);
  const ranges=original.ranges.flatMap(range=>{
    const from=transaction.mapping.map(range.from,1),to=transaction.mapping.map(range.to,-1);
    return to>from?[{from,to}]:[];
  });
  const existingIds=new Set<string>();
  transaction.doc.forEach(node=>{
    if(node.type.name==='notebookFlow')existingIds.add('flow');
    else if(node.type.name==='canvasRegion'&&typeof node.attrs.id==='string')existingIds.add(node.attrs.id);
  });
  return normalizedSelection({ranges,regionIds:original.regionIds.filter(id=>existingIds.has(id))},transaction.doc);
}

/** View state only: native caret/selection, document content and history stay intact. */
export function setNotebookObjectSelection(transaction:Transaction, selection:NotebookObjectSelection|null):Transaction {
  return transaction.setMeta(notebookObjectSelectionKey,selection).setMeta('addToHistory',false);
}

export function getNotebookObjectSelection(state:EditorState):NotebookObjectSelection {
  return notebookObjectSelectionKey.getState(state) ?? emptySelection();
}

export function notebookObjectSelectionPlugin():Plugin<NotebookObjectSelection> {
  return new Plugin<NotebookObjectSelection>({
    key:notebookObjectSelectionKey,
    state:{
      init:emptySelection,
      apply(transaction,previous,_oldState,newState) {
        // Object selections refer to the exact document the user enclosed.
        // Clearing avoids painting stale ranges after edits, undo or review updates.
        if (transaction.docChanged) return emptySelection();
        const selection = transaction.getMeta(notebookObjectSelectionKey) as NotebookObjectSelection|null|undefined;
        return selection === undefined ? previous : normalizedSelection(selection,newState.doc);
      },
    },
    props:{
      decorations(state) {
        const selection = notebookObjectSelectionKey.getState(state);
        if (!selection?.ranges.length) return DecorationSet.empty;
        const decorations:Decoration[] = [];
        for (const range of selection.ranges) {
          state.doc.nodesBetween(range.from,range.to,(node,position) => {
            if (!node.isText) return;
            const from = Math.max(range.from,position);
            const to = Math.min(range.to,position+node.nodeSize);
            if (to > from) decorations.push(Decoration.inline(from,to,{ class:'notebook-selected-text' }));
          });
        }
        return DecorationSet.create(state.doc,decorations);
      },
    },
  });
}
