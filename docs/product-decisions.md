# Confirmed product direction

The browser app is the current iteration surface. Keep desktop/mobile behavior in parity through the shared document model and responsive UI; native binaries are deferred.

## Notebook

- The learner types into continuous pages with Markdown shortcuts, nested subpages, page links and search.
- Teacher corrections appear on the same page, in red, with nearby explanations. Keep the learner's original unchanged.
- Copy without corrections copies the learner's writing. Copy with corrections includes the original, changes and teacher explanations.
- Teacher notes are readable but not editable by the learner. This includes their hierarchy and sources; enforce permissions on the server.
- Both sections can own sources in a toggleable side panel. Source material is context, not learner writing.
- Mark for review queues an immutable submission. The learner then asks the teacher to review. Automatic AI review is deferred; no API key is configured.
- Save locally before relying on the network. Offline resync preserves both sides of conflicting edits.

## Visual direction

Excalidraw is the reference for a loose, minimal, paper-like feeling. Use small handwritten English and Japanese type and visible notebook ruling. Keep utility controls compact and legible. Avoid rigid card framing, oversized type and decorative interface clutter.

Remove the former Tsuzuri name and icon. No replacement logo, slogans, motivational footer, tape decoration or promotional review section. The main purpose of the screen is writing.

Pen/stylus input is deferred. Handwritten fonts remain a visual style for typed text. Existing ink records should remain readable.

Keep network requests, whole-app rendering and unnecessary saves out of the keystroke path. Use actual learner evidence for teaching notes; do not seed fictional errors, proficiency or review outcomes.
