'use client';

import { useSyncExternalStore } from 'react';
import { documentText, newPage, validateParent, validateReviewTarget, type DocNode, type Page, type ReviewTarget, type Source } from './model.ts';
import { stripAnnotationBindings } from './annotations.ts';
import { pendingPassageCovered } from './review-coverage.ts';

export type SaveStatus = 'saved' | 'saving' | 'offline' | 'syncing' | 'error';
export interface PendingReviewTarget {
  pageId: string;
  reviewId: string;
  target: ReviewTarget;
  snapshot: DocNode;
}
export interface NotebookSnapshot {
  pages: Page[];
  ready: boolean;
  status: SaveStatus;
  message: string | null;
  pendingReviews: string[];
  pendingReviewTargets: PendingReviewTarget[];
  userId: string | null;
  conflictPageId: string | null;
}
export interface LocalPage {
  page: Page;
  dirty: boolean;
  baseRevision: number;
  sequence: number;
}
export interface ReviewJob {
  id: string;
  pageId: string;
  snapshot: DocNode;
  sources: Source[];
  target?: ReviewTarget;
  createdAt: number;
}
export interface NotebookPersistence {
  lastUser(): Promise<string | null>;
  setLastUser(userId: string | null): Promise<void>;
  load(userId: string): Promise<{ pages: LocalPage[]; reviews: ReviewJob[] }>;
  putPage(userId: string, page: LocalPage): Promise<void>;
  putReview(userId: string, job: ReviewJob): Promise<void>;
  deleteReview(userId: string, id: string): Promise<void>;
  putBlob(userId: string, id: string, blob: Blob): Promise<void>;
  getBlob(userId: string, id: string): Promise<Blob | undefined>;
}
export interface NotebookTransport {
  notebook(): Promise<{ userId: string; pages: Page[] }>;
  save(page: Page, baseRevision: number): Promise<Page>;
  review(pageId: string, job: ReviewJob): Promise<Page>;
  upload(blob: Blob, source: Source, blobId: string): Promise<{ id: string; url: string }>;
}
export class NotebookHttpError extends Error {
  status: number;
  page?: Page;
  constructor(message: string, status: number, page?: Page) { super(message); this.status = status; this.page = page; }
}

const initialSnapshot: NotebookSnapshot = {
  pages: [], ready: false, status: 'saving', message: null, pendingReviews: [], pendingReviewTargets: [], userId: null, conflictPageId: null,
};
const copy = <T,>(value: T): T => structuredClone(value);
const sourceSignature = (sources: Source[]) => JSON.stringify(sources.map(({ localBlobId: _local, ...s }) => s));
const sameEditablePage = (a: Page, b: Page) => JSON.stringify({ title: a.title, parentId: a.parentId, content: a.content, sources: a.sources, archived: a.archived })
  === JSON.stringify({ title: b.title, parentId: b.parentId, content: b.content, sources: b.sources, archived: b.archived });
const reviewSignature = (page: Page) => page.reviews.map(r => `${r.id}:${r.status}:${r.completedAt ?? ''}`).join('|');
const reviewQueuedOnline = 'Saved in the review queue. Syncing it now.';
const reviewQueuedOffline = 'Review queued on this device. It will be marked when you reconnect.';
const reviewQueueMessages = new Set([reviewQueuedOnline, reviewQueuedOffline]);
function retainDeviceSources(remote: Source[], local: Source[] = []): Source[] {
  const byId = new Map(local.map(source => [source.id, source]));
  return remote.map(source => {
    const device = byId.get(source.id);
    // Stable upload IDs let us retain an offline copy without trusting an old
    // blob when another device has replaced the attachment.
    return device?.localBlobId && source.url === `/api/files/${device.localBlobId}`
      ? { ...source, localBlobId: device.localBlobId } : source;
  });
}

/** The engine is independent of React and IndexedDB so sync races can be tested. */
export class NotebookEngine {
  private records = new Map<string, LocalPage>();
  private savingReviews = new Map<string, ReviewJob>();
  private reviews = new Map<string, ReviewJob>();
  private uploads = new Map<string, { id: string; url: string }>();
  private listeners = new Set<() => void>();
  private snapshot: NotebookSnapshot = initialSnapshot;
  private initializing: Promise<void> | undefined;
  private syncing: Promise<void> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private scope = 0;
  private localWriteFailure = false;
  private failedSyncs = 0;
  private savingWrites = new Set<Promise<void>>();
  private readonly online: () => boolean;
  private readonly autoSync: boolean;
  private readonly persistence: NotebookPersistence;
  private readonly transport: NotebookTransport;

  constructor(persistence: NotebookPersistence, transport: NotebookTransport,
    options: { online?: () => boolean; autoSync?: boolean } = {}) {
    this.persistence = persistence;
    this.transport = transport;
    this.online = options.online ?? (() => typeof navigator === 'undefined' || navigator.onLine);
    this.autoSync = options.autoSync ?? true;
  }

  getSnapshot = (): NotebookSnapshot => this.snapshot;
  getPage = (id: string): Page | undefined => this.records.get(id)?.page;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(patch: Partial<NotebookSnapshot> = {}) {
    this.snapshot = {
      ...this.snapshot,
      pages: Array.from(this.records.values(), r => r.page),
      pendingReviews: [...new Set(Array.from(this.reviews.values(), r => r.pageId))],
      pendingReviewTargets: [...this.reviews.values()].flatMap(r => r.target ? [{ pageId: r.pageId, reviewId: r.id, target: r.target, snapshot: r.snapshot }] : []),
      ...patch,
    };
    this.listeners.forEach(listener => listener());
  }
  private pending() { return this.reviews.size > 0 || [...this.records.values()].some(r => r.dirty); }
  private settledStatus(): SaveStatus {
    if (this.localWriteFailure) return 'error';
    if (this.savingReviews.size || this.savingWrites.size) return 'saving';
    if (!this.online()) return 'offline';
    return this.pending() ? 'saving' : 'saved';
  }
  private persist(write: Promise<void>): Promise<void> {
    this.savingWrites.add(write);
    write.then(() => this.savingWrites.delete(write), () => this.savingWrites.delete(write));
    return write.catch(error => {
      this.localWriteFailure = true;
      this.publish({ status: 'error', message: 'This device could not save your latest edit. Keep this page open and copy your writing before closing it.' });
      throw error;
    });
  }
  async flushLocal(): Promise<void> { await Promise.all([...this.savingWrites]); }
  private queueSync() {
    if (!this.autoSync || !this.online()) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.sync(); }, Math.min(60_000, 900 * 2 ** Math.min(this.failedSyncs, 7)));
  }
  private async selectUser(userId: string) {
    if (this.snapshot.userId === userId) return;
    this.scope++;
    this.localWriteFailure = false;
    const generation = this.scope;
    this.records.clear(); this.reviews.clear(); this.savingReviews.clear(); this.uploads.clear();
    this.publish({ userId, conflictPageId: null, message: null, ready: false, pages: [], pendingReviews: [] });
    const cached = await this.persistence.load(userId);
    if (generation !== this.scope) return;
    cached.pages.forEach(r => this.records.set(r.page.id, r));
    cached.reviews.forEach(r => this.reviews.set(r.id, r));
    await this.persistence.setLastUser(userId);
    this.publish({ ready: true, status: this.settledStatus() });
  }
  private async mergeRemote(pages: Page[], generation: number) {
    const userId = this.snapshot.userId;
    if (!userId || generation !== this.scope) return;
    for (const page of pages) {
      const current = this.records.get(page.id);
      if (!current || (!current.dirty && (current.page.revision !== page.revision || current.page.updatedAt !== page.updatedAt || reviewSignature(current.page) !== reviewSignature(page)))) {
        const localPage = { ...page, sources: retainDeviceSources(page.sources, current?.page.sources) };
        const record: LocalPage = { page: localPage, dirty: false, baseRevision: page.revision, sequence: current?.sequence ?? 0 };
        this.records.set(page.id, record);
        await this.persist(this.persistence.putPage(userId, copy(record)));
      } else if (current.dirty && reviewSignature(current.page) !== reviewSignature(page)) {
        // Teacher results never overwrite a locally edited student document.
        const record = { ...current, page: { ...current.page, reviews: page.reviews } };
        this.records.set(page.id, record);
        await this.persist(this.persistence.putPage(userId, copy(record)));
      }
      // If a response was lost after committing, the next read is also an ack.
      // Reconcile before conflict handling can move a queued job to a copy.
      for (const review of page.reviews) {
        const queued = this.reviews.get(review.id);
        if (queued?.pageId === page.id && JSON.stringify(queued.snapshot) === JSON.stringify(review.snapshot) && sourceSignature(queued.sources) === sourceSignature(review.sources) && JSON.stringify(queued.target??null) === JSON.stringify(review.target??null)) {
          this.reviews.delete(queued.id);
          await this.persist(this.persistence.deleteReview(userId, queued.id));
        }
      }
      if (generation !== this.scope) return;
    }
    this.publish();
  }

  initialize(): Promise<void> {
    if (this.initializing) return this.initializing;
    this.initializing = this.initializeOnce();
    return this.initializing;
  }
  private async initializeOnce() {
    try {
      const lastUser = await this.persistence.lastUser();
      if (lastUser) await this.selectUser(lastUser);
      if (!this.online()) {
        this.publish({ ready: true, status: 'offline', message: lastUser ? null : 'Connect once to open this notebook. It will then be available offline.' });
        return;
      }
      const remote = await this.transport.notebook();
      await this.selectUser(remote.userId);
      await this.mergeRemote(remote.pages, this.scope);
      this.publish({ ready: true, status: this.settledStatus() });
      if (this.pending()) this.queueSync();
    } catch (error) { await this.handleError(error); }
  }
  private async handleError(error: unknown) {
    this.failedSyncs++;
    if (error instanceof NotebookHttpError && [401, 403].includes(error.status)) {
      this.scope++;
      this.records.clear(); this.reviews.clear(); this.savingReviews.clear(); this.uploads.clear();
      await this.persistence.setLastUser(null);
      this.publish({ ready: true, userId: null, conflictPageId: null, status: 'error', message: 'Sign in to open and sync your notebook.' });
      return;
    }
    if (this.localWriteFailure) {
      this.publish({ status: 'error' });
      return;
    }
    const networkFailure = error instanceof TypeError || !this.online();
    this.publish({ ready: true, status: networkFailure ? 'offline' : 'error', message: networkFailure
      ? (this.snapshot.userId ? 'Your edits stay on this device. Sync will resume when the connection returns.' : 'Connect once to open this notebook.')
      : error instanceof Error ? error.message : 'Sync could not finish. Your local writing is preserved.' });
  }

  async create(parentId: string | null = null): Promise<Page> {
    const userId = this.requireUser();
    const page = newPage('student', parentId);
    validateParent(page, [...this.records.values()].map(r => r.page));
    const record = { page, dirty: true, baseRevision: 0, sequence: 1 };
    this.records.set(page.id, record);
    this.publish({ status: this.localWriteFailure ? 'error' : 'saving' });
    await this.persist(this.persistence.putPage(userId, copy(record)));
    if (!this.online()) this.publish({ status: this.settledStatus() });
    this.queueSync();
    return page;
  }
  private requireUser(): string {
    if (!this.snapshot.ready || !this.snapshot.userId) throw new Error('Open your notebook before making changes.');
    return this.snapshot.userId;
  }
  async update(id: string, patch: { title?: string; content?: DocNode; parentId?: string | null; sources?: Source[]; archived?: boolean }): Promise<void> {
    const userId = this.requireUser();
    const old = this.records.get(id);
    if (!old) throw new Error('This page could not be found.');
    if (old.page.section !== 'student') throw new Error('Teacher notes are read-only.');
    // Whitelist at runtime too: callers cannot smuggle reviews/section into a save.
    const allowed: Partial<Page> = {};
    if (patch.title !== undefined) {
      if (typeof patch.title !== 'string' || patch.title.length > 500) throw new Error('Page titles can contain up to 500 characters.');
      allowed.title = patch.title;
    }
    if (patch.content !== undefined) allowed.content = copy(patch.content);
    if (patch.parentId !== undefined) allowed.parentId = patch.parentId;
    if (patch.sources !== undefined) allowed.sources = copy(patch.sources);
    if (patch.archived !== undefined) allowed.archived = patch.archived;
    const changed = (Object.keys(allowed) as (keyof Page)[]).some(key => {
      const before = old.page[key], after = allowed[key];
      return key === 'content' || key === 'sources' ? JSON.stringify(before) !== JSON.stringify(after) : before !== after;
    });
    if (!changed) return;
    const page = { ...old.page, ...allowed, updatedAt: Date.now() };
    if (!page.archived) validateParent(page, [...this.records.values()].map(r => r.page));
    const record = { ...old, page, dirty: true, sequence: old.sequence + 1 };
    this.records.set(id, record);
    // Do not rerender the whole notebook for every editor transaction.
    const contentOnly = Object.keys(patch).every(key => key === 'content');
    if (!contentOnly || !old.dirty || this.snapshot.status === 'offline') {
      this.publish({ status: this.localWriteFailure ? 'error' : 'saving' });
    }
    await this.persist(this.persistence.putPage(userId, copy(record)));
    if (!this.online()) this.publish({ status: this.settledStatus() });
    if (patch.archived === true) {
      // Keep the hierarchy intact offline; sync sends children before parents.
      const children = [...this.records.values()].filter(r => r.page.parentId === id && !r.page.archived && r.page.section === 'student');
      for (const child of children) await this.update(child.page.id, { archived: true });
    }
    this.queueSync();
  }
  async mark(id: string, target?: ReviewTarget): Promise<void> {
    const userId = this.requireUser();
    const page = this.getPage(id);
    if (!page || page.section !== 'student' || page.archived) throw new Error('Only an active student page can be marked for review.');
    const snapshot = copy(page.content);
    const sources = copy(page.sources);
    const selected = target === undefined ? undefined : validateReviewTarget(documentText(snapshot), target);
    const candidates=[...page.reviews,...[...this.reviews.values(), ...this.savingReviews.values()].filter(job=>job.pageId===id).map(job=>({...job,status:'marked' as const}))];
    if (pendingPassageCovered(snapshot,selected,candidates)) {
      this.publish({ message: selected ? 'This passage is already marked for review.' : 'This version is already marked for review.' }); return;
    }
    const job: ReviewJob = { id: crypto.randomUUID(), pageId: id, snapshot, sources, ...(selected ? {target:selected} : {}), createdAt: Date.now() };
    // Reserve the passage for duplicate clicks. Only committed jobs may appear
    // as queued in the editor or be picked up by a concurrent sync.
    const generation = this.scope;
    this.savingReviews.set(job.id, job);
    this.publish({ status: this.settledStatus() });
    try {
      await this.persist(this.persistence.putReview(userId, copy(job)));
    } finally {
      this.savingReviews.delete(job.id);
    }
    if (generation !== this.scope) return;
    this.reviews.set(job.id, job);
    this.publish({ status: this.settledStatus(), message: this.online() ? reviewQueuedOnline : reviewQueuedOffline });
    if (this.online()) await this.sync();
  }
  async addBlob(blob: Blob): Promise<string> {
    const userId = this.requireUser();
    if (blob.size > 20 * 1024 * 1024) throw new Error('Choose a file smaller than 20 MB.');
    const id = crypto.randomUUID();
    await this.persist(this.persistence.putBlob(userId, id, blob));
    return id;
  }
  async getBlob(id: string): Promise<Blob | undefined> {
    const userId = this.snapshot.userId;
    return userId ? this.persistence.getBlob(userId, id) : undefined;
  }
  dismissConflict = () => { this.publish({ conflictPageId: null }); };
  dismissMessage = () => { this.publish({ message: null }); };

  private async materializeSources(sources: Source[], userId: string, generation: number): Promise<Source[]> {
    const result: Source[] = [];
    for (const source of sources) {
      if (!source.localBlobId) { result.push(copy(source)); continue; }
      if (source.url === `/api/files/${source.localBlobId}`) {
        const { localBlobId: _local, ...uploadedSource } = source;
        result.push(copy(uploadedSource)); continue;
      }
      let uploaded = this.uploads.get(source.localBlobId);
      if (!uploaded) {
        const blob = await this.persistence.getBlob(userId, source.localBlobId);
        if (!blob) throw new Error(`The local file “${source.title}” is missing. Reattach it before syncing.`);
        uploaded = await this.transport.upload(blob, source, source.localBlobId);
        if (generation !== this.scope) throw new Error('Notebook identity changed during upload.');
        this.uploads.set(source.localBlobId, uploaded);
      }
      const { localBlobId: _local, ...rest } = source;
      result.push({ ...rest, url: uploaded.url });
    }
    return result;
  }
  private dirtyInOrder(): LocalPage[] {
    const depth = (page: Page) => {
      let n = 0, id = page.parentId;
      const seen = new Set<string>();
      while (id && !seen.has(id)) { seen.add(id); n++; id = this.records.get(id)?.page.parentId ?? null; }
      return n;
    };
    return [...this.records.values()].filter(r => r.dirty).sort((a, b) => {
      if (a.page.archived !== b.page.archived) return a.page.archived ? -1 : 1;
      return a.page.archived ? depth(b.page) - depth(a.page) : depth(a.page) - depth(b.page);
    });
  }
  private async acceptSave(serverPage: Page, sentSequence: number, userId: string, generation: number) {
    if (generation !== this.scope) return;
    const current = this.records.get(serverPage.id);
    if (!current) return;
    const unchanged = current.sequence === sentSequence;
    const record: LocalPage = unchanged
      ? { page: { ...serverPage, sources: retainDeviceSources(serverPage.sources, current.page.sources) }, dirty: false, baseRevision: serverPage.revision, sequence: current.sequence }
      : { ...current, baseRevision: serverPage.revision, page: { ...current.page, revision: serverPage.revision, reviews: serverPage.reviews } };
    this.records.set(serverPage.id, record);
    await this.persist(this.persistence.putPage(userId, copy(record)));
  }
  private async preserveConflict(id: string, remote: Page, userId: string, generation: number) {
    if (generation !== this.scope) return;
    // A review can be submitted while a page save is in flight. Let any
    // pending local writes finish before separating the two versions.
    while ([...this.savingReviews.values()].some(job => job.pageId === id)) {
      await this.flushLocal();
      if (generation !== this.scope) return;
    }
    const local = this.records.get(id);
    if (!local) return;
    const queued = [...this.reviews.values()].filter(job => job.pageId === id);
    const conflict = newPage('student', local.page.parentId);
    const suffix = ' · local copy';
    const title = (local.page.title || 'Untitled').slice(0, 500 - suffix.length).replace(/[\uD800-\uDBFF]$/, '');
    conflict.title = title + suffix;
    conflict.content = stripAnnotationBindings(copy(local.page.content));
    conflict.sources = copy(local.page.sources);
    conflict.archived = false;
    if (conflict.parentId && (this.records.get(conflict.parentId)?.page.archived || !this.records.has(conflict.parentId))) conflict.parentId = null;
    const record: LocalPage = { page: conflict, dirty: true, baseRevision: 0, sequence: 1 };
    const serverRecord: LocalPage = { page: { ...remote, sources: retainDeviceSources(remote.sources, local.page.sources) }, dirty: false, baseRevision: remote.revision, sequence: local.sequence + 1 };
    // Both are durable before continuing. No device's writing is discarded.
    this.records.set(conflict.id, record);
    this.records.set(id, serverRecord);
    await this.persist(this.persistence.putPage(userId, copy(record)));
    await this.persist(this.persistence.putPage(userId, copy(serverRecord)));
    // A review queued on this device belongs with its preserved local copy.
    for (const job of queued) {
      if (generation !== this.scope) return;
      const moved = { ...job, pageId: conflict.id, snapshot: stripAnnotationBindings(job.snapshot) };
      this.reviews.set(job.id, moved);
      await this.persist(this.persistence.putReview(userId, copy(moved)));
    }
    if (generation !== this.scope) return;
    this.publish({ conflictPageId: conflict.id, message: `Another device changed “${local.page.title || 'Untitled'}”. Your writing is preserved in “${conflict.title}”.` });
  }
  sync(): Promise<void> {
    if (this.syncing) return this.syncing;
    clearTimeout(this.timer);
    this.syncing = this.syncOnce().finally(() => {
      this.syncing = undefined;
      if (this.pending() && this.snapshot.status !== 'error') this.queueSync();
    });
    return this.syncing;
  }
  private async syncOnce() {
    if (!this.snapshot.ready) await this.initialize();
    if (!this.online()) { this.publish({ status: this.settledStatus() }); return; }
    this.publish({ status: 'syncing' });
    try {
      const remote = await this.transport.notebook();
      await this.selectUser(remote.userId);
      const generation = this.scope, userId = remote.userId;
      await this.mergeRemote(remote.pages, generation);
      await this.flushLocal();
      // Bound each pass so long typing sessions do not create a network loop.
      for (let pass = 0; pass < 3 && generation === this.scope; pass++) {
        for (const queued of this.dirtyInOrder()) {
          const current = this.records.get(queued.page.id);
          if (!current?.dirty) continue;
          const sent = copy(current);
          const sources = await this.materializeSources(sent.page.sources, userId, generation);
          const submittedPage = { ...sent.page, sources };
          try {
            const page = await this.transport.save(submittedPage, sent.baseRevision);
            await this.acceptSave(page, sent.sequence, userId, generation);
          } catch (error) {
            if (error instanceof NotebookHttpError && error.status === 409 && error.page) {
              // A request may commit successfully even when its response is lost.
              if (error.page.section === 'student' && sameEditablePage(submittedPage, error.page)) await this.acceptSave(error.page, sent.sequence, userId, generation);
              else await this.preserveConflict(sent.page.id, error.page, userId, generation);
            }
            else throw error;
          }
        }
        if (generation !== this.scope) return;
        for (const queued of [...this.reviews.values()]) {
          const page = this.records.get(queued.pageId);
          if (!page || page.dirty) continue;
          const sources = await this.materializeSources(queued.sources, userId, generation);
          const job = { ...queued, sources };
          this.reviews.set(job.id, job);
          await this.persist(this.persistence.putReview(userId, copy(job)));
          const serverPage = await this.transport.review(job.pageId, job);
          if (generation !== this.scope) return;
          // Page may have been edited while the review request was in flight.
          const latest = this.records.get(job.pageId)!;
          const record = { ...latest, page: { ...latest.page, reviews: serverPage.reviews } };
          this.records.set(job.pageId, record);
          await this.persist(this.persistence.putPage(userId, copy(record)));
          this.reviews.delete(job.id);
          await this.persist(this.persistence.deleteReview(userId, job.id));
        }
        if (!this.pending()) break;
      }
      if (generation !== this.scope) return;
      this.failedSyncs = 0;
      this.localWriteFailure = false;
      // Queue banners describe an unacknowledged operation, not a permanent
      // notice. Do not erase independent conflict or error messages here.
      const message = !this.reviews.size && reviewQueueMessages.has(this.snapshot.message ?? '') ? null : this.snapshot.message;
      this.publish({ status: this.settledStatus(), message });
    } catch (error) { await this.handleError(error); }
  }
}

const databaseName = 'study-xt-notebook-v1';
function indexedPersistence(): NotebookPersistence {
  let opening: Promise<IDBDatabase> | undefined;
  const database = () => opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('This browser does not provide local notebook storage.')); return; }
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ['pages', 'reviews', 'blobs', 'metadata']) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'key' });
    };
    request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
    request.onerror = () => reject(request.error ?? new Error('Could not open local notebook storage.'));
    request.onblocked = () => reject(new Error('Close older notebook tabs to update local storage.'));
  });
  async function read<T>(store: string, key: string): Promise<T | undefined> {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const request = tx.objectStore(store).get(key);
      request.onsuccess = () => resolve(request.result?.value as T | undefined);
      request.onerror = () => reject(request.error);
    });
  }
  async function write(store: string, key: string, value: unknown, remove = false): Promise<void> {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const target = tx.objectStore(store);
      if (remove) target.delete(key); else target.put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Local storage write failed.'));
    });
  }
  async function list<T>(store: string, userId: string): Promise<T[]> {
    const db = await database();
    const prefix = `${userId}:`;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const request = tx.objectStore(store).getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
      request.onsuccess = () => resolve(request.result.map(row => row.value as T));
      request.onerror = () => reject(request.error);
    });
  }
  return {
    lastUser: async () => (await read<string>('metadata', 'lastUser')) ?? null,
    setLastUser: userId => write('metadata', 'lastUser', userId),
    load: async userId => ({ pages: await list<LocalPage>('pages', userId), reviews: await list<ReviewJob>('reviews', userId) }),
    putPage: (userId, record) => write('pages', `${userId}:${record.page.id}`, record),
    putReview: (userId, job) => write('reviews', `${userId}:${job.id}`, job),
    deleteReview: (userId, id) => write('reviews', `${userId}:${id}`, undefined, true),
    putBlob: (userId, id, blob) => write('blobs', `${userId}:${id}`, blob),
    getBlob: (userId, id) => read<Blob>('blobs', `${userId}:${id}`),
  };
}
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...init });
  if (response.redirected || !response.headers.get('content-type')?.includes('application/json')) {
    throw new NotebookHttpError('Sign in to open and sync your notebook.', 401);
  }
  const body = await response.json().catch(() => ({})) as { error?: string; page?: Page };
  if (!response.ok) throw new NotebookHttpError(body.error ?? 'The server could not complete this request.', response.status, body.page);
  return body as T;
}
const transport: NotebookTransport = {
  notebook: () => request('/api/notebook'),
  save: async (page, baseRevision) => (await request<{ page: Page }>(`/api/pages/${encodeURIComponent(page.id)}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ baseRevision, title: page.title, parentId: page.parentId, content: page.content, sources: page.sources, archived: page.archived }),
  })).page,
  review: async (pageId, job) => (await request<{ page: Page }>(`/api/pages/${encodeURIComponent(pageId)}/reviews`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: job.id, snapshot: job.snapshot, sources: job.sources, ...(job.target ? {target:job.target} : {}) }),
  })).page,
  upload: (blob, source, blobId) => request('/api/uploads', {
    method: 'POST', headers: { 'Content-Type': source.mime || blob.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(source.title), 'X-Upload-Id': blobId }, body: blob,
  }),
};
const notebook = new NotebookEngine(indexedPersistence(), transport);
let listenersInstalled = false;
export function initializeNotebook(): Promise<void> {
  if (typeof window !== 'undefined' && !listenersInstalled) {
    listenersInstalled = true;
    window.addEventListener('online', () => { void notebook.sync(); });
    window.addEventListener('offline', () => { void notebook.sync(); });
    window.addEventListener('focus', () => { void notebook.sync(); });
    // Teacher edits arrive from another client. Refresh an idle, visible
    // notebook without coupling network requests to the writing hot path.
    // Error/offline/saving states keep their existing retry/backoff behavior.
    window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine && notebook.getSnapshot().status === 'saved') void notebook.sync();
    }, 15_000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void notebook.sync();
      else window.dispatchEvent(new Event('notebook:flush-editor'));
    });
  }
  return notebook.initialize();
}
export function useNotebook(): NotebookSnapshot { return useSyncExternalStore(notebook.subscribe, notebook.getSnapshot, () => initialSnapshot); }
export const getPage = (id: string): Page | undefined => notebook.getPage(id);
export const createPage = (parentId: string | null = null): Promise<Page> => notebook.create(parentId);
export const updatePage = (id: string, patch: Parameters<NotebookEngine['update']>[1]): Promise<void> => notebook.update(id, patch);
export const markForReview = (id: string, target?: ReviewTarget): Promise<void> => notebook.mark(id, target);
export const dismissConflict = notebook.dismissConflict;
export const isQueueNotice = (message: string) => reviewQueueMessages.has(message);
export const syncNow = (): Promise<void> => notebook.sync();
export const addBlob = (file: Blob): Promise<string> => notebook.addBlob(file);
export const getBlob = (id: string): Promise<Blob | undefined> => notebook.getBlob(id);
export const dismissMessage = (): void => notebook.dismissMessage();
