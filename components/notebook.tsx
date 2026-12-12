"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileText, LoaderCircle, LockKeyhole, MoreHorizontal, Move, Plus, Search, X } from "lucide-react";
import type { DocNode, Page, Section } from "@/lib/model";
import { documentText } from "@/lib/model";
import { createPage, initializeNotebook, syncNow, updatePage, useNotebook } from "@/lib/store";
import { PageEditor } from "./page-editor";
import NotebookSurface from "./notebook-surface";
import type { Editor } from "@tiptap/react";
import SourcesPanel from "./sources-panel";
import "./notebook.css";

function pageLabel(page: Page) { return page.title.trim() || "Untitled"; }
function flushEditor() { window.dispatchEvent(new CustomEvent("notebook:flush-editor")); }
type FolderMenu = { pageId: string; x: number; y: number };

function PageTree({ pages, section, selectedId, expanded, onExpand, onSelect, onCreate, onMenu }: {
  pages: Page[]; section: Section; selectedId: string | null; expanded: Set<string>;
  onExpand: (id: string) => void; onSelect: (id: string) => void; onCreate: (id: string) => void;
  onMenu: (menu: FolderMenu, trigger?: HTMLElement) => void;
}) {
  const children = useMemo(() => {
    const map = new Map<string | null, Page[]>();
    for (const page of pages.filter(p => p.section === section)) {
      if (!map.has(page.parentId)) map.set(page.parentId, []);
      map.get(page.parentId)!.push(page);
    }
    return map;
  }, [pages, section]);
  function branch(parentId: string | null, depth: number, seen: Set<string>): React.ReactNode {
    if (depth > 30) return null;
    return (children.get(parentId) ?? []).map(page => {
      if (seen.has(page.id)) return null;
      const nextSeen = new Set(seen).add(page.id);
      const hasChildren = !!children.get(page.id)?.length;
      const open = expanded.has(page.id);
      return <div className="tree-branch" key={page.id}>
        <div className={`tree-row ${selectedId === page.id ? "selected" : ""}`} style={{ "--depth": depth } as React.CSSProperties}
          onContextMenu={event => { if (section === "student") { event.preventDefault(); onMenu({ pageId: page.id, x: event.clientX, y: event.clientY }, event.currentTarget.querySelector<HTMLButtonElement>(".tree-page") ?? undefined); } }}>
          <button className={`tree-chevron ${hasChildren ? "" : "empty"}`} aria-label={`${open ? "Collapse" : "Expand"} ${pageLabel(page)}`} onClick={() => onExpand(page.id)} disabled={!hasChildren}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button>
          <button className="tree-page" onClick={() => onSelect(page.id)} aria-current={selectedId === page.id ? "page" : undefined}><FileText size={15} strokeWidth={1.4} /><span>{pageLabel(page)}</span></button>
          {section === "student" && <><button className="tree-add" aria-label={`New page inside ${pageLabel(page)}`} title="New page inside" onClick={() => onCreate(page.id)}><Plus size={14} /></button><button className="tree-options" aria-label={`Options for ${pageLabel(page)}`} onClick={event => { const box = event.currentTarget.getBoundingClientRect(); onMenu({ pageId: page.id, x: box.right, y: box.bottom }, event.currentTarget); }}><MoreHorizontal size={15} /></button></>}
        </div>
        {hasChildren && open && <div className="tree-children">{branch(page.id, depth + 1, nextSeen)}</div>}
      </div>;
    });
  }
  return <div className="page-tree">{branch(null, 0, new Set())}{!pages.some(p => p.section === section) && <p className="tree-empty">{section === "teacher" ? "No teacher notes yet." : "No pages yet."}</p>}</div>;
}

function MoveDialog({ page, pages, onClose, onMove }: { page: Page; pages: Page[]; onClose: () => void; onMove: (parentId: string | null) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [parent, setParent] = useState(page.parentId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  const descendants = new Set([page.id]);
  let added = true;
  while (added) { added = false; for (const item of pages) if (item.parentId && descendants.has(item.parentId) && !descendants.has(item.id)) { descendants.add(item.id); added = true; } }
  return <dialog ref={dialog} className="notebook-dialog move-dialog" aria-labelledby="move-title" onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-heading"><h2 id="move-title">Move page</h2><button className="icon-button" aria-label="Close" onClick={onClose}><X size={18} /></button></div>
    <label className="field-label" htmlFor="page-parent">Put “{pageLabel(page)}” inside</label>
    <select id="page-parent" value={parent} onChange={event => setParent(event.target.value)}><option value="">My notes</option>{pages.filter(p => p.section === page.section && !descendants.has(p.id)).map(p => <option key={p.id} value={p.id}>{pageLabel(p)}</option>)}</select>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <div className="dialog-footer"><button className="text-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={busy} onClick={async () => { setBusy(true); try { await onMove(parent || null); onClose(); } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not move page."); } finally { setBusy(false); } }}>{busy ? "Moving…" : "Move"}</button></div>
  </dialog>;
}

export default function Notebook({canvas=false}:{canvas?:boolean}={}) {
  const state = useNotebook();
  const [activeEditor,setActiveEditor] = useState<Editor|null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLocaleLowerCase());
  const [navSection, setNavSection] = useState<Section>("student");
  const [navOpen, setNavOpen] = useState(false);
  const [navPinned, setNavPinned] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [sourcesPinned, setSourcesPinned] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [folderMenu, setFolderMenu] = useState<FolderMenu | null>(null);
  const [moveTarget, setMoveTarget] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [initializationError, setInitializationError] = useState<string | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const titlePage = useRef<string | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const studentTab = useRef<HTMLButtonElement>(null);
  const teacherTab = useRef<HTMLButtonElement>(null);
  const sourceTab = useRef<HTMLButtonElement>(null);
  const navRegion = useRef<HTMLDivElement>(null);
  const sourceRegion = useRef<HTMLDivElement>(null);
  const folderMenuRef = useRef<HTMLDivElement>(null);
  const folderTrigger = useRef<HTMLElement | null>(null);
  const navCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sourceCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ignoreNavFocus = useRef(false);
  const ignoreSourceFocus = useRef(false);
  const lastStoreMessage = useRef<string | null>(null);
  const pages = useMemo(() => state.pages.filter(p => !p.archived), [state.pages]);
  const page = pages.find(p => p.id === selectedId) ?? pages.find(p => p.section === "student") ?? pages[0];
  const readOnly = page?.section === "teacher";
  const movePage = pages.find(p => p.id === moveTarget);
  const searchResults = useMemo(() => deferredQuery ? pages.filter(p => p.section === navSection && `${p.title}\n${documentText(p.content)}\n${p.sources.map(s => `${s.title}\n${s.text ?? ""}`).join("\n")}`.toLocaleLowerCase().includes(deferredQuery)) : [], [deferredQuery, pages, navSection]);
  const notify = useCallback((text: string, error = false) => setToast({ text, error }), []);

  function clearNavTimer() { if (navCloseTimer.current) clearTimeout(navCloseTimer.current); }
  function clearSourceTimer() { if (sourceCloseTimer.current) clearTimeout(sourceCloseTimer.current); }
  function closeNavigation(returnFocus = false) {
    clearNavTimer(); setNavOpen(false); setNavPinned(false); setFolderMenu(null);
    if (returnFocus) { ignoreNavFocus.current = true; (navSection === "student" ? studentTab : teacherTab).current?.focus(); queueMicrotask(() => { ignoreNavFocus.current = false; }); }
  }
  function closeSources(returnFocus = false) {
    clearSourceTimer(); setSourcesOpen(false); setSourcesPinned(false);
    if (returnFocus) { ignoreSourceFocus.current = true; sourceTab.current?.focus(); queueMicrotask(() => { ignoreSourceFocus.current = false; }); }
  }
  function revealNavigation(section: Section) { clearNavTimer(); setNavSection(section); setNavOpen(true); if (narrow) closeSources(); }
  function scheduleNavClose() {
    clearNavTimer(); if (navPinned || folderMenu) return;
    navCloseTimer.current = setTimeout(() => { if (!navRegion.current?.contains(document.activeElement)) setNavOpen(false); }, 200);
  }
  function scheduleSourceClose() {
    clearSourceTimer(); if (sourcesPinned) return;
    sourceCloseTimer.current = setTimeout(() => { if (!sourceRegion.current?.contains(document.activeElement)) setSourcesOpen(false); }, 200);
  }
  function select(id: string) {
    flushEditor(); setSelectedId(id); closeNavigation();
    try { localStorage.setItem("tsuzuri:selected", id); const url = new URL(window.location.href); url.searchParams.set("page", id); window.history.replaceState(null, "", url); } catch { /* Preferences are optional. */ }
  }
  async function addPage(parentId: string | null = null) {
    try { flushEditor(); const next = await createPage(parentId); if (parentId) setExpanded(current => new Set(current).add(parentId)); select(next.id); setQuery(""); requestAnimationFrame(() => { titleInput.current?.focus(); titleInput.current?.select(); }); }
    catch (failure) { notify(failure instanceof Error ? failure.message : "Could not create page.", true); }
  }
  function openFolderMenu(menu: FolderMenu, trigger?: HTMLElement) {
    folderTrigger.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    clearNavTimer(); setNavPinned(true); setFolderMenu(menu);
  }
  function closeFolderMenu(returnFocus = false) {
    setFolderMenu(null);
    if (returnFocus && folderTrigger.current?.isConnected) folderTrigger.current.focus();
  }
  function folderMenuKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeFolderMenu(true); return; }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = index;
    if (event.key === "ArrowDown") next = (index + 1 + items.length) % items.length;
    else if (event.key === "ArrowUp") next = (index - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else return;
    event.preventDefault(); event.stopPropagation(); items[next]?.focus();
  }
  useEffect(() => {
    initializeNotebook().catch(failure => setInitializationError(failure instanceof Error ? failure.message : "Could not open notebook."));
    try { setSelectedId(new URLSearchParams(window.location.search).get("page") ?? localStorage.getItem("tsuzuri:selected")); } catch { /* Preferences are optional. */ }
    return () => { clearNavTimer(); clearSourceTimer(); };
  }, []);
  useEffect(() => {
    if (!page) return;
    setSelectedId(page.id);
    if (titlePage.current !== page.id || document.activeElement !== titleInput.current) setTitle(page.title);
    titlePage.current = page.id;
    document.title = `${pageLabel(page)} · Study notebook`;
    setExpanded(current => { const next = new Set(current); const seen = new Set<string>(); let parent = page.parentId; while (parent && !seen.has(parent)) { next.add(parent); seen.add(parent); parent = pages.find(p => p.id === parent)?.parentId ?? null; } return next; });
  }, [page?.id, page?.title]);
  useEffect(() => { const media = window.matchMedia("(max-width: 720px)"); const update = () => setNarrow(media.matches); update(); media.addEventListener("change", update); return () => media.removeEventListener("change", update); }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 5500); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { if (state.message !== lastStoreMessage.current) { lastStoreMessage.current = state.message; if (state.message && state.status !== "error") notify(state.message); } }, [state.message, state.status, notify]);
  useEffect(() => {
    const notice = (event: Event) => { const detail = (event as CustomEvent<{ message?: string; error?: boolean }>).detail; if (detail?.message) notify(detail.message, !!detail.error); };
    window.addEventListener("notebook:notice", notice); return () => window.removeEventListener("notebook:notice", notice);
  }, [notify]);
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); revealNavigation(page?.section ?? "student"); setNavPinned(true); requestAnimationFrame(() => searchInput.current?.focus()); }
      if (event.key === "Escape") {
        if (folderMenu) { event.preventDefault(); closeFolderMenu(true); return; }
        if (navOpen && navRegion.current?.contains(document.activeElement)) closeNavigation(true);
        else if (sourcesOpen) closeSources(true);
        else if (navOpen) closeNavigation(true);
      }
    }
    document.addEventListener("keydown", keyboard); return () => document.removeEventListener("keydown", keyboard);
  }, [navOpen, navSection, sourcesOpen, folderMenu, page?.section]);
  useEffect(() => { if (folderMenu) folderMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus(); }, [folderMenu]);
  useEffect(() => { const outside = (event: PointerEvent) => { if (folderMenuRef.current && !folderMenuRef.current.contains(event.target as Node)) setFolderMenu(null); }; document.addEventListener("pointerdown", outside); return () => document.removeEventListener("pointerdown", outside); }, []);

  function navigationTab(section: Section, label: string) {
    const active = navOpen && navSection === section;
    return <button ref={section === "student" ? studentTab : teacherTab} className={`edge-tab navigation-tab ${section === "teacher" ? "teacher-tab" : "student-tab"} ${active ? "is-open" : ""}`} aria-expanded={active} aria-controls="navigation-drawer" onPointerEnter={event => { if (event.pointerType === "mouse") revealNavigation(section); }} onFocus={() => { if (!ignoreNavFocus.current) revealNavigation(section); }} onClick={() => { if (active && navPinned) closeNavigation(); else { revealNavigation(section); setNavPinned(true); if (narrow) closeSources(); } }} title={`${label} · click to keep open`}>{label}</button>;
  }
  const paper = page ? <article className={`notebook-paper ${readOnly ? "teacher-paper" : ""} ${canvas ? "canvas-notebook" : ""}`}>
        {!canvas && <div className="notebook-paper-edge" aria-hidden="true"><i className="notebook-paper-edge-left"/><i className="notebook-paper-edge-right"/><i className="notebook-paper-edge-top"/><i className="notebook-paper-edge-bottom"/></div>}
        <div className="page-title-wrap" data-pencil-variant={page.id.charCodeAt(page.id.length - 1) % 6}><span className="title-pencil-mark" aria-hidden="true">{readOnly ? pageLabel(page) : title || "Untitled"}</span>{readOnly ? <h1 className="page-title">{pageLabel(page)}</h1> : <input ref={titleInput} className="page-title" aria-label="Page title" placeholder="Untitled" value={title} maxLength={240} onChange={event => { const value = event.target.value; setTitle(value); void updatePage(page.id, { title: value || "Untitled" }).catch(failure => notify(failure instanceof Error ? failure.message : "Could not save title.", true)); }} onBlur={() => { if (!title.trim()) setTitle("Untitled"); }} />}</div>
        {readOnly && <span className="read-only-label"><LockKeyhole size={11} />Read only</span>}
        <PageEditor key={page.id} onEditor={setActiveEditor} canvas={canvas} page={page} readOnly={!!readOnly} onChange={(content: DocNode) => { void updatePage(page.id, { content }).catch(failure => notify(failure instanceof Error ? failure.message : "Could not save writing.", true)); }} showCorrections={true} pendingReviewTargets={state.pendingReviewTargets.filter(target => target.pageId === page.id)} />
      </article> : null;
  return <div className={`notebook-app${canvas ? " canvas-app" : ""}`}>
    <div className="paper-wallpaper" aria-hidden="true" />
    <main className={canvas ? "writing-scroll canvas-main" : "notebook-main"} id="main-content" inert={narrow && (navOpen || sourcesOpen)}>
      {initializationError ? <div className="notebook-empty"><p role="alert">{initializationError}</p><button className="text-button" onClick={() => { setInitializationError(null); initializeNotebook().catch(failure => setInitializationError(failure instanceof Error ? failure.message : "Could not open notebook.")); }}>Try again</button></div> : !state.ready ? <div className="notebook-loading" role="status"><LoaderCircle size={17} className="spinning" /><span>Opening notebook…</span></div> : page ? (canvas ? paper : <NotebookSurface key={page.id} editor={activeEditor} readOnly={!!readOnly} pageId={page.id} page={page}>{paper}</NotebookSurface>) : <div className="notebook-empty"><p>No pages</p></div>}
    </main>

    <div ref={navRegion} className={`navigation-reveal ${navOpen ? "is-revealed" : ""}`} onPointerEnter={clearNavTimer} onPointerLeave={scheduleNavClose} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) scheduleNavClose(); }}>
      {navigationTab("student", "My notes")}{navigationTab("teacher", "Teacher’s notes")}
      {navOpen && <aside id="navigation-drawer" className="navigation-drawer" aria-label={navSection === "student" ? "My notes" : "Teacher’s notes"}>
        <div className="drawer-heading"><h2>{navSection === "student" ? "My notes" : "Teacher’s notes"}</h2><div>{navSection === "student" && <button className="icon-button" aria-label="New page in My notes" title="New page" onClick={() => void addPage()}><Plus size={17} /></button>}<button className="icon-button" aria-label="Close notes" onClick={() => closeNavigation(true)}><X size={16} /></button></div></div>
        <label className="notebook-search"><Search size={15} /><input ref={searchInput} aria-label={navSection === "student" ? "Search my notes" : "Search teacher’s notes"} placeholder="Find a page…" value={query} onChange={event => setQuery(event.target.value)} />{query && <button aria-label="Clear search" onClick={() => setQuery("")}><X size={13} /></button>}</label>
        <div className="drawer-pages">{deferredQuery ? <div className="search-results">{searchResults.map(item => <button key={item.id} className="search-result" onClick={() => select(item.id)}><FileText size={15} /><span>{pageLabel(item)}</span></button>)}{!searchResults.length && <p className="tree-empty">No matches.</p>}</div> : <PageTree pages={pages} section={navSection} selectedId={page?.id ?? null} expanded={expanded} onExpand={id => setExpanded(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; })} onSelect={select} onCreate={id => void addPage(id)} onMenu={openFolderMenu} />}</div>
        <div className="drawer-status"><button className="text-button" onClick={() => void syncNow().catch(failure => notify(failure instanceof Error ? failure.message : "Could not sync.", true))}>{state.status === "offline" ? "Saved offline" : state.status === "syncing" ? "Syncing…" : state.status === "saving" ? "Saving…" : state.status === "error" ? "Retry sync" : "Saved"}</button></div>
      </aside>}
      {folderMenu && <div ref={folderMenuRef} className="folder-context-menu" role="menu" onKeyDown={folderMenuKey} style={{ left: Math.min(folderMenu.x, window.innerWidth - 205), top: Math.min(folderMenu.y, window.innerHeight - 105) }}><button role="menuitem" onClick={() => { const id = folderMenu.pageId; setFolderMenu(null); void addPage(id); }}><Plus size={15} />New page inside</button><button role="menuitem" onClick={() => { setMoveTarget(folderMenu.pageId); setFolderMenu(null); }}><Move size={15} />Move page</button></div>}
    </div>

    <div ref={sourceRegion} className={`sources-reveal ${sourcesOpen ? "is-revealed" : ""}`} onPointerEnter={clearSourceTimer} onPointerLeave={scheduleSourceClose} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) scheduleSourceClose(); }}>
      <button ref={sourceTab} className={`edge-tab sources-tab ${sourcesOpen ? "is-open" : ""}`} aria-expanded={sourcesOpen} aria-controls="sources-drawer" onPointerEnter={event => { if (event.pointerType === "mouse") { clearSourceTimer(); setSourcesOpen(true); if (narrow) closeNavigation(); } }} onFocus={() => { if (!ignoreSourceFocus.current) { clearSourceTimer(); setSourcesOpen(true); if (narrow) closeNavigation(); } }} onClick={() => { if (sourcesOpen && sourcesPinned) closeSources(); else { clearSourceTimer(); setSourcesOpen(true); setSourcesPinned(true); if (narrow) closeNavigation(); } }} title="Sources · click to keep open">Sources</button>
      {sourcesOpen && <div id="sources-drawer" className="sources-drawer" aria-label="Sources">{page ? <SourcesPanel page={page} readOnly={!!readOnly} onChange={sources => updatePage(page.id, { sources })} onClose={() => closeSources(true)} /> : <div className="no-page-sources"><button className="icon-button" aria-label="Close sources" onClick={() => closeSources(true)}><X size={16} /></button><p>No page selected.</p></div>}</div>}
    </div>
    {state.message && state.status === "error" && <div className="notebook-state-message" role="alert">{state.message}</div>}
    {toast && <div className={`notebook-toast ${toast.error ? "error" : ""}`} role={toast.error ? "alert" : "status"}><span>{toast.text}</span><button className="icon-button" aria-label="Dismiss notification" onClick={() => setToast(null)}><X size={14} /></button></div>}
    {movePage && <MoveDialog page={movePage} pages={pages} onClose={() => { setMoveTarget(null); queueMicrotask(() => { if (folderTrigger.current?.isConnected) folderTrigger.current.focus(); }); }} onMove={parentId => updatePage(movePage.id, { parentId })} />}
  </div>;
}
