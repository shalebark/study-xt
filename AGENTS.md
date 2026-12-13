# study-xt development

This is the browser-first study notebook application. The surrounding Japanese practice program is a separate service; never edit its state, personalities, logs or automations from app work.

Product and design contracts live in `docs/specifications/README.md`. Read the relevant specification before changing a feature or visual behavior. Update it alongside implementation changes; record significant reversals in `decision-history.md` and distinguish delivered behavior from requirements, provisional treatments and known defects. Visual references and provenance live in `docs/design-references/`. Preserve the public-source boundary: use fictional demo content for new implementation screenshots and never publish live learner records, source transcripts or credentials.

Teacher review records annotate selected passages in immutable submitted snapshots; review only the marked target, with the rest supplying context. The student's current page always remains editable. Editing corrected words removes their annotations quietly; native undo/redo restores both words and marks. Persist opaque annotation bindings in the document so removals survive sync and reload, while teacher records remain immutable. Student ink retains its color; only the teacher's strikethrough, nearby replacement and checkmarks use red. Teacher notes and sources stay student-read-only, enforced by server permissions. Only the teacher API/MCP credential may write teacher pages or correction results. Never place it in browser code or Git.

Do not fabricate learner prose, errors, proficiency or past reviews. The pilot transcript is unverified ASR, and is source material rather than learner writing. No OpenAI API key is configured; marking a page is a queue operation, not an AI call.

For an actual user-requested review, use `node scripts/teacher.mjs list_review_queue` to read submissions. `node scripts/teacher.mjs read_page <json-file>` reads a page. Mutations use `review_page` (exact review ID/hash, UTF-16 quote offsets, replacement, explanation) and `write_teacher_page` (actual observed outcomes only). JSON arguments should be in ignored `work/` files. `--local` addresses preview; default addresses the private hosted notebook. Never print `.teacher-connection.json` or `.dev.vars`.

`node scripts/mcp-bridge.mjs` is the credentialed stdio MCP server for a desktop client. The hosted `/mcp` endpoint allows authenticated reads but requires a distinct bearer for teacher writes. Installing the generated hosted plugin alone does not grant teacher writes.

Use the bundled Node 24 runtime if system Node is older than 22.13. Checks: `npm run check`, `npm test`, `npm run build`. Do not expose real notebook contents, podcast audio/transcripts, or private local connection settings in the public source repository.
