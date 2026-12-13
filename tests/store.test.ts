import test from 'node:test';
import assert from 'node:assert/strict';
import { NotebookEngine, NotebookHttpError, type LocalPage, type NotebookPersistence, type NotebookTransport, type ReviewJob } from '../lib/store.ts';
import { documentText, hashDocument, newPage, textDocument, type Page, type Source, type DocNode } from '../lib/model.ts';
import { annotationMetadata } from '../lib/annotations.ts';

const clone = <T,>(value: T): T => structuredClone(value);
class MemoryStorage implements NotebookPersistence {
  user: string | null = null;
  pages = new Map<string, LocalPage>();
  reviews = new Map<string, ReviewJob>();
  blobs = new Map<string, Blob>();
  async lastUser() { return this.user; }
  async setLastUser(user: string | null) { this.user = user; }
  async load(user: string) {
    return { pages: [...this.pages.entries()].filter(([key]) => key.startsWith(`${user}:`)).map(([, value]) => clone(value)), reviews: [...this.reviews.entries()].filter(([key]) => key.startsWith(`${user}:`)).map(([, value]) => clone(value)) };
  }
  async putPage(user: string, record: LocalPage) { this.pages.set(`${user}:${record.page.id}`, clone(record)); }
  async putReview(user: string, job: ReviewJob) { this.reviews.set(`${user}:${job.id}`, clone(job)); }
  async deleteReview(user: string, id: string) { this.reviews.delete(`${user}:${id}`); }
  async putBlob(user: string, id: string, blob: Blob) { this.blobs.set(`${user}:${id}`, blob); }
  async getBlob(user: string, id: string) { return this.blobs.get(`${user}:${id}`); }
}
class MemoryServer implements NotebookTransport {
  userId = 'learner-one';
  pages = new Map<string, Page>();
  saved: string[] = [];
  uploads: string[] = [];
  reviewCalls = 0;
  deny = false;
  loseSaveResponse = false;
  loseReviewResponse = false;
  holdSave: (() => Promise<void>) | undefined;
  constructor(pages: Page[] = []) { pages.forEach(page => this.pages.set(page.id, clone(page))); }
  async notebook() {
    if (this.deny) throw new NotebookHttpError('Sign in', 401);
    return { userId: this.userId, pages: [...this.pages.values()].map(clone) };
  }
  async save(page: Page, baseRevision: number) {
    if (this.holdSave) { const hold = this.holdSave; this.holdSave = undefined; await hold(); }
    const current = this.pages.get(page.id);
    if ((current?.revision ?? 0) !== baseRevision) throw new NotebookHttpError('Conflict', 409, clone(current!));
    if (page.archived && [...this.pages.values()].some(p => p.parentId === page.id && !p.archived)) throw new NotebookHttpError('Archive child pages first', 400);
    const result = { ...clone(page), reviews: clone(current?.reviews ?? []), revision: baseRevision + 1 };
    this.pages.set(page.id, result);
    this.saved.push(page.id);
    if (this.loseSaveResponse) { this.loseSaveResponse = false; throw new TypeError('Response connection lost'); }
    return clone(result);
  }
  async review(pageId: string, job: ReviewJob) {
    this.reviewCalls++;
    const current = this.pages.get(pageId)!;
    if (!current.reviews.some(r => r.id === job.id)) {
      current.reviews.push({ id: job.id, status: 'marked', submittedAt: Date.now(), snapshot: clone(job.snapshot), snapshotText: documentText(job.snapshot), snapshotHash: await hashDocument(job.snapshot), sources: clone(job.sources), ...(job.target ? {target:clone(job.target)} : {}), corrections: [] });
    }
    if (this.loseReviewResponse) { this.loseReviewResponse = false; throw new TypeError('Response connection lost'); }
    return clone(current);
  }
  async upload(_blob: Blob, _source: Source, blobId: string) {
    this.uploads.push(blobId);
    return { id: blobId, url: `/api/files/${blobId}` };
  }
}
function existingPage(text = '私の文章です。'): Page {
  return { ...newPage(), title: 'Practice', content: textDocument(text), revision: 1 };
}
function setup(pages: Page[] = []) {
  const storage = new MemoryStorage();
  const server = new MemoryServer(pages);
  let online = true;
  const engine = new NotebookEngine(storage, server, { online: () => online, autoSync: false });
  return { engine, storage, server, setOnline: (value: boolean) => { online = value; } };
}

test('offline edits survive reload and review submission remains queued until acknowledged', async () => {
  const page = existingPage();
  const { engine, storage, server, setOnline } = setup([page]);
  await engine.initialize();
  setOnline(false);
  await engine.update(page.id, { content: textDocument('書き直しました。') });
  await engine.mark(page.id);
  assert.equal(engine.getSnapshot().status, 'offline');
  assert.deepEqual(engine.getSnapshot().pendingReviews, [page.id]);
  assert.equal(server.pages.get(page.id)!.reviews.length, 0);
  const reloaded = new NotebookEngine(storage, server, { online: () => false, autoSync: false });
  await reloaded.initialize();
  assert.equal(documentText(reloaded.getPage(page.id)!.content), '書き直しました。');
  assert.deepEqual(reloaded.getSnapshot().pendingReviews, [page.id]);
  setOnline(true);
  await engine.sync();
  assert.equal(engine.getSnapshot().status, 'saved');
  assert.equal(engine.getSnapshot().pendingReviews.length, 0);
  assert.equal(engine.getSnapshot().message, null);
  assert.equal(server.pages.get(page.id)!.reviews[0].snapshotText, '書き直しました。');
});

test('successful online acknowledgment clears its temporary syncing banner', async () => {
  const page = existingPage();
  const { engine } = setup([page]);
  await engine.initialize();
  await engine.mark(page.id);
  assert.equal(engine.getSnapshot().status, 'saved');
  assert.equal(engine.getSnapshot().pendingReviews.length, 0);
  assert.equal(engine.getSnapshot().message, null);
});

test('equal editor flushes do not dirty the page or produce background writes', async () => {
  const page = existingPage();
  const { engine, server } = setup([page]);
  await engine.initialize();
  await engine.update(page.id, { content: clone(page.content) });
  await engine.update(page.id, { title: page.title, sources: clone(page.sources), parentId: page.parentId });
  await engine.sync();
  assert.equal(server.saved.length, 0);
  assert.equal(engine.getPage(page.id)!.revision, page.revision);
  assert.equal(engine.getSnapshot().status, 'saved');
});

test('page titles within the server limit are saved without silent truncation', async () => {
  const page = existingPage();
  const { engine, server } = setup([page]);
  await engine.initialize();
  const title = 'あ'.repeat(240);
  await engine.update(page.id, { title });
  await engine.sync();
  assert.equal(engine.getPage(page.id)!.title, title);
  assert.equal(server.pages.get(page.id)!.title, title);
  await assert.rejects(engine.update(page.id, { title: 'あ'.repeat(501) }), /500/);
});

test('repeated review clicks deduplicate queued and marked versions but permit a new completed review', async () => {
  const page = existingPage();
  const { engine, storage, server, setOnline } = setup([page]);
  await engine.initialize();
  setOnline(false);
  await Promise.all([engine.mark(page.id), engine.mark(page.id)]);
  await engine.mark(page.id);
  assert.equal(storage.reviews.size, 1);
  setOnline(true);
  await engine.sync();
  await engine.mark(page.id);
  assert.equal(server.pages.get(page.id)!.reviews.length, 1);
  assert.equal(server.reviewCalls, 1);
  server.pages.get(page.id)!.reviews[0].status = 'reviewed';
  server.pages.get(page.id)!.reviews[0].completedAt = Date.now();
  await engine.sync();
  await engine.mark(page.id);
  assert.equal(server.pages.get(page.id)!.reviews.length, 2);
  await engine.update(page.id, { content: textDocument('新しい提出文。') });
  await engine.mark(page.id);
  assert.equal(server.pages.get(page.id)!.reviews.length, 3);
});

test('a late save acknowledgment never overwrites edits typed while syncing', async () => {
  const page = existingPage();
  const { engine, server } = setup([page]);
  await engine.initialize();
  await engine.update(page.id, { content: textDocument('一つ目。') });
  let started!: () => void, release!: () => void;
  const startedPromise = new Promise<void>(resolve => { started = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  server.holdSave = async () => { started(); await held; };
  const syncing = engine.sync();
  await startedPromise;
  await engine.update(page.id, { content: textDocument('二つ目。😀') });
  release();
  await syncing;
  assert.equal(documentText(engine.getPage(page.id)!.content), '二つ目。😀');
  assert.equal(documentText(server.pages.get(page.id)!.content), '二つ目。😀');
  assert.equal(engine.getSnapshot().status, 'saved');
});

test('conflicting devices retain remote writing and one durable local copy', async () => {
  const page = existingPage();
  const { engine, storage, server, setOnline } = setup([page]);
  await engine.initialize();
  setOnline(false);
  await engine.update(page.id, { content: textDocument('この端末の文章。') });
  await engine.mark(page.id);
  const other = { ...page, content: textDocument('別の端末の文章。'), revision: 2 };
  server.pages.set(page.id, clone(other));
  setOnline(true);
  await engine.sync();
  await engine.sync();
  const pages = engine.getSnapshot().pages;
  assert.equal(pages.length, 2);
  assert.equal(documentText(engine.getPage(page.id)!.content), '別の端末の文章。');
  const preserved = pages.find(p => p.id !== page.id)!;
  assert.equal(documentText(preserved.content), 'この端末の文章。');
  assert.equal(preserved.reviews[0].snapshotText, 'この端末の文章。');
  assert.equal(storage.pages.size, 2);
  assert.match(engine.getSnapshot().message!, /local copy/);
  assert.equal(engine.getSnapshot().conflictPageId, preserved.id);
  engine.dismissConflict();
  assert.equal(engine.getSnapshot().conflictPageId, null);
  assert.equal(documentText(engine.getPage(preserved.id)!.content), 'この端末の文章。');
});

test('lost save and review responses retry idempotently without conflict copies or duplicate reviews', async () => {
  const page = existingPage();
  const { engine, server } = setup([page]);
  await engine.initialize();
  await engine.update(page.id, { content: textDocument('応答が失われても残す。') });
  server.loseSaveResponse = true;
  await engine.sync();
  assert.equal(engine.getSnapshot().status, 'offline');
  await engine.sync();
  assert.equal(engine.getSnapshot().pages.length, 1);
  server.loseReviewResponse = true;
  await engine.mark(page.id);
  assert.equal(engine.getSnapshot().pendingReviews.length, 1);
  await engine.sync();
  await engine.mark(page.id);
  assert.equal(server.pages.get(page.id)!.reviews.length, 1);
  assert.equal(engine.getSnapshot().pendingReviews.length, 0);
});

test('review snapshot is immutable when the student edits before reconnecting', async () => {
  const page = existingPage('提出した文。');
  const { engine, server, setOnline } = setup([page]);
  await engine.initialize();
  setOnline(false);
  await engine.mark(page.id);
  await engine.update(page.id, { content: textDocument('提出した後の文。') });
  setOnline(true);
  await engine.sync();
  assert.equal(documentText(server.pages.get(page.id)!.content), '提出した後の文。');
  assert.equal(server.pages.get(page.id)!.reviews[0].snapshotText, '提出した文。');
});

test('a lost review acknowledgment is reconciled before a later device conflict', async () => {
  const page = existingPage();
  const { engine, server } = setup([page]);
  await engine.initialize();
  server.loseReviewResponse = true;
  await engine.mark(page.id);
  assert.equal(engine.getSnapshot().pendingReviews.length, 1);
  await engine.update(page.id, { content: textDocument('この端末で続けて書く。') });
  const remote = server.pages.get(page.id)!;
  server.pages.set(page.id, { ...remote, revision: 2, content: textDocument('他の端末で続けて書く。') });
  await engine.sync();
  assert.equal(engine.getSnapshot().status, 'saved');
  assert.equal(engine.getSnapshot().pendingReviews.length, 0);
  assert.equal(engine.getSnapshot().pages.length, 2);
  assert.equal(server.reviewCalls, 1);
  assert.equal(server.pages.get(page.id)!.reviews.length, 1);
});

test('source blobs upload before page/review sync, stay available offline, and never leak local IDs onto the wire', async () => {
  const page = existingPage();
  const { engine, storage, server, setOnline } = setup([page]);
  await engine.initialize();
  setOnline(false);
  const blobId = await engine.addBlob(new Blob(['source text'], { type: 'text/plain' }));
  const source: Source = { id: crypto.randomUUID(), title: 'Notes.txt', type: 'text', localBlobId: blobId, mime: 'text/plain' };
  await engine.update(page.id, { sources: [source] });
  await engine.mark(page.id);
  setOnline(true);
  await engine.sync();
  assert.equal(server.uploads.length, 1);
  const saved = server.pages.get(page.id)!;
  assert.equal(saved.sources[0].localBlobId, undefined);
  assert.equal(saved.sources[0].url, `/api/files/${blobId}`);
  assert.equal(saved.reviews[0].sources[0].url, `/api/files/${blobId}`);
  assert.equal(engine.getPage(page.id)!.sources[0].localBlobId, blobId);
  let reloadOnline = false;
  const reloaded = new NotebookEngine(storage, server, { online: () => reloadOnline, autoSync: false });
  await reloaded.initialize();
  assert.equal(reloaded.getPage(page.id)!.sources[0].localBlobId, blobId);
  assert.equal(await (await reloaded.getBlob(blobId))!.text(), 'source text');
  reloadOnline = true;
  await reloaded.update(page.id, { content: textDocument('ファイルを保ったまま編集する。') });
  await reloaded.sync();
  assert.equal(server.uploads.length, 1);
  assert.equal(server.pages.get(page.id)!.sources[0].localBlobId, undefined);
});

test('teacher pages are read-only and runtime patches cannot inject teacher fields', async () => {
  const student = existingPage(), teacher = { ...existingPage(), section: 'teacher' as const };
  const { engine } = setup([student, teacher]);
  await engine.initialize();
  await assert.rejects(engine.update(teacher.id, { title: 'Overwrite' }), /read-only/);
  await assert.rejects(engine.mark(teacher.id), /student/);
  await engine.update(student.id, { title: 'Allowed', section: 'teacher', reviews: [{ status: 'reviewed' }] } as Parameters<NotebookEngine['update']>[1]);
  assert.equal(engine.getPage(student.id)!.section, 'student');
  assert.equal(engine.getPage(student.id)!.reviews.length, 0);
});

test('archive cascades through descendants and syncs children before parents', async () => {
  const parent = existingPage(), child = { ...existingPage(), parentId: parent.id }, grandchild = { ...existingPage(), parentId: child.id };
  const { engine, server } = setup([parent, child, grandchild]);
  await engine.initialize();
  await engine.update(parent.id, { archived: true });
  await engine.sync();
  assert.deepEqual(server.saved, [grandchild.id, child.id, parent.id]);
  assert.ok(engine.getSnapshot().pages.every(p => p.archived));
});

test('account changes never copy one user’s offline pages into another account', async () => {
  const page = existingPage('前の利用者の文。');
  const { engine, storage, server, setOnline } = setup([page]);
  await engine.initialize();
  setOnline(false);
  await engine.update(page.id, { content: textDocument('前の利用者の未同期の文。') });
  server.userId = 'learner-two';
  server.pages.clear();
  setOnline(true);
  await engine.sync();
  assert.equal(engine.getSnapshot().userId, 'learner-two');
  assert.equal(engine.getSnapshot().pages.length, 0);
  assert.equal(server.saved.length, 0);
  assert.equal((await storage.load('learner-one')).pages.length, 1);
});

test('an explicit authentication failure hides cached pages and clears offline account hint', async () => {
  const page = existingPage();
  const { engine, storage, server } = setup([page]);
  await engine.initialize();
  server.deny = true;
  await engine.sync();
  assert.equal(engine.getSnapshot().userId, null);
  assert.equal(engine.getSnapshot().pages.length, 0);
  assert.equal(storage.user, null);
  assert.equal(engine.getSnapshot().status, 'error');
});

test('distinct selected passages queue separately and survive offline reload and acknowledgment',async()=>{
  const page=existingPage('日本語😀を勉強する。');
  const {engine,storage,server,setOnline}=setup([page]);
  await engine.initialize();setOnline(false);
  const first={start:0,end:3,quote:'日本語'},second={start:3,end:5,quote:'😀'};
  await engine.mark(page.id,first);await engine.mark(page.id,first);await engine.mark(page.id,second);
  assert.equal(storage.reviews.size,2);
  assert.equal(engine.getSnapshot().pendingReviewTargets.length,2);
  assert.deepEqual(engine.getSnapshot().pendingReviewTargets.map(r=>r.target),[first,second]);
  const reloaded=new NotebookEngine(storage,server,{online:()=>false,autoSync:false});
  await reloaded.initialize();
  assert.deepEqual(reloaded.getSnapshot().pendingReviewTargets.map(r=>r.target),[first,second]);
  setOnline(true);await engine.sync();
  assert.equal(engine.getSnapshot().pendingReviewTargets.length,0);
  assert.deepEqual(server.pages.get(page.id)!.reviews.map(r=>r.target),[first,second]);
  await engine.mark(page.id,second);assert.equal(server.reviewCalls,2);
});

test('selected target survives immutable snapshot, device conflict, and lost-response retries',async()=>{
  const page=existingPage('日本語😀を勉強する。');
  const {engine,server,setOnline}=setup([page]);await engine.initialize();setOnline(false);
  const target={start:3,end:5,quote:'😀'};
  await engine.mark(page.id,target);
  await engine.update(page.id,{content:textDocument('この端末で書き足す。')});
  server.pages.set(page.id,{...page,revision:2,content:textDocument('別の端末の文。')});
  setOnline(true);server.loseReviewResponse=true;await engine.sync();await engine.sync();
  const preserved=engine.getSnapshot().pages.find(p=>p.id!==page.id)!;
  assert.equal(preserved.reviews.length,1);
  assert.deepEqual(preserved.reviews[0].target,target);
  assert.equal(preserved.reviews[0].snapshotText,'日本語😀を勉強する。');
  assert.equal(engine.getSnapshot().pendingReviewTargets.length,0);
});

test('marking validates selected quote against the latest flushed writing',async()=>{
  const page=existingPage('日本語😀です。');const {engine,storage}=setup([page]);await engine.initialize();
  await assert.rejects(engine.mark(page.id,{start:0,end:3,quote:'古い文'}),/does not match/);
  await assert.rejects(engine.mark(page.id,{start:3,end:4,quote:'\ud83d'}),/complete characters/);
  assert.equal(storage.reviews.size,0);
  assert.equal(engine.getSnapshot().pendingReviewTargets.length,0);
});

test('pending live passage coverage deduplicates seeded and shifted writing but permits a different repeated quote',async()=>{
  const original='cat | cat',page=existingPage(original),{engine,server}=setup([page]);await engine.initialize();
  await engine.mark(page.id,{start:0,end:3,quote:'cat'});
  const review=engine.getPage(page.id)!.reviews[0];
  const shifted:DocNode={type:'doc',attrs:{annotations:{version:1,initializedReviewIds:[`${review.id}:marked`]}},content:[{type:'paragraph',content:[{type:'text',text:'new '},{type:'text',text:'cat',marks:[{type:'reviewAnchor',attrs:{reviewId:review.id}}]},{type:'text',text:' | cat'}]}]};
  await engine.update(page.id,{content:shifted,sources:[{id:'context',type:'text',title:'Added context',text:'Fixture.'}]});
  await engine.mark(page.id,{start:4,end:7,quote:'cat'});
  await engine.mark(page.id,{start:5,end:7,quote:'at'});
  assert.equal(server.reviewCalls,1);
  assert.match(engine.getSnapshot().message??'',/already marked/);
  await engine.mark(page.id,{start:10,end:13,quote:'cat'});
  assert.equal(server.reviewCalls,2);
  assert.equal(server.pages.get(page.id)!.reviews.length,2);
});

test('offline pending coverage survives format-only changes while removed and completed anchors permit resubmission',async()=>{
  const text='alpha beta',page=existingPage(text),{engine,storage,server,setOnline}=setup([page]);await engine.initialize();setOnline(false);
  const selected={start:0,end:10,quote:text};await engine.mark(page.id,selected);
  const styled=textDocument(text);styled.content![0].content![0].marks=[{type:'bold'}];
  await engine.update(page.id,{content:styled});await engine.mark(page.id,{start:0,end:5,quote:'alpha'});
  assert.equal(storage.reviews.size,1);
  setOnline(true);await engine.sync();
  const review=engine.getPage(page.id)!.reviews[0],removed=textDocument(text);
  removed.attrs={annotations:{version:1,initializedReviewIds:[`${review.id}:marked`]}};
  await engine.update(page.id,{content:removed});await engine.mark(page.id,selected);
  assert.equal(server.reviewCalls,2,'removed bindings are not silently reattached to identical text');
  for(const result of server.pages.get(page.id)!.reviews)result.status='reviewed';
  await engine.sync();await engine.mark(page.id,selected);
  assert.equal(server.reviewCalls,3,'completed passages may be reviewed again');
});

test('conflict copies and moved review snapshots cannot retain opaque references to another page',async()=>{
  const page=existingPage('A cat.');const {engine,server,setOnline}=setup([page]);await engine.initialize();setOnline(false);
  const content:DocNode={type:'doc',attrs:{annotations:{version:1,initializedReviewIds:['older_pending:marked']}},content:[{type:'paragraph',content:[{type:'text',text:'Local ',marks:[{type:'bold'}]},{type:'text',text:'cat',marks:[{type:'reviewAnchor',attrs:{reviewId:'older_pending'}}]}]}]};
  await engine.update(page.id,{content});await engine.mark(page.id,{start:6,end:9,quote:'cat'});
  server.pages.set(page.id,{...page,revision:2,content:textDocument('Remote writing.')});
  setOnline(true);await engine.sync();
  const conflict=engine.getSnapshot().pages.find(p=>p.id!==page.id)!;
  assert.equal(documentText(conflict.content),'Local cat');
  assert.equal(annotationMetadata(conflict.content),null);
  assert.deepEqual(conflict.content.content![0].content![0].marks,[{type:'bold'}]);
  assert.equal(conflict.content.content![0].content![1].marks,undefined);
  assert.equal(annotationMetadata(conflict.reviews[0].snapshot),null);
  assert.deepEqual(conflict.reviews[0].target,{start:6,end:9,quote:'cat'});
  assert.equal(documentText(server.pages.get(page.id)!.content),'Remote writing.');
});

test('only committed review jobs appear as queued, including during a second click', async () => {
  const page = existingPage();
  const { engine, storage, setOnline } = setup([page]);
  await engine.initialize();
  setOnline(false);
  const persist = storage.putReview.bind(storage);
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  let writes = 0;
  storage.putReview = async (user, job) => {
    writes++;
    await barrier;
    await persist(user, job);
  };
  const marking = engine.mark(page.id);
  assert.equal(engine.getSnapshot().status, 'saving');
  assert.deepEqual(engine.getSnapshot().pendingReviews, []);
  await engine.mark(page.id);
  assert.equal(writes, 1);
  release();
  await marking;
  assert.deepEqual(engine.getSnapshot().pendingReviews, [page.id]);
  assert.equal(engine.getSnapshot().status, 'offline');
});

test('a failed local review write never reaches the server and allows retry', async () => {
  const page = existingPage();
  const { engine, storage, server } = setup([page]);
  await engine.initialize();
  const persist = storage.putReview.bind(storage);
  storage.putReview = async () => { throw new Error('No space'); };
  await assert.rejects(engine.mark(page.id), /No space/);
  assert.equal(engine.getSnapshot().status, 'error');
  assert.deepEqual(engine.getSnapshot().pendingReviews, []);
  await engine.sync();
  assert.equal(server.pages.get(page.id)!.reviews.length, 0);
  storage.putReview = persist;
  await engine.mark(page.id);
  assert.equal(server.pages.get(page.id)!.reviews.length, 1);
});

test('a passage still saving locally during a conflict follows the local copy, including a maximum-length title', async () => {
  const page = existingPage();
  const { engine, storage, server } = setup([page]);
  await engine.initialize();
  const title = '🚃'.repeat(250);
  await engine.update(page.id, { title, content: textDocument('電車の窓。') });
  let saving!: () => void, finishSave!: () => void, finishReview!: () => void;
  const started = new Promise<void>(resolve => { saving = resolve; });
  const held = new Promise<void>(resolve => { finishSave = resolve; });
  const review = new Promise<void>(resolve => { finishReview = resolve; });
  server.holdSave = async () => { saving(); await held; };
  const sync = engine.sync();
  await started;
  const persist = storage.putReview.bind(storage);
  storage.putReview = async (user, job) => { await review; await persist(user, job); };
  const marking = engine.mark(page.id, { start: 0, end: 2, quote: '電車' });
  server.pages.set(page.id, { ...page, revision: 2 });
  finishSave();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(engine.getSnapshot().conflictPageId, null);
  finishReview();
  await Promise.all([sync, marking]);
  const preserved = engine.getPage(engine.getSnapshot().conflictPageId!)!;
  assert.equal(preserved.reviews[0].target!.quote, '電車');
  assert.equal(server.pages.get(page.id)!.reviews.length, 0);
  assert.ok(preserved.title.length <= 500);
  assert.match(preserved.title, /^(🚃)+ · local copy$/u);
});

test('offline retry cannot dismiss or turn a failed local write into a saved state', async () => {
  const page = existingPage();
  const { engine, storage, setOnline } = setup([page]);
  await engine.initialize();
  setOnline(false);
  storage.putPage = async () => { throw new Error('Quota exceeded'); };
  await assert.rejects(engine.update(page.id, { title: 'Draft' }), /Quota/);
  engine.dismissConflict();
  await engine.sync();
  assert.equal(engine.getSnapshot().status, 'error');
  assert.match(engine.getSnapshot().message!, /could not save/);
});
