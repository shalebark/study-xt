# Interaction specification

This is the latest agreed interaction contract, checked against the source on 2026-12-13. **Select** is the current label for tool `1`; the older “Cursor” name does not describe its drag behavior. Product scope and deferred work are recorded in the [product specification](product.md).

## Paper and editing model

The page has a title, an uneditable blank gap with a red separator, and one continuously ruled writing body. The main writing flow always exists, including its existing blank paragraphs and hard-break lines. Independent writing areas are optional additions to that same document.

Ordinary Enter inserts one newline with no extra paragraph gap. Soft wrapping does not add stored newlines. An independent area's Enter and wrapped lines return to its own starting left edge. Headings, lists, quotes and code retain their semantic editing/exit behavior. Standard Markdown shortcuts work, including `# ` for a heading and the requested compact `#text` conversion on Enter. Slash commands insert text structures, not pages.

The writing baseline is 16px with a 30px line rhythm. Font-size choices cover every integer from 8px through 36px. Handwriting, Serif and Sans are explicit choices; teacher handwriting is visually distinct from the learner's default.

## Pointer matrix

These are ordinary unmodified primary-pointer gestures on writable student paper. Controls, links, title inputs and teacher pages retain their own permissions and native behavior.

| Location/action | Select (`1`) | Text (`2`) |
| --- | --- | --- |
| Click actual writing | Place the caret at the clicked character | Place the caret using normal text editing |
| Click after writing on an occupied visual row | Continue at that row's immediate end; do not insert spaces or an indent | Clicked blank paper creates an independent writing origin |
| Click an existing blank logical line | Place the main/current writing caret on that blank line | Blank-paper placement remains a new independent writing area |
| Click body paper below the main flow's final line | Extend the main flow with ordinary blank paragraphs to reach the row; place the caret at its left edge | Create an independent writing area at the clicked horizontal origin and snapped row |
| Drag from actual writing | Move that writing area, or the currently selected group if it belongs to the group | Highlight a normal contiguous text range, including when another area's transparent tail lies above it |
| Drag from blank body paper | Draw a marquee/object selection | Draw a marquee/object selection; the drag must not create an empty writing area |
| Drag from left/right paper margins | Draw a marquee into the writing body | Draw a marquee into the writing body |
| Click a margin without dragging | Do not place or move a writing caret | Do not create writing or place a caret |
| Double-click actual writing | Select the clicked word | Use native word selection where possible; use the same word behavior for transparent overlaps |
| Double-click blank body paper | Use the same existing-blank/main-flow placement policy as a blank click | No separate word-selection action is defined for blank paper |

A moved or overlapping writing area owns only its actual ink contours. Its unused wrapping width and empty tail must not intercept another area's text. Where actual ink overlaps, the last independent area is the topmost hit target. Blank-only independent areas are not selectable ink targets.

Shift and platform-modified clicks must not accidentally create writing areas or begin object moves. IME composition must not be interrupted by paper gesture handling. Pointer cancellation and Escape discard an unfinished preview rather than commit it.

## Marquee selection and moving writing

- The marquee can select partial words and disjoint passages across writing areas. Highlight only those characters; do not turn a selection's outer rectangle into a continuous range through unselected text.
- A writing area joins the selected group only when its occupied contours are enclosed. Enclosing a single row of a longer page does not select the entire main flow.
- Dragging selected writing in Select mode moves the selected group together. Relative positions remain intact, movement stays within paper bounds, and vertical placement snaps to 30px rows.
- A completed move preserves the selected group so a following move or Delete still acts on that group. One drag is one undoable document operation.
- Partial-selection Delete removes only selected ranges. Whole independent-area deletion removes its wrapper; deleting all main writing leaves the required main flow available.
- There are no permanent writing-area borders, indentation guides or hover frame boxes. The marquee itself is temporary feedback, and selected characters receive a quiet highlight.

Unused independent areas are discarded after they are abandoned. Keep the active empty area while typing, using formatting controls or composing Japanese. Main-flow blank lines are retained. Cleanup must preserve the caret, pending font/style choices, current object selection and teacher bindings, and remain undoable without immediately defeating Undo.

## Contextual formatting

The formatting toolbar opens at an active text caret, a normal text selection or a marquee/object selection. Clicking existing writing or a newly placed empty area must make it usable without first typing. It must not remain over a drawer or reopen from a stale native selection after focus has moved away.

| Control | Behavior |
| --- | --- |
| Bold / Italic | Toggle the selected text, or set upcoming typing at a caret |
| Underline / Strikethrough | Open an independent pencil-color palette; None removes only that decoration |
| Text color | Black, Red, Blue or Green for learner letters |
| Font family / size | Show the resolved current value; retain selection while choosing |
| Highlight | Color only the selected characters; never add a paragraph/card background |
| Mark for review | Available for a nonempty contiguous text passage; disabled as Already marked when fully pending |

Text, underline and strike colors are separate attributes. Changing a pencil mark must not recolor letters. Teacher red is a separate annotation layer. Mixed object selections apply formatting only to their selected passages or selected whole areas; unselected gaps retain their text, style and teacher anchors. One formatting operation has one native undo step.

With no toolbar open, hovering over writing may show a small non-interactive font-family/size hint. Formatting menus preserve the selection during interaction, remain within the viewport, support keyboard dismissal and do not interrupt IME. Menus and explanation popovers dismiss on writing scroll; the writing and its fixed annotations scroll together.

## Keyboard navigation

Up and Down move to the adjacent measured visual row in the current writing area, including soft wraps, hard-break blanks and blank paragraphs. Preserve the intended horizontal column when moving through shorter lines, and restore it on longer lines. Zoom and scrolling must not scale that goal twice.

Shift+Up/Down extends from the existing anchor; pressing Shift between moves does not reset the remembered column. Ordinary movement collapses to its destination. At the top/bottom of an independent area, arrows stay within that area rather than jump to another area or the page end. Navigation does not edit writing or add undo steps.

Clicking a new caret location, typing, horizontal navigation or changing focus starts a new column goal. Modified operating-system/browser arrow shortcuts retain native handling. Arrow keys operate an open slash menu instead of moving the text caret. Composition events and key code 229 retain IME control.

## Review actions

Select a contiguous passage and use **Mark for review** in the formatting toolbar or right-click menu. The learner's current words, exact UTF-16 range, full immutable context and sources are captured. Marking queues a submission; it does not imply automatic teacher processing.

Before queueing, rehearse the exact anchor transaction. If an edge falls on an unsupported structural separator, keep the selection and ask the writer to start and end on a character. A representable hard break within the passage remains valid. Never trim the quote. Show Saving until local persistence succeeds, then distinguish Queued on this device from Waiting for teacher.

Pending passages use a broken ochre underline. **Already marked** prevents duplicates when pending bindings or queued jobs fully cover the selection. Adjacent pending ranges can provide full coverage together. Identical words at another location remain distinct. Changed passages and completed reviews can be submitted again.

In My notes, the active page's mark count opens the next live correction. Navigate other marks in the explanation, including insertions and marks with no room for a red label. Edit selects just the affected words or places the caret at an insertion. The learner controls the revision. Past reviews in the page options show dated immutable excerpts, including feedback on writing that has since changed. Recreating the same words must never reattach a removed binding.

Completed review bindings can show a small check. Corrections are red strikes and teacher writing above or nearby, with local explanation popovers. Editing corrected text removes its visible annotation quietly; undo restores it. Moving unrelated writing over a teacher label must not relocate that label away from its own writing area.

## Copy and right-click actions

The editor context menu orders **Copy**, **Copy without corrections**, Cut, Paste and Select all, with Mark for review when applicable. There is no standalone page Copy button.

- Copy uses the selection when one exists; otherwise it uses the current page. It retains learner words, safe rich formatting, active teacher corrections and associated explanations.
- Copy without corrections exports the learner's current writing and safe formatting. It does not substitute teacher replacement text.
- Object copying keeps its disjoint selected passages separate, without including text inside the unselected outer hull.
- Normal Cut removes the original selected passage only after a successful clipboard write. If the document or selection changes during the asynchronous operation, cancel the deletion.
- Paste preserves safe supported rich content. A denied or unavailable browser clipboard read gives an honest system-paste fallback, not a success message. If the document or selection changes while waiting, cancel insertion.
- Files pasted into writing belong in Sources; the current flow does not create new pen/image blocks from pasted files.

Teacher pages support reading and copying but reject learner edits. Current object selections disable context-menu Cut, Paste and Mark for review; these actions require a normal text selection/caret.

## Tools, camera and overview

The lower-left strip contains Select, Text, Pan, Rectangle, Undo, Redo and Delete selected object. Desktop badges for `1`, `2` and Space sit inside their buttons. The title and paper frame remain part of the notebook. Navigation and Sources use the edge drawers.

On phones and short screens the tool row sits at the bottom. Open Select options to arm Move area or Box select. A normal scroll leaves writing in place. A second contact cancels the armed gesture. Done on a box selection reveals the page actions without discarding the selection. The zoom button reveals the overview when space is tight.

Hover or keyboard focus previews a folder or Sources on a wide screen. Click or Enter pins it. Escape dismisses the active layer. Ctrl/Command+K searches the current section. Phone and tablet panels own focus while covering the page. Opening and closing the split preserves the active caret or reading position within the available scroll range.

`1` selects Select; `2` selects Text. These shortcuts are inactive while typing, composing, operating menus/dialogs or using native controls. Hold Space outside editing for temporary pan; ordinary typed spaces remain spaces. Pan-tool and middle-pointer drags also pan the local viewport.

Rectangle drawing, movement, resizing and deletion are document edits. Rectangles use paper coordinates below the title: horizontal geometry is normalized to a 940-unit basis and vertical placement uses 30px rows. They do not follow text reflow.

Zoom controls and Ctrl/Command+wheel change the local camera between 50% and 200%, centered on the viewport. They do not change stored font sizes or document history. Pan/zoom preferences are device-local. The bottom-right overview pans by drag delta only; clicking it without dragging does not jump the page. Its keyboard arrow controls remain available for navigation.

## Undo and redo

Ctrl/Command+Z undoes; Ctrl/Command+Shift+Z redoes. Toolbar controls use the same native document history. Typing, corrected-text edits, formatting, area movement/deletion, rectangle changes and explicit main-flow line extension must restore their associated text, geometry and annotation identity together.

Object highlights, caret placement, opening menus/drawers and camera changes do not create document undo events. Initial teacher-binding reconciliation must not reset the learner's history. Empty-area cleanup is a separate reversible change and does not immediately re-prune areas just restored by Undo.

## Known implementation limitations

- Native desktop/mobile packaging and physical-device Japanese IME/touch parity remain unverified or deferred; see [platform parity](../platform-parity.md).
- There is no dedicated text-area resize affordance in the current controller. Text widths are stored, and moving writing toward the paper edge may reduce available wrapping width; rectangle resizing is a separate tool affordance.
- Marquee selections support formatting/copy/deletion but do not yet support contextual Cut, Paste or review submission. Converting them to an enclosing normal range would incorrectly include unselected writing.
