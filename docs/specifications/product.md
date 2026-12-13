# Product specification

This records the latest agreed product direction, checked against the source on 2026-12-13. Earlier experiments do not override it. The [interaction specification](interactions.md) defines the current editing gestures. Implementation limits below are separate from the intended experience.

## Purpose

The app is a teacher–student notebook for Japanese study. The learner submits writing; the teacher corrects it on the same paper and leaves explanations nearby. The page remains the shared object of work. A chat transcript is not the primary study interface.

The visual reference is Japanese stationery with Excalidraw's loose, minimal feel: ruled paper, small handwritten English and Japanese, graphite marks, red teacher ink and quiet controls. Smooth, crisp typing matters more than decorative motion. There is no character persona, replacement brand mascot, slogan or motivational footer in the notebook.

## Scope and delivery

| Area | Agreed direction | Current scope |
| --- | --- | --- |
| Primary surface | Web, desktop and mobile should share the notebook and its behavior | Browser app and responsive layouts; native desktop/mobile binaries are deferred |
| Input | Primarily typed writing; special handwriting input was requested initially | Pen/stylus input was subsequently deferred; handwritten typefaces remain, and existing ink records stay readable |
| Review | Submit writing to a teacher, with immediate review as the preferred eventual default | Persist a manual review queue; the learner asks the teacher to process it |
| Teacher connection | ChatGPT can read context and write corrections/teacher notes through MCP and an API | Authenticated reads plus a separately credentialed teacher API/stdio MCP bridge |
| Storage | Offline editing with later resynchronization | Local IndexedDB, queued changes/uploads/reviews and conflict copies |
| Organization | Long pages, nested pages, headings and search inspired by Notion | Selected writing and hierarchy behaviors; full Notion feature parity is not a requirement |

Automatic review is deferred because no review model/API-key setup is configured for this workflow. Saving to the queue is not an AI review. The UI must not imply that a teacher has reviewed a passage merely because it was submitted.

## Ownership and permissions

There are two sections, **My notes** and **Teacher’s notes**.

| Content | Learner | Teacher connection |
| --- | --- | --- |
| My notes writing, title, organization and sources | Read and edit | Read context; submit corrections through the review contract rather than replace learner writing |
| Teacher’s notes writing, title, organization and sources | Read and search | Create and maintain |
| Review targets, snapshots and teacher results | Submit a target and read the result | Read submissions and add validated results |

Read-only teacher notes are a critical product distinction, enforced by the server. Hiding an edit control is insufficient. The learner cannot change teacher ownership, forge review outcomes or use ordinary student requests to write teacher pages, sources or hierarchy.

Teacher notes contain actual observed difficulties, explanations, reviewed material and useful recall targets. They must not fabricate learner errors, proficiency or prior study outcomes. Attached material and model/episode labels do not establish the learner's assessed level.

## Pages and organization

- A note is a continuous, potentially long rich-text page, not a required conversation or a sequence of study cards.
- Pages can nest under other pages. Creation, nesting and moves belong to the **My notes** side drawer, its plus control and folder menus. There are no in-paper child-page creation controls or slash commands for creating pages.
- Teacher pages have the same readable hierarchy but no learner write controls.
- Search finds page titles, writing and attached source text/titles within the selected section. Ctrl/Command+K opens navigation search without adding a permanent shortcut label to the paper.
- The main writing flow always exists. Optional independent writing areas share the same page, formatting, sources and review context; they are not separate files.
- The title is separate from the writing body and accepts up to 500 UTF-16 code units. The gap below it stays blank and uneditable, separated from the ruled body by a quiet red line.

The latest tool names are **Select** and **Text**. Earlier documentation calling Select a native text-selection cursor, or describing permanent text-area grips, is superseded by the interaction matrix.

## Sources

Sources are additional context supplied with a page, presented in a toggleable right-edge drawer. They are distinct from the learner's writing and do not become corrections automatically. Both note sections can have sources; learner permissions follow the owning page.

The browser supports pasted text, text/transcript files, audio, images and PDFs. Segmented transcript JSON can provide timestamped passages, transcript search and audio seeking. SRT/VTT and other text files remain readable context when they do not supply parsed segment data. Source provenance should identify unverified machine transcription; reviewed corrections must not silently overwrite raw ASR.

The Sources panel docks at desktop widths. Minimize keeps the same player running. Closing it or changing pages pauses playback. During a session the app remembers position, speed and pairing for the current account, page and recording version. One recording can accompany a timed transcript automatically. Several recordings require an explicit choice. A replacement file invalidates that choice. Timed lines support replay, next and loop. Untimed sources retain reading and search. A single attached image can provide the recording artwork.

Review submissions capture their sources alongside the submitted writing. Later edits to a page's sources must not rewrite the teacher's original submission context. Files already retained locally can be available offline. Server-only attachments require connectivity.

## Review lifecycle

1. The learner selects a contiguous passage in the normal text editor and chooses **Mark for review** from the contextual toolbar or right-click menu. There is no page-level review button.
2. The app captures the exact target, full immutable writing snapshot and source context, and saves the job locally before relying on the network.
3. Pending passages receive a quiet passage decoration. A selection fully covered by pending jobs shows **Already marked**; distinct occurrences of identical words are separate passages. Fully covered unions are also pending. Changed writing and completed reviews can be submitted again.
4. The teacher reads the queue and immutable context through the API/MCP workflow. Corrections quote the exact submitted characters and remain within the selected target.
5. The app binds the teacher result to the original writing on the editable page. Completed passages can show a small check; the correction itself uses a red strike, replacement writing and a local explanation.

An eventual immediate-submission option should default to triggering a review when configured. The current manual queue is the accepted fallback. It must not require the learner to pretend that an automatic review occurred.

## Corrections and evidence

- There is one editable learner page, with no “reviewed copy” versus “edit original” mode switch.
- Teacher results and snapshots are immutable records. Visible bindings on the current document can disappear as the learner edits; this does not erase the original teacher record.
- Editing or deleting corrected text quietly removes the affected correction. Undo restores the writing and its annotation; redo removes it again. Identical retyped words must not attract an old correction by quote matching alone.
- Editing before an unchanged passage shifts its persistent binding. Moving a writing area changes its placement, not its text identity or teacher result.
- Teacher strikes, replacements and explanation marks use distinct teacher ink without recoloring the learner's letters. Prefer a genuinely free gap above the words, otherwise place the note nearby to the right. Crowded layouts may use a local disclosure.
- A correction belongs to its writing area. Moving unrelated writing over it must not make the original correction chase the unrelated area.
- **Copy** retains the current selected learner words, active teacher changes and associated explanations. **Copy without corrections** returns only the learner's current writing. Neither operation means “make a clean teacher rewrite.”

## Offline, compatibility and privacy

Local writing, review jobs and file uploads survive reload and synchronize when connectivity returns. Show the queued indicator only after the local transaction commits. A late response must not replace newer typing. Conflicting clients retain the remote page and a durable local copy. **Open local copy** leads to the recovered writing. Retrying a request must preserve its ID.

Stored writing remains ordinary top-level blocks so older renderers can still read it. Optional layout metadata records the main-flow prefix, independent-area block counts and geometry. Editor-only wrappers do not replace the canonical prose. Text offsets, opaque annotation identities and original review snapshots must survive layout conversions. Default layout without independent areas uses version 1 shape metadata; moved main writing or independent areas use version 2 mappings. Legacy version 1 spatial mappings remain main-flow prose in the current notebook.

The current service is one owner-private notebook. Multi-learner sharing and public access require explicit workspace membership and per-record tenant authorization. Real notebook records, source media/transcripts and credentials do not belong in the public Git repository. Documentation examples and screenshots must use clearly synthetic content.

## Performance and platform expectations

Typing should feel immediate. Keep network calls, unnecessary document writes and whole-app rendering out of the keystroke path. Serialize briefly after edits and flush on page changes, blur, page hiding and explicit copy/review actions. Camera changes and object-selection highlighting are local view state rather than document edits.

Use one continuous body ruling layer, native font sizes and locally bundled fonts. Keep the default 16px writing and 30px row rhythm; view zoom must not rewrite stored font sizes. Decorations must preserve glyph shapes, selection semantics and caret metrics. IME composition takes priority over shortcuts and custom caret drawing.

Responsive browser behavior is the current parity contract. Physical mobile Japanese keyboards, touch gestures, caret behavior and operating-system installation require real-device verification before making equivalent native-app claims. See [platform parity](../platform-parity.md).

## Known implementation limitations

- Automatic review, dedicated pen/stylus input and native app binaries are deferred. They are not hidden completed features.
- Marquee/object selections support formatting, copying and deletion. Their context-menu Cut, Paste and Mark for review actions are disabled; use a normal contiguous text selection for those actions.
- There is currently no dedicated text-area resize handle. Select-mode dragging moves writing; rectangle annotations expose their own resize control.
- The editor checks that new review targets can be represented exactly by inline anchors. Older submissions with unsupported boundary separators stay immutable. Read the returned excerpt in the page menu under **Past reviews**.
- Playback preferences last for the session. Shared transcript-to-recording pairing and cross-device playback positions are outside the current source schema.
- No quantitative typing-latency or large-document performance guarantee has been established. Browser viewport checks do not replace physical mobile/IME tests.
