import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { closeHistory } from '@tiptap/pm/history';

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

/** Whole chosen regions and partial passages stay separate across unchosen gaps. */
export function notebookFormattingRanges(state:EditorState):NotebookObjectSelectionRange[] {
  const selection=getNotebookObjectSelection(state),ids=new Set(selection.regionIds),ranges=[...selection.ranges];
  state.doc.forEach((node,pos)=>{
    const id=node.type.name==='notebookFlow'?'flow':node.type.name==='canvasRegion'?node.attrs.id:null;
    if(id&&ids.has(id))ranges.push({from:pos+1,to:pos+node.nodeSize-1});
  });
  return normalizedSelection({ranges,regionIds:[]},state.doc).ranges;
}

/** Apply one toolbar operation without changing teacher anchors or unchosen text. */
export function formatNotebookObjectSelection(state:EditorState,markName:string,attrs:Record<string,unknown>|null,toggle=false):Transaction|null {
  // These are the user-facing formatting marks. Opaque teacher references (and
  // marks such as code that exclude other marks) must not be rewritten here.
  if(!['bold','italic','underline','strike','highlight','textStyle'].includes(markName))return null;
  const type=state.schema.marks[markName];
  if(!type)return null;
  const ranges=notebookFormattingRanges(state);
  const runs:{from:number;to:number;node:ProseMirrorNode}[]=[];
  for(const range of ranges)state.doc.nodesBetween(range.from,range.to,(node,pos,parent)=>{
    if(!node.isText&&node.type.name!=='hardBreak')return;
    if(!parent?.type.allowsMarkType(type))return false;
    const from=Math.max(range.from,pos),to=Math.min(range.to,pos+node.nodeSize);
    if(to>from)runs.push({from,to,node});
    return false;
  });
  if(!runs.length)return null;
  const text=runs.filter(run=>run.node.isText);
  const checked=text.length?text:runs;
  const remove=attrs===null||(toggle&&checked.every(run=>!!type.isInSet(run.node.marks)));
  let tr=closeHistory(state.tr);
  for(const run of runs){
    if(remove)tr.removeMark(run.from,run.to,type);
    else{
      const previous=type.isInSet(run.node.marks);
      const next=markName==='textStyle'?{...previous?.attrs,...attrs}:attrs;
      tr.addMark(run.from,run.to,type.create(next));
    }
  }
  if(!tr.docChanged)return null;
  // Do not use setNotebookObjectSelection: its view-only history flag would
  // make this document edit disappear from native undo.
  return tr.setMeta(notebookObjectSelectionKey,mapNotebookObjectSelection(getNotebookObjectSelection(state),tr));
}

export function notebookObjectSelectionPlugin():Plugin<NotebookObjectSelection> {
  return new Plugin<NotebookObjectSelection>({
    key:notebookObjectSelectionKey,
    state:{
      init:emptySelection,
      apply(transaction,previous,_oldState,newState) {
        const selection = transaction.getMeta(notebookObjectSelectionKey) as NotebookObjectSelection|null|undefined;
        if(selection!==undefined)return normalizedSelection(selection,newState.doc);
        // Object selections refer to the exact document the user enclosed.
        // Clearing avoids painting stale ranges after edits, undo or review updates.
        if (transaction.docChanged) return emptySelection();
        return previous;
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
