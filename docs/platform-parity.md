# Browser-first platform parity

The current delivery is the browser app. Desktop and mobile should share the same notebook, document model, review history and permission rules. Native desktop or mobile binaries are outside this iteration; browser installation must not be described as a native release.

## Behaviors to preserve

| Area | Desktop browser | Mobile/tablet browser |
| --- | --- | --- |
| Writing | Rich text, Markdown shortcuts, native undo/redo, Ctrl/Cmd shortcuts | The same document and formatting controls, with touch selection and the system keyboard |
| Japanese input | Native IME; composing text must not trigger slash commands | Native Japanese keyboard/IME; conversion, prediction and selection must remain under the keyboard's control |
| Handwriting | Mouse or compatible pen | Pen or finger input; strokes and PNG preview are retained |
| Review | Mark a saved snapshot, then request a teacher review separately | The same mark and immutable submitted version |
| Corrections | Original text, red marks and linked explanations in the same page | The same information; explanations may flow below the writing when width is limited |
| Copy | Rich HTML when the browser permits it; plain text fallback | The same content, subject to browser clipboard permissions |
| Teacher pages | Readable and searchable; student edits rejected | Identical permissions, including sources and page organization |
| Sources | Toggle the side panel while retaining the writing session | Open a compact panel without losing the writing session |
| Offline | Local writing and queued changes; reconnect to sync | The same local data and conflict-preservation rules |

Handwriting currently means an ink block, not recognition or conversion into typed Japanese. Native system handwriting keyboards may enter ordinary text where supported by the operating system. Neither OCR nor pressure fidelity across every device is promised.

“Copy my writing” exports only the current document. “Copy with corrections” preserves the submitted words, changes and teacher explanations. If writing changed after that review, the export labels current writing and the reviewed version separately. It never silently discards later edits or applies an old correction to a new sentence.

The writing editor remains mounted when viewing a reviewed snapshot so its undo history survives that switch. Both views use the same handwriting typography and ruled-paper layout. Latin and Japanese text need suitable local font coverage; an offline visit must not fall back to a different line rhythm because a remote font is unavailable. Slash-command handling ignores composition events and IME key code 229. Its focused editor exposes the active command to assistive technology. Document serialization is deferred briefly and flushed on blur, page switches, page hiding and explicit review/copy actions.

## Verification before platform claims

- Check a wide desktop viewport and a narrow phone viewport with no horizontal overflow, reachable correction notes and usable source controls.
- Compose and convert actual Japanese text; confirm Enter chooses an IME candidate without executing a slash command. Repeat with a mobile Japanese keyboard on a real device.
- Use keyboard navigation through formatting controls, page navigation and source actions. Confirm dialogs trap focus, restore it on close and remain usable above a phone keyboard.
- Test pen input, finger scrolling, a second touch and cancellation on real hardware. Confirm a palm or second pointer cannot corrupt the active stroke.
- Lose network access, keep writing, mark for review, reload after the app has been cached, reconnect and confirm the exact submission remains available.
- Edit the same page from two offline clients. Preserve and identify both versions without producing duplicates on retries.
- Return corrections, change the current writing, switch between versions and copy both ways. Confirm the original and teacher explanations remain intact.
- Attempt student writes to teacher content, sources and hierarchy through the API; the server must reject them regardless of visible controls.

Seven editor/clipboard domain tests currently cover original and annotated copying, safe rich content, UTF-16 anchors, changed writing and review selection independent of server ordering. Browser interaction, real-device IME, stylus hardware and operating-system installation checks remain separate verification steps. A responsive viewport check alone does not establish those capabilities.
