# study-xt

A browser-first Japanese study notebook. Write continuously on a wide ruled page, attach sources, select a passage for review, and receive red-pen corrections on that editable page. Teacher marks sit above the words when space permits, or nearby to the right. Editing corrected text removes its marks; native undo/redo restores them. Teacher notes are readable by the learner and writable only through the teacher API/MCP credential.

## First version

- Hover/focus side-folder drawers for page creation, nesting and search; a matching Sources drawer on the right.
- Markdown editing shortcuts and a selection toolbar for weight, underline, font, color, size and highlight.
- Traditional one-line Enter and natural wrapping, with 16px default writing and selectable 8–36px sizes. Student and teacher writing use distinct local handwriting fonts.
- Page pan/zoom, rectangle annotations and a drag-to-pan overview, with a compact tool strip at the lower left.
- Right-click copy/paste controls, including selected copying without teacher corrections.
- Selected-passage reviews with red margin checks, nearby corrections and local explanation popovers; no separate reviewed-copy mode.
- Read-only teacher pages and sources, enforced on the server.
- Local IndexedDB saving, offline edits, queued reviews/uploads and conflict copies.
- Text, audio, image and PDF sources; timestamped transcript playback.
- Authenticated REST APIs and MCP tools. Manual review only: marking a page does not call an AI service.

The browser is the current product surface. Typing is the focus; pen/stylus input is deferred. Handwritten fonts and ruled paper remain part of the visual style. Desktop/mobile share its data and interaction contracts; native binaries are not part of this iteration. See `docs/platform-parity.md`.

## Notebook navigation

`/` opens the wide, continuous notebook. `/canvas` is a compatibility alias for the same interface; there is no mode-switch link. This direction is on `codex/notebook-navigation`. The earlier spatial-writing experiment remains in Git on `codex/vertical-canvas-experiment`, with its starting revision preserved on `codex/notebook-before-vertical-canvas`.

Writing flows through the note with ordinary line breaks and wrapping. The lower-left tools select the text cursor, hand/pan or rectangle tool, followed by undo, redo and deletion of a selected rectangle. Rectangles can be moved and resized without rearranging the writing. Teacher pages retain the same read-only permissions.

Zoom controls and Ctrl/Command+wheel change the local view. The lower-right overview pans by dragging; clicking without dragging leaves the view unchanged. View position and zoom are device-local preferences. They do not change stored font sizes, create document edits or add undo steps. Browser QA confirmed the writing still has a computed 16px size at 120% view zoom.

Rectangle annotations remain in document metadata. Horizontal positions and widths use a normalized 940-unit basis, projected onto the responsive writing width; their origin is the writing body, below the title. Vertical positions use 30px rows. Rectangles stay attached to paper coordinates when text reflows. Stored writing remains ordinary blocks, preserving readable text across older notebook renderers and keeping review snapshots and text offsets intact.

Desktop and phone-sized browser geometry, overview dragging and click-without-drag behavior have been checked. Physical mobile touch, Japanese IME and on-screen keyboard behavior remain unverified.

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
