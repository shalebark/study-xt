# Implementation status and verification boundaries

This is a documentation baseline as of December 13, 2026, not a promise that every edge case has been tested. Accepted requirements are in [product](product.md), [interactions](interactions.md) and [visual design](visual-design.md).

## Code baseline

- `v0.1.0`: `221839d3478ee838c485c8b6761b014bf1f6b6ee`, accepted by the owner and pushed to `main`.
- Subsequent shipped browser fixes: `2ac0d5ffbe8c6e6cefee293965d638e901ade201` on `codex/region-formatting` when these specifications were consolidated. Do not assume a branch merge or tag move from this document.
- Last recorded checks for that code baseline: 249 domain tests, TypeScript checking and the production build passed. Documentation-only edits do not add application verification evidence.

## Delivered baseline

The browser prototype supports ruled notebook writing, independent regions, hierarchy/search, sources, selected-passage review queues, inline teacher annotations, local editing and sync, contextual formatting and copying, pan/zoom, a draggable overview and rectangle annotations. Selected-region formatting and region-local visual-line arrow movement were added after the release tag. See [interactions](interactions.md) for the exact contracts and current exceptions.

Storage keeps ordinary text blocks and opaque annotation bindings. Canvas metadata version 2 describes the main-flow prefix and independent regions by block counts in stable creation order. View-only `notebookFlow` and `canvasRegion` wrappers are reconstructed in the editor. Notes with default main-flow geometry and no independent regions can retain version 1 shape-only metadata; moved main-flow geometry requires version 2 even without independent regions. Do not rewrite old text, snapshots or offsets merely to change layout. Positions for review APIs use the existing UTF-16/two-newline block convention.

## Provisional, deferred or not yet established

| Area | Status |
| --- | --- |
| Pending-review visual treatment | Amber tint/dashed outline is an accepted placeholder. Further design work is allowed without treating it as final. |
| Immediate automatic teacher review | Deferred. Marking stores a queue item; it does not call an AI service. No review provider/key is configured. |
| Desktop/mobile native applications | Desired platforms, not shipped native binaries. Browser-first work continues with a shared model and permissions. |
| Special handwriting/stylus input | Deferred. Preserve existing ink records; do not confuse handwriting fonts with handwriting recognition. |
| Physical mobile behavior | Responsive viewport geometry has been checked. Actual touch, Japanese IME, on-screen keyboard, installation and stylus behavior require device checks. |
| Infinite canvas | Retired as a separate editing mode. The default is a bounded-width notebook with vertical room, independent regions and local navigation. |
| Rich screenshots of live writing | Kept out of public source. The checked-in reference archive includes only inspected diagrams, material references and UI-only screenshots from the supplied assets. |

## Known defects and limitations

- A pre-existing review-boundary defect was reproduced during local QA: an immutable selected target can include leading structural paragraph separators that text marks cannot represent. Seeding then marks only the words, and a later save can fail with a review-anchor quote mismatch. The immutable target and record must not be silently trimmed or rewritten. This was identified separately from the caret fixes and remained unresolved at this baseline.
- Independent text-region resizing is not an exposed interaction in the current notebook. The owner removed visible grips and corner handles. Rectangle annotation resizing is a different feature and must not be confused with text-region resizing.
- Object-selection formatting covers disjoint selected writing. Its context-menu Cut, Paste and Mark for review actions are disabled; do not substitute a bounding selection that includes unselected text. Normal contiguous text selection retains those actions. A future object action needs an explicit range-safe contract.
- Standard native clipboard and browser permission behavior remains platform-dependent. Do not infer universal clipboard parity from domain tests.

## Review checks

For changes to these areas, verify the affected path rather than reporting the entire app as proven:

1. Select two separated writing regions and change size/font/bold. Unselected writing and teacher bindings must remain unchanged; each action must undo independently.
2. Navigate wrapped, short and empty lines with Up/Down; keep desired horizontal position, Shift's anchor and the current region. Slash-menu arrows and IME conversion retain their own behavior.
3. Click internal blank lines and blank ruled body rows in Select; keep the caret on that row. Empty extra regions must not capture clicks or erase the permanent main flow.
4. Mark, reselect and retry a pending passage online and offline. Fully covered text shows “Already marked”; changed and reviewed writing remains reviewable.
5. Edit corrected text, undo/redo, save/reload and copy both ways. Persistent bindings follow current writing; immutable teacher records remain unchanged.
6. Check fonts, marks, caret and teacher writing while scrolling, zooming and moving regions. Their geometry must travel together without a delayed overlay frame.

The full cross-platform checklist remains in [platform parity](../platform-parity.md). Record new failures here until fixed; after a fix, replace the open defect with the commit and focused evidence rather than leaving contradictory “known issue” prose.
