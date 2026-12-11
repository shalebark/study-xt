# study-xt

A browser-first Japanese study notebook. Write on one ruled paper surface, attach sources, select a passage for review, and receive red-pen corrections on that editable page. Teacher marks sit above the words when space permits, or nearby to the right. Editing corrected text removes its marks; native undo/redo restores them. Teacher notes are readable by the learner and writable only through the teacher API/MCP credential.

## First version

- Hover/focus side-folder drawers for page creation, nesting and search; a matching Sources drawer on the right.
- Markdown editing shortcuts and a selection toolbar for weight, underline, font, color, size and highlight.
- Traditional one-line Enter and natural wrapping, with 16px default writing and selectable 8–36px sizes. Student and teacher writing use distinct local handwriting fonts.
- Right-click copy/paste controls, including selected copying without teacher corrections.
- Selected-passage reviews with red margin checks, nearby corrections and local explanation popovers; no separate reviewed-copy mode.
- Read-only teacher pages and sources, enforced on the server.
- Local IndexedDB saving, offline edits, queued reviews/uploads and conflict copies.
- Text, audio, image and PDF sources; timestamped transcript playback.
- Authenticated REST APIs and MCP tools. Manual review only: marking a page does not call an AI service.

The browser is the current product surface. Typing is the focus; pen/stylus input is deferred. Handwritten fonts and ruled paper remain part of the visual style. Desktop/mobile share its data and interaction contracts; native binaries are not part of this iteration. See `docs/platform-parity.md`.

## Vertical canvas experiment

`/canvas` opens the separate canvas interface; `/` retains the original notebook. This experiment is on `codex/vertical-canvas-experiment`, with `codex/notebook-before-vertical-canvas` preserving the starting revision.

Click unused ruled paper to start writing at that horizontal position. Enter continues beneath the same starting point. Writing wraps at the paper's right edge; drag its small side grip to move it, snapping vertically by one 30px ruled row. The corner grip changes wrapping width. Writing and shapes may overlap without pushing anything aside.

The small tool strip provides cursor, hand and rectangle modes, with undo, redo and deletion. Middle mouse also pans. Zoom buttons and Ctrl/Command+wheel change the view without changing stored font sizes. The bottom-right overview navigates the vertical page; Return to writing restores the cursor and centers the last writing area. The paper has bounded width and extends down as needed. Mobile browser controls use the same document; real-device IME and touch testing remain outstanding.

Canvas placement and rectangles are metadata. Stored writing remains ordinary blocks so an older notebook renderer can still read every word. Review snapshots and text offsets retain their existing meaning, and moving or resizing a writing area preserves its annotation bindings. Editing within the original notebook keeps valid placement metadata; changing its top-level block structure resets text grouping while retaining shape metadata. The next canvas visit regroups that text into one area.

## Development

Requires Node >=22.13 (Node 24 recommended) and npm.

```sh
npm ci
# Create ignored .dev.vars with NOTEBOOK_LOCAL_PREVIEW=1 for loopback-only preview identity.
npx wrangler d1 execute DB --local --config wrangler.local.jsonc --persist-to .wrangler/state --file drizzle/0000_notebook.sql
npx wrangler d1 execute DB --local --config wrangler.local.jsonc --persist-to .wrangler/state --file drizzle/0001_hierarchy.sql
npx wrangler d1 execute DB --local --config wrangler.local.jsonc --persist-to .wrangler/state --file drizzle/0002_review_targets.sql
npm run dev
```

The notebook runs at `http://127.0.0.1:5173`. Production uses Sites authentication, D1 for pages/reviews and R2 for uploaded files. Local and hosted data are separate. Schema migrations are included in the deployment artifact. The production service worker caches the application shell and static assets, never authenticated API responses.

```sh
npm run check
npm test
npm run build
```

## Teacher connection

`POST /mcp` supports discovery, initialization and tool calls using the platform’s authenticated MCP connection. The separate `/api/teacher` surface requires `Authorization: Bearer <TEACHER_TOKEN>` and private Site service access. The browser never receives those credentials. An ordinary signed-in student cannot write teacher pages, change ownership or inject review results.

For a credentialed desktop MCP client, run `node scripts/mcp-bridge.mjs`. The bridge exposes MCP over stdio and calls the teacher API over HTTPS. Its ignored `.teacher-connection.json` contains `origin`, `teacherToken`, and an optional `siteToken` accepted by the private Site gateway. Do not commit or print it. The generated hosted plugin supports authenticated reads; installing that plugin alone does not configure teacher-write access. If tool schemas change, regenerate its checked catalog with `node --experimental-strip-types scripts/update-mcp-catalog.mjs`.

`node scripts/teacher.mjs list_review_queue` reads pending submissions, including each selected `target` and the full immutable snapshot as context. Other calls accept a JSON argument file: `node scripts/teacher.mjs read_page work/request.json`. Add `--local` for preview. `review_page` requires the exact snapshot hash and UTF-16 quote offsets; corrections must stay inside the selected target. `write_teacher_page` maintains teacher notes from actual observed evidence.

## Privacy and content

The source repository is public; real notebook records, podcast audio/transcripts and credentials are excluded. The supplied pilot can be imported into private storage with `node scripts/import-pilot.mjs --local` or without `--local` for the hosted notebook once deployed. Raw ASR remains labeled unverified and is kept separate from learner writing. Offline audio is available for files retained in local storage; server-only audio needs connectivity.

This first version is for one owner-private notebook. Do not make it public or add additional learners without implementing explicit workspace membership and per-record tenant authorization.
