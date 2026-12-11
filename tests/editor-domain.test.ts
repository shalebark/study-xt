import test from 'node:test';
import assert from 'node:assert/strict';
import { clipboardContents, documentHtml, latestCompletedReview, combinedCompletedReview } from '../lib/clipboard.ts';
import { documentText, textDocument, type Correction, type Page } from '../lib/model.ts';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { PencilColors, TextStyle } from '../lib/editor-formatting.ts';

function reviewedPage(text: string, corrections: Correction[]): Page {
  const content = textDocument(text);
  return {
    id: 'page-1', parentId: null, section: 'student', title: 'My writing', content, sources: [], revision: 1, updatedAt: 1, archived: false,
    reviews: [{ id: 'review-1', status: 'reviewed', submittedAt: 1, snapshot: content, snapshotText: documentText(content), snapshotHash: 'test-hash', sources: [], corrections, summary: 'Review of the submitted writing.' }],
  };
}

test('copy without corrections contains only the learner’s current writing', () => {
  const page = reviewedPage('私は猫が好き。', [{ id: 'c1', start: 2, end: 3, quote: '猫', replacement: '犬', explanation: 'An example explanation.' }]);
  const result = clipboardContents(page, false);
  assert.equal(result.text, '私は猫が好き。');
  assert.doesNotMatch(result.html, /<del|<ins|Teacher|explanation/);
});

test('copy with corrections preserves both the original and the teacher’s changes', () => {
  const page = reviewedPage('猫が好き。', [{ id: 'c1', start: 0, end: 1, quote: '猫', replacement: '犬', explanation: 'An example explanation.' }]);
  const result = clipboardContents(page, true);
  assert.match(result.text, /猫 → 犬 \[1\]/);
  assert.match(result.text, /\[1\] An example explanation\./);
  assert.match(result.html, /<del[^>]*>猫<\/del><ins[^>]*>犬<\/ins>/);
  assert.match(result.html, /An example explanation\./);
});

test('a newer version is never discarded by an annotated export', () => {
  const page = reviewedPage('First draft.', []);
  page.content = textDocument('A later draft.');
  const result = clipboardContents(page, true);
  assert.match(result.text, /Current writing\nA later draft\./);
  assert.match(result.text, /Reviewed version\nFirst draft\./);
});

test('rich exports escape learner text and teacher explanations', () => {
  const page = reviewedPage('<script>', [{ id: 'c1', start: 0, end: 8, quote: '<script>', replacement: '<img onerror="bad()">', explanation: '<script>bad()</script>' }]);
  const result = clipboardContents(page, true);
  assert.doesNotMatch(result.html, /<script>|<img onerror/);
  assert.match(result.html, /&lt;script&gt;/);
  assert.match(result.html, /&lt;img onerror=&quot;bad\(\)&quot;&gt;/);
});

test('UTF-16 offsets preserve emoji, insertions and block-boundary annotations', () => {
  const page = reviewedPage('🙂猫\n\n犬', [
    { id: 'c1', start: 2, end: 3, quote: '猫', replacement: 'ねこ', explanation: 'Reading.' },
    { id: 'c2', start: 4, end: 4, quote: '', replacement: 'そして', explanation: 'Connect the ideas.' },
  ]);
  const result = clipboardContents(page, true);
  assert.match(result.text, /🙂猫 → ねこ/);
  assert.match(result.html, /🙂<del[^>]*>猫<\/del>/);
  assert.match(result.html, /そして/);
});

test('original rich formatting is preserved without unsafe image or link URLs', () => {
  const html = documentHtml({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Heading' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Strong', marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'javascript:bad()' } }] }] },
    { type: 'image', attrs: { src: 'https://example.test/tracker.png' } },
  ] });
  assert.match(html, /<h2>Heading<\/h2>/);
  assert.match(html, /<strong>Strong<\/strong>/);
  assert.doesNotMatch(html, /javascript:|tracker/);
});

test('the latest submitted completed review is selected regardless of server array order', () => {
  const page = reviewedPage('Latest submission.', []);
  const newest = { ...page.reviews[0], id: 'newest', submittedAt: 30, completedAt: 40, summary: 'Newest submission review.' };
  const older = { ...page.reviews[0], id: 'older', submittedAt: 10, completedAt: 50, summary: 'An older review finished later.' };
  const marked = { ...page.reviews[0], id: 'marked', status: 'marked' as const, submittedAt: 60, summary: 'Not reviewed yet.' };
  for (const reviews of [[newest, older, marked], [older, marked, newest]]) {
    page.reviews = reviews;
    assert.equal(latestCompletedReview(page)?.id, 'newest');
    const copied = clipboardContents(page, true);
    assert.match(copied.text, /Newest submission review\./);
    assert.doesNotMatch(copied.text, /An older review finished later|Not reviewed yet/);
  }
});

test('selected copy includes only the chosen original text and overlapping corrections', () => {
  const page = reviewedPage('Keep 私は猫が好き。 outside', [
    {id:'c1',start:7,end:8,quote:'猫',replacement:'犬',explanation:'Only this selected comment.'},
    {id:'c2',start:13,end:20,quote:'outside',replacement:'elsewhere',explanation:'This must not leak.'},
  ]);
  const plain=clipboardContents(page,false,{start:5,end:12});
  assert.equal(plain.text,'私は猫が好き。');assert.doesNotMatch(plain.html,/Keep|outside|Teacher/);
  const annotated=clipboardContents(page,true,{start:5,end:12});
  assert.match(annotated.text,/私は猫 → 犬/);assert.match(annotated.html,/<del[^>]*>猫<\/del>/);
  assert.doesNotMatch(annotated.text,/Keep|outside|must not leak|Teacher’s note/);
});

test('selection across paragraphs preserves UTF-16 text and inline formatting',()=>{
  const page=reviewedPage('🙂猫\n\n次の行です。',[]);
  page.content.content![1].content![0].marks=[{type:'bold'}];page.reviews=[];
  const copied=clipboardContents(page,false,{start:2,end:8});
  assert.equal(copied.text,'猫\n\n次の行');assert.match(copied.html,/<p>猫<\/p><p><strong>次の行<\/strong><\/p>/);
});

test('selected styled text preserves safe colors, size and highlight without CSS injection',()=>{
  const doc=textDocument('safe');
  doc.content![0].content![0].marks=[{type:'textStyle',attrs:{color:'#345678',fontSize:'24px',fontSizeVersion:2}},{type:'highlight',attrs:{color:'#fff1ab'}},{type:'underline'}];
  const html=documentHtml(doc,[],{start:1,end:3});
  assert.match(html,/color:#345678;font-size:24px/);assert.match(html,/background-color:#fff1ab/);assert.match(html,/<u>/);assert.match(html,/>af</);
  doc.content![0].content![0].marks=[{type:'textStyle',attrs:{color:'red;background:url(bad)',fontSize:'100px'}},{type:'highlight',attrs:{color:'url(bad)'}}];
  assert.doesNotMatch(documentHtml(doc),/style|url|100px/);
});

test('partial correction selections do not copy neighboring original words',()=>{
  const page=reviewedPage('before testing after',[{id:'c',start:7,end:14,quote:'testing',replacement:'checking',explanation:'A word correction.'}]);
  const copy=clipboardContents(page,true,{start:9,end:14});
  assert.match(copy.text,/sting → checking/);assert.doesNotMatch(copy.text,/before|after|testing/);assert.doesNotMatch(copy.html,/before|after/);
});

test('stale reviewed text is not attached to a current selected passage',()=>{
  const page=reviewedPage('old text',[{id:'c',start:0,end:3,quote:'old',replacement:'older',explanation:'Old comment.'}]);
  page.content=textDocument('new text');
  assert.deepEqual(clipboardContents(page,true,{start:0,end:3}),{text:'new',html:'<p>new</p>'});
});

test('compatible passage reviews combine, and newer overlapping edits win',()=>{
  const page=reviewedPage('猫と犬',[{id:'c',start:0,end:1,quote:'猫',replacement:'ねこ',explanation:'First passage.'}]);
  const old=page.reviews[0];
  old.target={start:0,end:1,quote:'猫'};
  page.reviews=[old,{...old,id:'second',submittedAt:2,target:{start:2,end:3,quote:'犬'},corrections:[{id:'c',start:2,end:3,quote:'犬',replacement:'いぬ',explanation:'Second passage.'}]},{...old,id:'newest',submittedAt:3,corrections:[{id:'c',start:0,end:1,quote:'猫',replacement:'ネコ',explanation:'Latest correction.'}]}];
  const combined=combinedCompletedReview(page)!;assert.equal(combined.corrections.length,2);assert.equal(combined.corrections[0].replacement,'ネコ');assert.notEqual(combined.corrections[0].id,combined.corrections[1].id);
  const copy=clipboardContents(page,true);assert.match(copy.text,/ネコ/);assert.match(copy.text,/いぬ/);assert.doesNotMatch(copy.text,/First passage/);
});

test('terminal insertion at a copied passage boundary retains the correction',()=>{
  const page=reviewedPage('猫が好き',[{id:'c',start:4,end:4,quote:'',replacement:'。',explanation:'Sentence punctuation.'}]);
  const copy=clipboardContents(page,true,{start:0,end:4});
  assert.match(copy.text,/猫が好き\[insert: 。\]/);assert.match(copy.html,/<ins[^>]*>。<\/ins>/);assert.match(copy.text,/Sentence punctuation/);
});

test('selected HTML omits horizontal rules outside the selected text',()=>{
  const doc={type:'doc',content:[textDocument('before').content![0],{type:'horizontalRule'},textDocument('selected').content![0],{type:'horizontalRule'},textDocument('after').content![0]]};
  assert.equal(documentHtml(doc,[],{start:8,end:16}),'<p>selected</p>');
  assert.match(documentHtml(doc,[],{start:0,end:16}),/<hr>/);
});

test('a clean newer review supersedes older corrections and notes in its target',()=>{
  const page=reviewedPage('猫と犬',[{id:'c',start:0,end:1,quote:'猫',replacement:'犬',explanation:'Older correction.'}]);
  page.reviews[0].target={start:0,end:1,quote:'猫'};
  page.reviews.push({...page.reviews[0],id:'clean',submittedAt:2,corrections:[],summary:'No corrections this time.'});
  const combined=combinedCompletedReview(page)!;assert.deepEqual(combined.corrections,[]);
  const copied=clipboardContents(page,true);assert.match(copied.text,/No corrections this time/);assert.doesNotMatch(copied.text,/Older correction|Review of the submitted/);
});

test('adjacent target reviews retain the prior passage terminal insertion and its note',()=>{
  const page=reviewedPage('猫が好き犬も好き',[{id:'period',start:4,end:4,quote:'',replacement:'。',explanation:'First passage punctuation.'}]);
  const original=page.reviews[0];
  original.target={start:0,end:4,quote:'猫が好き'};
  page.reviews.push({...original,id:'adjacent',submittedAt:2,target:{start:4,end:8,quote:'犬も好き'},corrections:[],summary:'Adjacent passage is fine.'});
  const combined=combinedCompletedReview(page)!;
  assert.equal(combined.corrections.length,1);
  const copied=clipboardContents(page,true,{start:0,end:4});
  assert.match(copied.text,/猫が好き\[insert: 。\]/);
  assert.match(copied.text,/First passage punctuation/);
  assert.match(copied.html,/<ins[^>]*>。<\/ins>/);
});

test('same or overlapping newer target reviews still supersede terminal insertions',()=>{
  for(const target of [{start:0,end:4,quote:'猫が好き'},{start:2,end:4,quote:'好き'}]){
    const page=reviewedPage('猫が好き犬も好き',[{id:'period',start:4,end:4,quote:'',replacement:'。',explanation:'Old punctuation correction.'}]);
    const original=page.reviews[0];original.target={start:0,end:4,quote:'猫が好き'};
    page.reviews.push({...original,id:'newer',submittedAt:2,target,corrections:[],summary:'Newer review.'});
    assert.deepEqual(combinedCompletedReview(page)!.corrections,[]);
    assert.doesNotMatch(clipboardContents(page,true,{start:0,end:4}).text,/insert:|Old punctuation/);
  }
});

test('selected underline and strike colors stay independent from text and highlight colors',()=>{
  const page=reviewedPage('keep ABC tail',[]);page.reviews=[];
  page.content.content![0].content![0].marks=[
    {type:'textStyle',attrs:{color:'#223344'}},
    {type:'underline',attrs:{color:'#d44c47'}},
    {type:'strike',attrs:{color:'#337ea9'}},
    {type:'highlight',attrs:{color:'#fdecc8'}},
  ];
  const copied=clipboardContents(page,false,{start:5,end:8});
  assert.equal(copied.text,'ABC');
  assert.match(copied.html,/<span style="color:#223344">ABC<\/span>/);
  assert.match(copied.html,/<u style="text-decoration-color:#d44c47">/);
  assert.match(copied.html,/<s style="text-decoration-color:#337ea9">/);
  assert.match(copied.html,/<mark style="background-color:#fdecc8;color:inherit">/);
  assert.doesNotMatch(copied.html,/keep|tail|Teacher/);
  assert.doesNotMatch(copied.html,/<[us] style="color:/);
});

test('unsafe or absent underline and strike color attrs never become clipboard CSS',()=>{
  for(const color of [undefined,null,'red','#abc','rgb(255,0,0)','url(https://evil.test)','#ff0000;position:fixed','" onclick="bad()']){
    const doc=textDocument('safe');
    doc.content![0].content![0].marks=[{type:'underline',attrs:{color}},{type:'strike',attrs:{color}}];
    assert.equal(documentHtml(doc),'<p><s><u>safe</u></s></p>');
  }
});

test('teacher correction exports preserve independently colored student decorations',()=>{
  const page=reviewedPage('猫が好き。',[{id:'c',start:0,end:1,quote:'猫',replacement:'犬',explanation:'Fixture explanation.'}]);
  page.content.content![0].content![0].marks=[{type:'textStyle',attrs:{color:'#223344'}},{type:'underline',attrs:{color:'#448361'}},{type:'strike',attrs:{color:'#9065b0'}}];
  const copied=clipboardContents(page,true,{start:0,end:1});
  assert.match(copied.html,/<u style="text-decoration-color:#448361">/);
  assert.match(copied.html,/<s style="text-decoration-color:#9065b0">/);
  assert.match(copied.html,/<span style="color:#223344">/);
  assert.match(copied.html,/<del style="text-decoration-color:#b4483c">猫<\/del>/);
  assert.match(copied.text,/猫 → 犬/);
});

test('pencil colors survive editor schema persistence and exported color parsing independently',()=>{
  const schema=getSchema([StarterKit,TextStyle,PencilColors]);
  const source=textDocument('sample');
  source.content![0].content![0].marks=[{type:'textStyle',attrs:{color:'#26231f'}},{type:'underline',attrs:{color:'#9a4b43'}},{type:'strike',attrs:{color:'#205f91'}}];
  const restored=schema.nodeFromJSON(JSON.parse(JSON.stringify(source))).toJSON();
  const marks=restored.content[0].content[0].marks;
  assert.equal(marks.find((mark:{type:string})=>mark.type==='textStyle').attrs.color,'#26231f');
  assert.equal(marks.find((mark:{type:string})=>mark.type==='underline').attrs.color,'#9a4b43');
  assert.equal(marks.find((mark:{type:string})=>mark.type==='strike').attrs.color,'#205f91');
  const html=documentHtml(restored);
  for(const [type,tag,color] of [['underline','u','#9a4b43'],['strike','s','#205f91']]){
    const match=new RegExp(`<${tag} style="text-decoration-color:(#[0-9a-f]{6})">`).exec(html);assert.ok(match);
    const rule=schema.marks[type].spec.parseDOM!.find(rule=>'tag' in rule&&rule.tag===tag)!;
    assert.ok('getAttrs' in rule&&rule.getAttrs);
    // Exercise the actual schema's CSS attribute parser with clipboard output;
    // browser HTML parsing additionally normalizes these values to RGB.
    const attrs=rule.getAttrs!({style:{textDecorationColor:match[1]}} as never);
    assert.notEqual(attrs,false);
    assert.equal(schema.marks[type].create(attrs||{}).attrs.color,color);
    const rgb=type==='underline'?'rgb(154, 75, 67)':'rgb(32, 95, 145)';
    const normalized=rule.getAttrs!({style:{textDecorationColor:rgb}} as never);
    assert.notEqual(normalized,false);
    assert.equal(schema.marks[type].create(normalized||{}).attrs.color,color);
  }
});

test('clipboard preserves supported native sizes and rejects injected or out-of-range styles',()=>{
  for (let quarter=32;quarter<=252;quarter++) {
    const size=quarter/4;
    const doc=textDocument('Small writing');
    doc.content![0].content![0].marks=[{type:'textStyle',attrs:{fontSize:`${size}px`,fontSizeVersion:2}}];
    assert.match(documentHtml(doc),new RegExp(`font-size:${size}px`));
  }
  for (const fontSize of ['7px','64px','63.25px','08px','8.3px','16pt','8px;position:fixed','calc(16px)']) {
    const doc=textDocument('Plain writing');
    doc.content![0].content![0].marks=[{type:'textStyle',attrs:{fontSize}}];
    assert.doesNotMatch(documentHtml(doc),/font-size:|position:fixed/);
  }
});

test('legacy clipboard font sizes resolve once while stored documents remain unchanged',()=>{
  for (const [raw,native] of [['12px','21px'],['16px','28px'],['36px','63px']]) {
    const doc=textDocument('Legacy writing');doc.content![0].content![0].marks=[{type:'textStyle',attrs:{fontSize:raw}}];
    const before=JSON.stringify(doc);
    assert.match(documentHtml(doc),new RegExp(`font-size:${native}`));
    assert.equal(JSON.stringify(doc),before);
  }
  const native=textDocument('Native writing');native.content![0].content![0].marks=[{type:'textStyle',attrs:{fontSize:'28px',fontSizeVersion:2}}];
  assert.match(documentHtml(native),/font-size:28px/);
  assert.doesNotMatch(documentHtml(native),/font-size:49px/);
});

test('handwriting copies preserve the original Caveat-first order of the student editor',()=>{
  const doc=textDocument('English and 日本語');
  doc.content![0].content![0].marks=[{type:'textStyle',attrs:{fontFamily:'handwriting'}}];
  assert.match(documentHtml(doc),/font-family:Caveat,Zen Kurenaido,cursive/);
});
