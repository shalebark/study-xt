# Browser-first platform parity

The current delivery is the browser app. Desktop and mobile should share the same notebook, document model, review history and permission rules. Native desktop or mobile binaries are outside this iteration; browser installation must not be described as a native release.

## Behaviors to preserve

| Area | Desktop browser | Mobile/tablet browser |
| --- | --- | --- |
| Writing | Markdown typing; formatting popup on text selection, native undo/redo | The same document and selected-text controls, with touch selection and the system keyboard |
| Japanese input | Native IME; composing text must not trigger slash commands | Native Japanese keyboard/IME; conversion, prediction and selection must remain under the keyboard's control |
| Pen input | Deferred; typing is the current input flow | Deferred; existing ink records remain readable |
| Review | Select a passage, mark it contextually, show a margin check; immutable context | The same passage target and saved submission |
| Corrections | Original text, red marks and linked explanations in the same page | The same information; explanations may flow below the writing when width is limited |
| Copy | Right-click copy/paste and Copy without corrections; selected rich HTML with plain fallback | The same selected content, subject to browser clipboard permissions and native text menus |
| Teacher pages | Readable and searchable; student edits rejected | Identical permissions, including sources and page organization |
| Sources | Right-edge tab/drawer, hover or click/focus | Tap the right-edge tab; keep writing state intact |
| Offline | Local writing and queued changes; reconnect to sync | The same local data and conflict-preservation rules |

Pen and stylus input is deferred at the learner's request. Handwritten typefaces are a visual treatment for typed text. Existing ink blocks remain readable. Native system handwriting keyboards may still enter ordinary text where supported by the operating system.

“Copy without corrections” exports the selected original text. Standard copying includes the selected words, changes and associated teacher explanations when viewing a matching review. It never includes neighboring unselected original text or attaches stale corrections to changed writing. A whole-page export can label current and reviewed versions separately when necessary.

The writing editor remains mounted when viewing a reviewed snapshot so its undo history survives that switch. Both views use the same handwriting typography and ruled-paper layout. Latin and Japanese text need suitable local font coverage; an offline visit must not fall back to a different line rhythm because a remote font is unavailable. Slash-command handling ignores composition events and IME key code 229. Its focused editor exposes the active command to assistive technology. Document serialization is deferred briefly and flushed on blur, page switches, page hiding and explicit review/copy actions.

## Verification before platform claims

- Check a wide desktop viewport and a narrow phone viewport with no horizontal overflow, reachable correction notes and usable source controls.
- Compose and convert actual Japanese text; confirm Enter chooses an IME candidate without executing a slash command. Repeat with a mobile Japanese keyboard on a real device.
- Use keyboard navigation through formatting controls, page navigation and source actions. Confirm dialogs trap focus, restore it on close and remain usable above a phone keyboard.
- Before reintroducing pen input, test finger scrolling, second touches, cancellation and palm handling on real hardware.
- Lose network access, keep writing, mark for review, reload after the app has been cached, reconnect and confirm the exact submission remains available.
- Edit the same page from two offline clients. Preserve and identify both versions without producing duplicates on retries.
- Return corrections, change the current writing, switch between versions and copy both ways. Confirm the original and teacher explanations remain intact.
- Attempt student writes to teacher content, sources and hierarchy through the API; the server must reject them regardless of visible controls.

Domain tests cover selected and whole-document copying, safe rich content, UTF-16 anchors, review targets, changed writing, compatible passage reviews and formatting. Browser checks verify the actual interaction paths separately. Real-device IME, stylus hardware and operating-system installation checks remain separate verification steps. A responsive viewport check alone does not establish those capabilities.
