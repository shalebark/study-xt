# Implementation status and verification boundaries

This record covers the browser implementation on `codex/redesign` as of December 13, 2026. See [product](product.md), [interactions](interactions.md) and [visual design](visual-design.md) for the accepted contracts.

## Code baseline

- `v0.1.0`: `221839d3478ee838c485c8b6761b014bf1f6b6ee`, accepted by the owner and pushed to `main`.
- Subsequent shipped browser fixes: `2ac0d5ffbe8c6e6cefee293965d638e901ade201` on `codex/region-formatting` when these specifications were consolidated. Do not assume a branch merge or tag move from this document.
- [The implementation](https://github.com/shalebark/study-xt/commit/e27baa39185473afbca7103f2612b462fd94f8de) follows the approved [review](../redesign/README.md) at `3cb396c`. It keeps the same notebook storage, teacher API, review snapshot and attachment formats. These changes are on the redesign branch and have no release tag.

## Redesign verification

- TypeScript, 266 tests and the production build passed on Node 24. Focused tests cover delayed and failed local writes, conflicts during submission, mixed Unicode boundaries, late results after retyping, touch cancellation, transcript pairing and loop navigation.
- The production app ran in Chrome with fictional pages, an intercepted API, an illustration and a short recording. At 320×568, 390×844, 768×1024 and 1440×900, checks exercised layout, Sources, playback, minimize and reopen, correction navigation, Past reviews, search, read-only teacher pages, creation, moving a nested page and title sync. See the [captures and provenance](../design-references/README.md#redesign-implementation).
- Component-level browser exercises covered area placement, moving and wrapping, native undo and redo, selection formatting, drawer changes while reading and editing, queueing while offline, re-selection and reconnect. A simulated composition event delayed reflow. Physical keyboards, screen readers, mobile IME and real touch devices remain on the [device checklist](../platform-parity.md).
- The earlier structural-separator defect is guarded at selection and annotation seeding. The editor refuses a target it cannot mark exactly, preserves the selection and leaves historical submissions intact. See [review-selection.test.ts](../../tests/review-selection.test.ts). A removed live binding cannot be restored simply by typing identical words again. Use native Undo for that.
- Small local recordings up to 4 MiB and three minutes can show a waveform from decoded samples. Longer clips, server streams and unsupported decoders retain the accessible seek range. Position, speed and pairing are session preferences. The compact player uses the same audio element as the full panel.

## Delivered baseline

The browser prototype supports ruled notebook writing, independent regions, hierarchy/search, sources, selected-passage review queues, inline teacher annotations, local editing and sync, contextual formatting and copying, pan/zoom, a draggable overview and rectangle annotations. Selected-region formatting and region-local visual-line arrow movement were added after the release tag. See [interactions](interactions.md) for the exact contracts and current exceptions.

Storage keeps ordinary text blocks and opaque annotation bindings. Canvas metadata version 2 describes the main-flow prefix and independent regions by block counts in stable creation order. View-only `notebookFlow` and `canvasRegion` wrappers are reconstructed in the editor. Notes with default main-flow geometry and no independent regions can retain version 1 shape-only metadata; moved main-flow geometry requires version 2 even without independent regions. Do not rewrite old text, snapshots or offsets merely to change layout. Positions for review APIs use the existing UTF-16/two-newline block convention.

## Provisional, deferred or not yet established

| Area | Status |
| --- | --- |
| Immediate automatic teacher review | Deferred. Marking stores a queue item; it does not call an AI service. No review provider/key is configured. |
| Desktop/mobile native applications | Desired platforms, not shipped native binaries. Browser-first work continues with a shared model and permissions. |
| Special handwriting/stylus input | Deferred. Preserve existing ink records; do not confuse handwriting fonts with handwriting recognition. |
| Physical mobile behavior | Responsive viewport geometry has been checked. Actual touch, Japanese IME, on-screen keyboard, installation and stylus behavior require device checks. |
| Infinite canvas | Retired as a separate editing mode. The default is a bounded-width notebook with vertical room, independent regions and local navigation. |
| Public screenshots | Only synthetic content is used in redesign implementation captures. Live study records remain private. |

## Known defects and limitations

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
