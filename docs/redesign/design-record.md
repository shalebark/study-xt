# Design record

**Original design evidence, 13 December 2026** · [Source revision](https://github.com/shalebark/study-xt/tree/0ef1b0b28e9909588b040f764749930c08179309) · [Illustrated review](Study-design-review.pdf) · [Interaction specification](interaction-spec.md)

The observations below describe the original baseline. See [implementation status](../specifications/implementation-status.md) for the subsequent changes and test evidence.

## What informed the design

The baseline is a browser-first Japanese notebook. The working hypothesis is that the most valuable moment is revising a sentence after hearing it or receiving feedback. The walkthrough tests whether the learner can do that without having to find the sentence again.

Reviewed the [product](../specifications/product.md), [interaction matrix](../specifications/interactions.md), [visual direction](../specifications/visual-design.md), [decision history](../specifications/decision-history.md), [known limitations](../specifications/implementation-status.md), [platform checks](../platform-parity.md) and [reference archive](../design-references/README.md). Rendered the existing React notebook with fictional content at 1440 × 900 and 390 × 844. The observations below are implementation findings and design judgments. No learner interviews or usage analytics were collected.

| Finding and evidence | Consequence to test | Design response |
| --- | --- | --- |
| [Notebook](../../components/notebook.tsx) conditionally mounts the [sources panel](../../components/sources-panel.tsx). The panel owns the player, query and playback position. Its [desktop capture](mocks/current-sources.png) overlaps 261 px of ruled width. | Closing the panel loses listening state. Leaving it open hides paper. | Dock the panel on demand. Keep one page-level player through minimize and reopen. Save the visible writing position before reflow. |
| A segmented transcript currently chooses the page’s first audio source. | The wrong clip could sound plausible. | Name the linked recording. Ask when more than one recording could match. Preserve raw text without an audio file. |
| [Editor menus](../../components/editor-menus.tsx) share nine controls across caret, passage and object states. The [caret capture](mocks/current-caret.png) shows the disabled review action. | A request can look available in a state that cannot support it. | Use a compact caret control, a flagged passage action and a range count for object selections. |
| [Select starts as the default](../../components/notebook-surface.tsx) and a drag greater than 3 px can move writing. [Select sets touch-action to none](../../components/notebook-surface.css). | A learner trying to highlight or scroll could move writing. | Show the active tool name. Preserve the exact desktop matrix. Test an explicit one-gesture move command on touch. |
| The old left tab exposes about 14 px on desktop and about 10 px at 390 px. The [phone overview](mocks/current-phone.png) overlaps the final question. | A learner may miss the drawers or lose sight of words behind controls. | Show a symbol on each paper tip. Fold the overview into zoom and move editing to one touch row. |
| [Storage](../../lib/store.ts) announces a queued job before local persistence resolves. [Editor menus](../../components/editor-menus.tsx) also issue a generic notice. | A local save can be mistaken for a delivered request or a completed review. | Separate persistence, acknowledgment and completion. Keep an exact inline marker and let the phrase disclose the current state. |
| [Correction layout](../../lib/correction-layout.ts) may find no room for a label. [Overlay](../../components/correction-overlay.tsx) builds its visible affordances from placements. | A visually crowded correction can become hard to discover. | Traverse active bindings from the page menu and current note even when a label cannot be drawn. |

## Choices that need a decision

**Where the source goes.** A floating drawer wins for quick lookup. Permanent columns make it easiest to navigate a large library. A temporary split better fits the listening example because the page regains its full width afterward. It introduces reflow risk. Preserve a text anchor on resize and fall back to an overlay below the split threshold. Page 4 of the review shows all three.

**How much to show at a caret.** Moving style choices behind Aa costs one extra action for frequent formatters. Test that against the space gained while drafting. Keep bold and highlight one action away on a desktop selection. Preserve the full formatting set in production.

**When to interrupt.** Local save failures and conflict copies deserve persistent notices. Ordinary sync can be quiet. A teacher result should be discoverable on the sheet and through the page menu. It should never replace what a learner is currently typing.

**What stays.** Preserve the unbranded ruled notebook, typed handwriting, independent regions, single-line Enter, exact passage reviews, teacher red, native history and server ownership. The proposed title and walkthrough controls belong to design materials. The product still opens directly on the page. No new dashboard, social feature, automatic reviewer, native app or pen input is assumed.

## Two rounds of design critique

Three independent AI reviewers first inspected the existing design and implementation. The same reviewers then examined the rendered mockups. This table records design critique, distinct from usability research.

| Review focus | Problem found in the draft | Change visible in the final |
| --- | --- | --- |
| Art direction | The caret control appeared at the top-left, the selection menu centered on the whole row and the correction nearly touched the adjacent sentence. | Anchor the controls to the measured text and use a paper notch with a clear gap for the local note. |
| Learning workflow | An amber border crossed the blank part of a ruled row. A changed sample could lose its new pending state. | Bind the demo mark to the inline run and capture the selected sample at marking time. |
| Mobile and accessibility | The spare vocabulary gloss vanished. The compact player disappeared at a caret. The explanation left a strip of the old toolbar visible underneath. | Use the sample’s spare row for the gloss, keep replay visible and replace the bottom tool row with the explanation. Make the end check a 44 px touch target. |
| Cross-check | The mobile check could force horizontal scrolling at 320 px. A small panel icon alone left the difference between close and minimize unclear. | Move the check to the previous free row in the tight example and label Minimize explicitly. |

## Verification

The interactive concept uses local HTML, JavaScript, images, fonts and audio. Chrome 158 on Windows ran it from a file URL with a fresh profile. The checked paths were as follows.

- Played audio, minimized and reopened the player, replayed a line, searched for 電車, retained the two matches across minimize, sought to the last line, looped and paused.
- Marked the prepared sentence, reopened the pending explanation and toggled the current-interface capture.
- Selected を via the local teacher action, typed に, then used native Undo and Redo. The sample’s text and mark changed together.
- Checked read-only writing on the teacher page, search in My notes, zoom and reset, phone-size playback and phone-size marking. The walkthrough made no external requests and logged no JavaScript exceptions on these paths.
- Exercised nine scenes at 1440 × 900, 1280 × 720, 1024 × 768, 820 × 900, 430 × 930, 390 × 844, 375 × 667 and 320 × 568. The 72 combinations were checked for out-of-bounds panels, horizontal paper overflow, inadequate transcript height and popover overlap with the target. The toolbar’s intentionally external shortcut labels were excluded from the internal overflow check. The 1440 px and 390 px screenshots were also inspected visually.
- Rendered the 15-page PDF with Chromium, inspected the pages with Poppler and checked text extraction and page count with pypdf.

**Prototype limits.** The demo uses disposable rich text, a fixed layout example and independent scenes. Only the indicated sentence has a scripted review path. The menu’s secondary pages and attachment creation are illustrative. The annotation example cannot replace durable ProseMirror binding identity. The prototype does not implement complete gesture parity, object selection, the full color palette, every clipboard operation, teacher navigation, arbitrary collision detection, persistent settings, pairing several recordings, actual offline sync or authenticated requests. Switching scenes resets changes. The top walkthrough bar and its device preview do not ship as notebook controls. Production code was left unchanged.

## Suggested validation before adoption

| Task to give a learner | Observe without prompting | Release concern |
| --- | --- | --- |
| “Replay 海沿い, write the meaning, then go back to the line.” | Do they find Minimize and reopen without scrubbing? | Wrong clip, lost time, changed selection or simultaneous audio |
| “Ask for feedback on only this sentence. Now the connection is gone. Who can read it?” | Can they distinguish device-only, delivered and returned? | False delivery claim, duplicate request or unmarked neighboring text |
| “Find the teacher’s suggestion. Change one word. Undo it.” | Can they discover and reverse the edit without losing the reason? | Unreachable mark, altered student ink, stale binding or lost undo |
| “Scroll, highlight the second sentence and place a side note.” | Count unintended moves, incorrect regions and hidden carets. | IME candidate loss, moved writing, hidden gloss or blocked scrolling |
| “Open the teacher’s page. Copy its example, then return to your page.” | Can they predict which page permits edits? | Student mutation of any teacher-owned page, attachment or hierarchy |

Run the tasks with actual Japanese input, a small phone, a hardware keyboard and a screen reader. Include a long document, overlapping areas, two recordings, a stale submission, identical repeated phrases, missing files, a failed local write and an offline conflict. Collect outcomes before claiming a usability improvement.
