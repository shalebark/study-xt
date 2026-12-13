# Decision history

These decisions come from the owner's development conversation, consolidated on December 13, 2026. Sequence is preserved without inventing dates for individual messages. Current requirements live in the adjacent specifications; this file explains the significant reversals.

| ID | Decision and reason | Current standing |
| --- | --- | --- |
| D01 | Use a teacher/student submission-and-correction relationship, operating on the same page. Conversation-style studying did not fit the intended workflow. | Accepted; chat is not the primary study interface. |
| D02 | Deliver on the web first; maintain shared desktop/mobile contracts while iterating one visual experience. | Accepted. Native binaries deferred. |
| D03 | Keep My notes editable and Teacher's notes readable but student-read-only. Both can have hierarchy and sources. | Accepted; permissions must be enforced by the server. |
| D04 | Immediate review is the preferred eventual option, but use a marked queue until a reviewer can actually be triggered. The owner will explicitly ask for review. | Manual queue delivered; automatic review deferred. |
| D05 | Borrow Notion's typing, Markdown and page-as-folder organization, but remove visible block chrome and in-page subpage controls. | Accepted. Page creation lives in side hierarchy controls. |
| D06 | Use a loose, minimal stationery feel inspired by Excalidraw. Remove Tsuzuri branding, its icon, slogans, oversized type and permanent formatting controls. | Accepted. |
| D07 | Separate ruled paper from writing layout: fixed horizontal lines, rather than per-block lines that move with content. | Accepted. Later refined to rules only inside the writable body. |
| D08 | Enter should produce one newline; the owner rejected requiring Shift+Enter for ordinary line continuation. | Accepted. Preserve semantic headings/lists and IME conversion behavior. |
| D09 | Keep the original English handwriting font. Fix the caret rather than replacing the letterforms. The underline caret was tried, then rejected; the slanted vertical caret worked. | Slanted vertical caret accepted, with native fallback for IME. |
| D10 | Teacher marks do not recolor the student's text. Red strikes and nearby teacher writing sit above when possible, otherwise to the right. Editing the words quietly removes their current marks; undo restores them. | Accepted. Separate reviewed-copy/edit-original modes retired. |
| D11 | The page title gets an automatic underline; the earlier request was not for automatic H1 underlines. | Accepted. Body underlining is explicit formatting. |
| D12 | Replace clean pen-like strokes with light, continuous pencil momentum and fine texture. Prefer I strokes, fewer C strokes, rare S strokes; halve the accepted underline/strike thickness. | Accepted. Exact current parameters are in the visual specification. |
| D13 | Highlighters should be straight swipes with variable chisel ends and pooled tips, not wobbly square backgrounds. Cuts rise bottom-left to top-right, and swipes tilt gently upward. | Accepted. Keep text level. |
| D14 | Offer four named writing colors: Black, Red, Blue and Green. Text, underline and strike have independent colors; underline/strike menus include None. | Accepted. Preserve existing saved colors. Use “Black” in UI labels, not “graphite.” |
| D15 | An increase of 75% to the base sizing was tried, then explicitly reverted with Git. | Retired experiment. Do not reintroduce it as a default or camera scale. |
| D16 | Try a vertically expanding spatial canvas with writing anywhere, overlap, pan/zoom and an overview. The canvas mode did not feel right; the notebook did. | Separate canvas mode retired. Keep the notebook and selected spatial capabilities. |
| D17 | Widen the notebook, leave outer margins as whitespace, place tools at lower left and overview/zoom at lower right. Overview interaction should drag to pan, not jump on click. | Accepted. |
| D18 | Add a restrained, slightly uneven paper edge and shadow on all four sides. Reduce space above the title, increase separation before the body, and leave the non-writable gap blank with a red horizontal divider. | Accepted. Excessively wavy edges rejected. |
| D19 | Add separate Select and Text tools. Select edits existing writing and moves/selects regions; Text creates independent writing on blank paper. Newlines return to each region's own left edge; overlaps are allowed. | Accepted. The earlier 20%/80% row gesture split was rejected. |
| D20 | Regions hug their actual text and retain internal blank lines; invisible rectangular tails must not steal clicks. Remove the six-dot grips, visible indentation markers and resize-corner chrome. | Accepted. The main region always remains, while abandoned blank-only extra regions are cleaned up. |
| D21 | Blank-paper drags, including margin starts, box-select writing in both Select and Text modes. In Text mode, dragging within writing remains native text highlighting. Double-click text selects words normally. | Accepted and covered by current fixes. |
| D22 | A pending review needs an indication directly on its words instead of a checkmark at the far right. | Soft amber tint with a fine dashed outline is a provisional placeholder; the owner accepted it for now, not as final visual polish. Teacher correctness checkmarks are a separate concept. |
| D23 | Fully pending selections must not enqueue another identical review indefinitely. | Disabled “Already marked” action, queued-client and server guards delivered. Changed or reviewed writing can be resubmitted. |
| D24 | Box-selected regions must show formatting controls and accept formatting across their selected writing. Up/Down should move visual lines instead of jumping to a region's end. | Delivered after the 0.1.0 tag; preserve disjoint selection boundaries and horizontal caret intent. |
| D25 | Special handwriting input was initially requested, then explicitly deferred because it complicated the prototype. | Deferred. Typed handwriting fonts are still central to the design. |

The retired canvas experiment remains on `codex/vertical-canvas-experiment`, with its starting revision preserved by `codex/notebook-before-vertical-canvas`. Existing Git history also preserves earlier visual treatments; historical screenshots are references, not automatically active requirements.
