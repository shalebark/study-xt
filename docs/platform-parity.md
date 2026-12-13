# Browser-first platform parity

This is the platform checklist accompanying the [current specifications](specifications/README.md). That interaction contract supersedes historical prototype behavior.

The current delivery is the browser app. Desktop and mobile should share the same notebook, document model, review history and permission rules. Native desktop or mobile binaries are outside this iteration; browser installation must not be described as a native release.

## Redesign checks

Chrome exercised the production app at 320×568, 390×844, 768×1024 and 1440×900 using synthetic pages and intercepted API responses. Additional component runs covered simulated touch, an interrupted drag, tap-to-place, a touch box selection, Delete and Undo, and a simulated composition during the Sources split. See [verification boundaries](specifications/implementation-status.md).

On a physical phone, check the bottom tool row above the keyboard and the minimized player. Scroll with one finger, arm Move area, cancel with a second touch, edit corrected Japanese text and undo. Verify playback continues while minimized and pauses on a page change. Check VoiceOver and TalkBack focus when a sheet closes.

## Behaviors to preserve

| Area | Desktop browser | Mobile/tablet browser |
| --- | --- | --- |
| Writing | Select mode for editing/moving regions and box selection; Text mode for independent areas and native text highlighting; one-line Enter, wrapping, Markdown, text/region formatting and undo/redo | The same document and modes, with touch selection and the system keyboard; physical-device checks remain outstanding |
| Navigation | Wide paper, Select/Text/hand tools, local pan/zoom and drag-to-pan overview; shortcut badges | The same responsive page and navigation model; real-device touch checks remain outstanding |
| Rectangles | Draw, select, move, resize and delete paper annotations; undo/redo document edits | The same stored shapes and permissions; phone-sized geometry is checked, physical gestures remain unverified |
| Japanese input | Native IME; composing text must not trigger slash commands | Native Japanese keyboard/IME; conversion, prediction and selection must remain under the keyboard's control |
| Pen input | Deferred; typing is the current input flow | Deferred; existing ink records remain readable |
| Review | Select a passage, mark it contextually, indicate pending text inline and prevent duplicate pending requests; immutable context | The same passage target and saved submission |
| Corrections | Editable student text with red strikes, replacements above or nearby right, and local explanations | The same marks; crowded lines use a nearby disclosure without covering writing |
| Copy | Right-click copy/paste and Copy without corrections; selected rich HTML with plain fallback | The same selected content, subject to browser clipboard permissions and native text menus |
| Teacher pages | Readable and searchable; student edits rejected | Identical permissions, including sources and page organization |
| Sources | Right-edge tab/drawer, hover or click/focus | Tap the right-edge tab; keep writing state intact |
| Offline | Local writing and queued changes; reconnect to sync | The same local data and conflict-preservation rules |

Pen and stylus input is deferred at the learner's request. Handwritten typefaces are a visual treatment for typed text. Existing ink blocks remain readable. Native system handwriting keyboards may still enter ordinary text where supported by the operating system.

“Copy without corrections” sits immediately below Copy and exports the selected current student text. Standard copying includes the selected words, active changes and associated teacher explanations on that same editable page. It never includes neighboring unselected words or stale corrections that the student has removed.

There is one editable page and no reviewed-copy switch. Opaque document bindings attach immutable teacher results to current writing; text edits remove affected bindings in the same native history event. Ctrl/Command+Z restores words and marks, and Ctrl/Command+Shift+Z redoes the edit. Latin and Japanese text need suitable local font coverage; an offline visit must not fall back to a different line rhythm because a remote font is unavailable. Slash-command handling ignores composition events and IME key code 229. Its focused editor exposes the active command to assistive technology. Document serialization is deferred briefly and flushed on blur, page switches, page hiding and explicit review/copy actions.

New ordinary writing uses one hard line break per Enter without paragraph gaps; visual wrapping does not insert stored newlines. The default is 16px and selected text supports every size from 8px to 36px. Preserve original Caveat English handwriting and Zen Kurenaido Japanese, with Klee One for teacher writing. Page zoom changes the camera rather than the stored font size: browser QA confirmed computed 16px writing at 120% view zoom. Real-device caret and IME checks remain necessary before claiming identical platform behavior. Existing review snapshots retain their original text-offset convention.

## Continuous notebook navigation

The default `/` interface is a wide notebook with continuous main writing and optional independent writing areas. `/canvas` aliases that same interface, and the former mode-switch link is removed. The earlier spatial-writing version is preserved in Git on `codex/vertical-canvas-experiment`.

Select mode (`1`) clicks into existing writing, drags its ink to move regions, and starts box selection on blank paper or margins. Blank rows remain usable in the permanent main region; written regions retain internal blank lines. Text mode (`2`) creates an independent area at a blank ruled-paper position and preserves native text highlighting inside existing writing. Enter and wrapping use that area's own left edge. Text-region grips and corner handles are omitted, and region resizing is not currently exposed. Regions may overlap. Selected regions expose formatting controls; vertical arrows follow visual rows inside the active region. Main and independent writing share one document, passage reviews and native undo/redo.

Select, Text, hand/pan, rectangle, undo, redo and delete controls sit at the lower left, with shortcut badges. Keyboard shortcuts are guarded while typing or composing with an IME. Space temporarily activates pan when focus is outside editing. The title, paper frame and edge drawers remain part of the notebook interface. The overview and zoom controls sit at the lower right. Dragging the overview pans the page; a click with no drag does not move it. Zoom and pan stay local to the device and outside document history. Writing, pencil marks and teacher feedback share the same page transform.

Rectangles are document annotations with a 940-unit normalized horizontal basis and a writing-body origin below the title. Responsive layouts project their horizontal position and width onto the available writing width; vertical positions remain `row × 30px`. These shapes stay on the paper when text reflows.

Canonical storage keeps all writing in ordinary top-level blocks. Canvas metadata version 2 uses `flowBlockCount` for the main-flow prefix and contiguous `blockCount` entries for independent areas in stable creation order. Only the editor view wraps these blocks in one `notebookFlow` followed by `canvasRegion` nodes. Notes with default main-flow geometry and no independent areas can serialize as version 1 shape-only metadata; moved main-flow geometry requires version 2 even without independent areas; older version 1 region maps remain main-flow writing rather than automatically becoming floating areas. Text, opaque review bindings and immutable snapshots remain intact, and older renderers can read every ordinary block.

Desktop and phone-sized browser viewport geometry has been checked. Browser QA also verified overview dragging, click-without-drag behavior and unchanged computed font sizes under page zoom. These checks do not establish physical touch, mobile Japanese IME or on-screen keyboard parity, and they do not constitute a native app release.

## Verification before platform claims

- Check wide desktop and narrow phone viewports for unintended page-level overflow. Keep paper panning inside its viewport, with reachable correction notes and usable source controls.
- Pan and zoom the notebook, drag the overview, and click it without dragging. Confirm only a drag changes overview navigation and that stored font sizes remain unchanged.
- Switch between Select (`1`) and Text (`2`) outside editing. Check region movement and box selection in Select, native text highlighting in Text, then create, type, wrap, move, format, undo and redo an independent area. Confirm Enter returns to that area's left edge and shortcuts leave typed digits and IME composition alone.
- Hold Space outside editing to pan, then release it. Confirm ordinary spaces still enter text while typing and temporary pan does not steal IME input.
- Draw, move, resize, delete, undo and redo rectangles. Confirm the writing remains continuous and teacher-page annotations cannot be edited by the student.
- Compose and convert actual Japanese text; confirm Enter chooses an IME candidate without executing a slash command. Repeat with a mobile Japanese keyboard on a real device.
- Use keyboard navigation through formatting controls, page navigation and source actions. Confirm dialogs trap focus, restore it on close and remain usable above a phone keyboard.
- Before reintroducing pen input, test finger scrolling, second touches, cancellation and palm handling on real hardware.
- Lose network access, keep writing, mark for review, reload after the app has been cached, reconnect and confirm the exact submission remains available.
- Edit the same page from two offline clients. Preserve and identify both versions without producing duplicates on retries.
- Return corrections, edit corrected words, undo and redo, then copy both ways. Confirm only active annotations appear, deleted marks remain absent after reload, and student ink keeps its color.
- Attempt student writes to teacher content, sources and hierarchy through the API; the server must reject them regardless of visible controls.

Domain tests cover selected and whole-document copying, safe rich content, UTF-16 anchors, review targets, changed writing, compatible passage reviews and formatting. Browser checks verify the actual interaction paths separately. Real-device IME, stylus hardware and operating-system installation checks remain separate verification steps. A responsive viewport check alone does not establish those capabilities.
