# Study · Proposed interaction specification

**Status** — candidate behavior for product review. This document describes the intended implementation. [Evidence and critique](design-record.md) distinguishes the parts demonstrated in the prototype. The [product](../specifications/product.md), [interaction](../specifications/interactions.md) and [visual](../specifications/visual-design.md) contracts govern everything left unchanged.

## 1. Keep the sentence in view

A learner hears 海沿い, replays it once, writes an example and asks for help with one sentence. Later they need to find that sentence, understand the correction and try it themselves. Use three independent positions to support that task.

| Position | What must survive | What may change |
| --- | --- | --- |
| Writing | Page ID, active region, logical selection, IME ownership and undo history | The camera may shift to keep the insertion point visible |
| Listening | Paired source IDs, time, rate, loop line, query and manual scroll position | Full panel, compact player or paused and closed |
| Feedback | Immutable submission plus the current document’s opaque binding | Presentation above the word, beside the line or in a local disclosure |

Opening a drawer, changing zoom or playing audio never creates a document history event. A page change flushes the current editor and pauses the old recording. Returning restores its position without autoplay. Scope playback state to user, page and source version. Clear it on removal or sign-out.

## 2. Paper and edges

| Available browser width | Proposed layout | Collision policy |
| --- | --- | --- |
| 1,020 px and wider | 16 px perimeter and 16 px gap. Open Sources occupies `clamp(364px, 30vw, 442px)`. The remaining width belongs to the paper. | Keep at least 608 px of paper. A transient left folder covers its own tool column. Dismiss it when a page is chosen. |
| 720–1,019 px | Keep the whole sheet. A temporary source panel is up to 390 px wide. | Minimize to write. While an overlay owns focus, make the obscured page inert and expose Close and Minimize. |
| Below 720 px | 8 px perimeter, top-edge folder tips, one bottom tool row. Sources and folders use a nearly full-width sheet. | Open one panel at a time. Native vertical scrolling wins. Allow enough bottom scroll space for every line to clear the controls. |

At the desktop baseline the sheet still uses the full viewport minus 32 px, capped at 2,000 px. Start with the current 42 px top padding, 36 px title line, 48 px uneditable gap, red divider at Y102 and ruled body at Y126. Use paper width to resolve interior margins when docked. Reserve 140–190 px per side at wide widths, 112 px at 901–1,099 px, and 90–92 px or less in compact splits. Hide the overview behind the zoom control if it would cover writing. At 390 px the mock offers 330 px of ruled width, up from 286 px. The top tabs occupy their own first 44 px on phones.

**When the split changes** capture the logical caret or first visible text position and its viewport Y. Measure again after layout and adjust scroll by the difference. At blank positions use the current region and row. Clamp once at the page bounds. Keep stored sizes, region positions, rectangle coordinates and selection unchanged. Defer reflow until composition ends. If there is no safe way to reflow around an independent area, retain the current canvas extent and allow local panning. The sample’s spare-row gloss is a view-only arrangement. Never delete, merge, rewrite or relocate stored writing to make a screenshot fit.

**Folder tips** show an icon at rest. Sage notebook opens My notes, apricot feather opens Teacher’s notes, blue headphones opens Sources. On desktop, approach or focus reveals the label and allows a transient preview. Click or Enter pins. Peek must leave playback and editor focus alone. Touch opens directly. Use a short dismissal grace period across the trigger-to-panel gap. Escape dismisses one layer and returns focus without reopening it.

**Page tree** keeps nested pages, scoped search across titles, body and sources, and Ctrl or Command + K. Student plus and row menus own creation, nesting and move. Keep Move available to keyboard and touch without hover. Server permissions protect the teacher’s hierarchy, page, title and sources. Show the lock on the page itself. Retain navigation and copying while suppressing writing tools. The active page can show a count of live teacher marks. Its first activation brings the next mark into view. Offer previous and next in the explanation for several marks, with no detached feedback list.

## 3. Listen while writing

![A paired transcript and audio file share space beside an editable sheet.](mocks/listen.png)

Treat a set of linked sources as a presentation of existing attachments. The illustration is the chosen image source for this fictional example. With no image, reclaim its space for transcript lines. Never add a stock image, illustration or generated lesson to an ordinary page.

| Event | Full source panel | Compact player and page |
| --- | --- | --- |
| Open a segmented transcript | Display title, audio identity, provenance, time links, query and current line. Keep the recording paused until explicit play. | A single transport owns playback for the page. |
| Choose a line | Seek to its start and play. Next and previous use segment boundaries. Repeat loops the current line. | Replay returns to the current line’s start. Never use the editor’s Space shortcut to control audio. |
| Read ahead | Manual scroll or search suspends automatic following. Preserve the active line even if filtered out. **Current line** clears the filter and restores following. | Reopening restores query and scroll. Without a query, resume following the current line. |
| Minimize | Hide source details. Preserve focus origin and current time. | Show title, elapsed time, replay, play/pause and close. Clicking the title reopens. A mobile caret keeps replay within reach. |
| Close, remove recording or change page | Pause on Close or page change. Revoke removed local object URLs. | Keep edits and selection intact. Never play audio from a previous page underneath another page. |
| Missing or offline media | If the local blob exists, use it. For a server-only file show **Connect to play**. On failure keep the query and offer Retry. | Disable impossible transport actions and keep the transcript readable. |

When exactly one recording is available, suggest it by name. When several are present, require an explicit **Choose audio** before enabling seek. The pairing must refer to stable source IDs and an exact version. For the first release, keep it a local view preference. Shared pairing would require a separately versioned source schema and permission checks. A replacement file invalidates the old pairing. The original review context stays frozen.

Audio, image, PDF, pasted text, raw SRT/VTT, plain text and transcript JSON retain their existing capabilities. Show **Unverified** for known unverified machine text and expose provenance on activation. Never imply that a raw file has verified timecodes. For plain text keep search and reading available without invented timing. When a waveform is unavailable, provide a labeled native seek range. Update the player independently of the editor. Never decode an entire large file on the typing path.

## 4. Write, place and format

Keep the [accepted pointer matrix](../specifications/interactions.md#pointer-matrix). The active tool gains a name as well as an icon. Keep 1 and 2 in the lower-right corners of their buttons, with a spacebar symbol inside Pan. Hide shortcut badges on phones. Show a short explanation on focus or first use. Do not introduce permanent grips or hover rectangles.

| Intent | Desktop behavior | Proposed touch behavior |
| --- | --- | --- |
| Select · 1 | Click ink to write. Drag ink to move the area. Click a blank row to place the main caret. Drag blank paper or a margin for a marquee. | Tap to edit and scroll with a finger. Open Select again for **Move area** or **Box select**. Arm one explicit operation. Cancel on a second touch or pointer cancellation. |
| Text · 2 | Highlight words by dragging. Click blank paper to place independent writing. Preserve the snapped origin and wrap from it. | Native long press and selection handles win on ink. A blank tap previews a new writing origin. Discard an abandoned empty area under existing cleanup rules. |
| Pan · Space | Drag to pan. Holding Space temporarily pans outside text entry. Keep middle-pointer panning. | Ordinary scroll remains available. Use Pan to move both axes deliberately when zoomed. |
| Rectangle | Draw, move, resize and delete in paper coordinates. One completed change makes one undo step. | Provide reachable handles only on selected shapes and offer Delete in overflow. |

Preserve the four writing and pencil color names Black, Red, Blue and Green, independent underline and strike color menus, None for decoration removal, family, sizes 8–36, bold, italic, highlighter and existing Markdown shortcuts. The contextual controls have three presentations.

- **Caret.** A small Aa control shows the resolved size and opens formatting for the next characters. Hide while typing. Keep the measured 12° caret and native composition fallback.
- **Contiguous text.** Align the toolbar just beyond a short selection if there is a clear gap, otherwise above or below it. Keep Aa, bold, highlight and **Mark for review** directly reachable. The compact touch layout moves bold into Aa. Clamp transient controls to the visual viewport, independently of document zoom.
- **Object selection.** Show the number of ranges, applicable styles and **Use Text to highlight one passage**. Keep unselected gaps out of formatting, deletion and copying. Preserve restrictions on Cut, Paste and review. Never submit the bounding range.

Copy and **Copy without corrections** remain neighbors in the context menu. The first retains only applicable active marks and explanations. The second returns current student words. Neither accepts a correction. Preserve native undo, visual-row arrow movement, Markdown and slash-command behavior. Ignore tool, navigation and menu shortcuts during composition, including key code 229. Arrow keys belong to the active native control, candidate window or slash menu first.

## 5. Ask for review without losing the draft

The passage determines what gets reviewed. The full snapshot and its sources supply context. The queue remains manual. One state owner should drive the local marker, announcement and retry action so a generic success toast cannot overwrite a more precise message.

| Condition | Presentation | Contract |
| --- | --- | --- |
| Contiguous target | Selection tint and **Mark for review** with a flag | Flush the editor. Capture exact UTF-16 range, quote, snapshot, sources and job ID. |
| Invalid boundary | **Start and end on a character** beside the preserved selection | Validate that the target round-trips through annotation marks. Never trim a structural separator or alter an immutable quote. Do not enqueue an unrepresentable target. |
| Writing to local storage | **Saving passage…** | Disable duplicate submission. Wait for the IndexedDB write before claiming success. |
| Local persistence failed | **Couldn’t save. Keep this page open.** Provide Retry and a route to copy the writing. | Expose failure until resolved. A failed save cannot receive the queued indicator. |
| On device only | **Queued on this device** and a broken ochre line under the exact fragments | Queue survives reload. Retry with the same ID. A network connection alone is insufficient evidence of delivery. |
| Server confirms the job | **Waiting for teacher** with a clock. Explain that the learner still asks the teacher to review. | Reselecting a fully covered range shows **Already marked**. Check unions of pending targets including jobs still on the device. |
| Teacher returns a result | Small red passage check, local strike and replacement when needed | A check records a completed review. It does not assert that every word was correct. Ship an accessible description for a review with no changes. |
| Current target changes | Remove only affected current annotations | Keep the immutable record. A detached result can be read as a dated excerpt from its page menu. Never paste stale ink onto newly matching words. |

**Review placement.** Measure at the actual zoom and font metrics. Use a genuinely clear interline gap first, then a position just beyond the text. A congested line can disclose the explanation near the affected passage. Preserve other areas’ independent positioning. Never introduce a second document or move unrelated writing. Let the keyboard and touch paths traverse every active binding, including zero-width insertions and marks too crowded to paint. Include the original, suggested text and explanation in accessible names or descriptions. Enter opens. Escape returns to the trigger. Scrolling closes transient chrome while the red marks travel with the words.

**Revision.** The example reads 小さな駅で、赤い電車を乗りました。 The local action selects just を. The learner types に. A zero-width change places the caret. Dismissing the action leaves the text alone. Editing removes the visible binding in the same history event. Undo and redo travel through the existing editor transaction system. Moving a region must preserve that binding. The sample demonstrates the interaction using disposable DOM text. The production implementation must use the existing opaque annotation IDs and history.

**Sync and recovery.** In the title margin show only a compact status. Reveal details on demand. Distinguish Saving, Saved, Saved on this device, Syncing and Retry. Avoid announcing every keystroke. A conflict keeps the server page and a durable local copy. Link **Open local copy** from a persistent notice. Idempotent retries must create neither a second copy nor another queue request. A late response cannot replace newer typing.

## 6. Visual system

| Role | Value | Use |
| --- | --- | --- |
| Desk / sheet | `#E8EBE7` / `#FCFCF8` | A narrow mineral-colored perimeter makes the cut edges legible |
| Default writing | `#3F423E` | 9.91 to 1 on paper. Preserve explicitly stored student colors |
| Utility text | `#263733` / secondary `#596861` | Secondary text has 5.71 to 1 contrast on paper |
| Actions | `#155F59` | 7.26 to 1 on paper. Pair with text, icon, pressed state or current-line locator |
| Selection | `#CCDFEB` | Temporary range fill. Retain underlying ink and separate highlighter attributes |
| Pending | `#875411` / rule `#AB670D` | Label contrast 6.18 to 1. Fine broken line below the selected fragments |
| Teacher | `#B34E42` / strike `#9F2923` | Replacement contrast 5.00 to 1. No recoloring of learner letters |
| Handwriting | Caveat 500, Zen Kurenaido 400 | 16 px at 30 px line pitch. Page title 29 px or 27 px on phones. The sample has explicitly styled blue headings |
| Teacher writing | Klee One 400 | 15 px at 19 px for interline labels. A larger phrase may appear in the explanation |
| Controls | System sans and Lucide | 14 px labels, 12–13 px metadata, 18–20 px icons, 1.65 px icon strokes. Aim for 44 px touch targets |
| Motion | 140 ms tab, 155–180 ms disclosure | Use a short ease-out. Under reduced motion show the final state immediately. No delayed movement of ink |

The contrast values use the stated solid foreground and paper colors. They are design checks, independent of accessibility certification. Keep the original deterministic graphite geometry, chisel-tip pigment, edge assets and single ruling layer in production. A form field or search input needs a visible focus ring. Give every color-coded state a text equivalent. Test screen readers, enlarged text, forced colors and keyboard-only navigation. On phones account for visual viewport changes, candidate bars and bottom safe areas. If the keyboard leaves no room, collapse the image first, preserve playback controls and scroll the active sentence clear of the bottom row.

## 7. Implementation order

1. **Player lifecycle** — lift playback ownership out of [SourcesPanel](../../components/sources-panel.tsx). Preserve the existing page-scoped security and blob lifetime rules in [Notebook](../../components/notebook.tsx). Verify one transport, replay, pause on page change, no overlapping audio and no editor updates on time ticks.
2. **Review and correction** — address boundary round-tripping in [annotation editing](../../lib/annotation-editor.ts), delivery truth in [store](../../lib/store.ts), and action state in [editor menus](../../components/editor-menus.tsx). Extend [correction overlay](../../components/correction-overlay.tsx) with keyboard access independent of label placement. Exercise local failure before success.
3. **Paper and touch** — introduce the shell states in [notebook styles](../../components/notebook.css) and [notebook surface](../../components/notebook-surface.tsx). Keep [view geometry](../../lib/notebook-navigation.ts) separate from storage. Verify real IME, screen readers, text zoom and finger gestures with [platform parity](../platform-parity.md).

Treat changes to touch gestures, tab visibility, compact formatting, colors, temporary split and source pairing as proposals for approval. When implementing an accepted change, update the corresponding product specifications and decision history, preserve application checks, and record device evidence separately.
