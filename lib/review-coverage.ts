import { activeReviewBindings, annotationMetadata, annotationKey } from './annotations.ts';
import { documentText, type DocNode, type Review, type ReviewTarget } from './model.ts';

export interface PendingReviewCandidate {
  id:string;
  status?:'marked'|'reviewed';
  snapshot:DocNode;
  snapshotText?:string;
  target?:ReviewTarget;
}

/** Pending coverage follows live bindings, never a matching quote elsewhere. */
export function pendingPassageCovered(doc:DocNode,target:ReviewTarget|undefined,candidates:readonly PendingReviewCandidate[]):boolean {
  const text=documentText(doc);
  const wanted=target??{start:0,end:text.length,quote:text};
  if(!Number.isInteger(wanted.start)||!Number.isInteger(wanted.end)||wanted.start<0||wanted.end<wanted.start||wanted.end>text.length||text.slice(wanted.start,wanted.end)!==wanted.quote)return false;
  const completed=new Set(candidates.filter(candidate=>candidate.status==='reviewed').map(candidate=>candidate.id));
  const pending=candidates.filter(candidate=>candidate.status!=='reviewed'&&!completed.has(candidate.id));
  const reviews:Review[]=pending.map(candidate=>({
    ...candidate,status:'marked',snapshotText:candidate.snapshotText??documentText(candidate.snapshot),
    submittedAt:0,snapshotHash:'',sources:[],corrections:[],
  }));
  const ranges=activeReviewBindings(doc,reviews).map(({start,end})=>({start,end}));
  const initialized=new Set(annotationMetadata(doc)?.initializedReviewIds??[]);
  for(const candidate of reviews){
    // Once an editable binding was initialized and removed, identical retyping
    // must remain reviewable. Legacy whole-page jobs have no target binding.
    if(candidate.target&&initialized.has(annotationKey(candidate.id,'marked')))continue;
    if(candidate.snapshotText!==text)continue;
    const range=candidate.target??{start:0,end:text.length,quote:text};
    if(range.start<0||range.end>text.length||text.slice(range.start,range.end)!==range.quote)continue;
    ranges.push({start:range.start,end:range.end});
  }
  if(wanted.start===wanted.end)return !target&&ranges.some(range=>range.start===0&&range.end===0);
  let end=wanted.start;
  for(const range of ranges.sort((a,b)=>a.start-b.start||a.end-b.end)){
    if(range.end<=end)continue;
    if(range.start>end)return false;
    end=range.end;
    if(end>=wanted.end)return true;
  }
  return false;
}
