import test from 'node:test';
import assert from 'node:assert/strict';
import { pendingPassageCovered, type PendingReviewCandidate } from '../lib/review-coverage.ts';
import { textDocument, type DocNode, type ReviewTarget } from '../lib/model.ts';

const target=(text:string,start:number,end:number):ReviewTarget=>({start,end,quote:text.slice(start,end)});
const candidate=(id:string,text:string,start=0,end=text.length):PendingReviewCandidate=>({id,status:'marked',snapshot:textDocument(text),target:target(text,start,end)});
function bound(text:string,ranges:{id:string;start:number;end:number}[]):DocNode {
  const stops=[...new Set([0,text.length,...ranges.flatMap(range=>[range.start,range.end])])].sort((a,b)=>a-b);
  return {type:'doc',attrs:{annotations:{version:1,initializedReviewIds:ranges.map(range=>`${range.id}:marked`)}},content:[{type:'paragraph',content:stops.slice(0,-1).map((start,index)=>({type:'text',text:text.slice(start,stops[index+1]),marks:ranges.filter(range=>range.start<=start&&range.end>=stops[index+1]).map(range=>({type:'reviewAnchor',attrs:{reviewId:range.id}}))}))}]};
}

test('seeded pending passages cover subpassages despite changed decoration JSON',()=>{
  const text='alpha beta gamma',review=candidate('r',text,0,10),doc=bound(text,[{id:'r',start:0,end:10}]);
  assert.notDeepEqual(doc,review.snapshot);
  assert.equal(pendingPassageCovered(doc,target(text,0,10),[review]),true);
  assert.equal(pendingPassageCovered(doc,target(text,2,8),[review]),true);
  assert.equal(pendingPassageCovered(doc,target(text,0,text.length),[review]),false);
});

test('live bindings follow shifted writing without blocking identical words at another location',()=>{
  const original='alpha beta',review=candidate('r',original),text=`前 ${original} | ${original}`;
  const doc=bound(text,[{id:'r',start:2,end:12}]);
  assert.equal(pendingPassageCovered(doc,target(text,2,12),[review]),true);
  assert.equal(pendingPassageCovered(doc,target(text,15,25),[review]),false);
});

test('a union of pending passages must cover every selected character',()=>{
  const text='abcdefghij',reviews=[candidate('a',text,0,5),candidate('b',text,5,10)];
  assert.equal(pendingPassageCovered(bound(text,[{id:'a',start:0,end:5},{id:'b',start:5,end:10}]),target(text,0,10),reviews),true);
  const gapReviews=[candidate('a',text,0,4),candidate('b',text,5,10)];
  assert.equal(pendingPassageCovered(bound(text,[{id:'a',start:0,end:4},{id:'b',start:5,end:10}]),target(text,0,10),gapReviews),false);
});

test('changed, removed and completed bindings remain reviewable, including identical retyping',()=>{
  const text='alpha beta',review=candidate('r',text),removed=textDocument(text);
  removed.attrs={annotations:{version:1,initializedReviewIds:['r:marked']}};
  assert.equal(pendingPassageCovered(removed,target(text,0,text.length),[review]),false);
  assert.equal(pendingPassageCovered(textDocument('alpha better'),target('alpha better',0,12),[review]),false);
  const doc=bound(text,[{id:'r',start:0,end:text.length}]);
  const completed={...review,status:'reviewed' as const};
  assert.equal(pendingPassageCovered(doc,target(text,0,text.length),[completed]),false);
  assert.equal(pendingPassageCovered(doc,target(text,0,text.length),[completed,review]),false,'an obsolete queued copy must not override a completed result');
});

test('unseeded queued jobs use exact full text and offsets, not source or formatting JSON',()=>{
  const text='cat | cat',review=candidate('queued',text,0,3),doc=textDocument(text);
  doc.content![0].content![0].marks=[{type:'bold'}];
  assert.equal(pendingPassageCovered(doc,target(text,1,3),[review]),true);
  assert.equal(pendingPassageCovered(doc,target(text,6,9),[review]),false);
  assert.equal(pendingPassageCovered(textDocument(`new ${text}`),target(`new ${text}`,4,7),[review]),false);
});

test('legacy whole-page pending jobs deduplicate empty and nonempty snapshots only while pending',()=>{
  for(const text of ['','whole page']){
    const pending:PendingReviewCandidate={id:'legacy',status:'marked',snapshot:textDocument(text)};
    assert.equal(pendingPassageCovered(textDocument(text),undefined,[]),false);
    assert.equal(pendingPassageCovered(textDocument(text),undefined,[pending]),true);
    assert.equal(pendingPassageCovered(textDocument(text),undefined,[{...pending,status:'reviewed'}]),false);
  }
});
