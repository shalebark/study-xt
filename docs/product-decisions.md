# Confirmed product direction

The browser app is the current iteration surface. Keep desktop/mobile behavior in parity through the shared document model and responsive UI; native binaries are deferred.

## Notebook

- The learner types into continuous pages with Markdown shortcuts. Page creation, nesting, moves and search belong in the side folder drawer, using its + and folder menus; there are no in-page child-page lists or creation controls.
- Teacher corrections appear on the same page, in red, with nearby explanations. Keep the learner's original unchanged.
- The editor's right-click context menu offers normal copy/paste and Copy without corrections. Copy acts on selected text when there is a selection. Normal annotated copying retains the selected original, changes and associated explanations; copying without corrections contains only the original. There is no standalone Copy button.
- Teacher notes are readable but not editable by the learner. This includes their hierarchy and sources; enforce permissions on the server.
- Both sections can own sources in a matching right-edge drawer, revealed through its side tab. Source material is context, not learner writing.
- Select text and choose Mark for review from its contextual menu. A small check appears beside that passage in the margin. Store its exact target and immutable snapshot; do not use a page-level review button. The learner then asks the teacher to review the marked passage. Automatic AI review is deferred; no API key is configured.
- Save locally before relying on the network. Offline resync preserves both sides of conflicting edits.

## Visual direction

Excalidraw is the reference for a loose, minimal, paper-like feeling. The entire writing surface is paper, with a single continuous ruling layer independent of editor elements, headings, images or formatting. Do not restart ruling inside paragraphs. Keep small handwritten English/Japanese and graphite ink. Tilted folder tabs reveal My notes/Teacher's notes drawers at the left edge; Sources lives at the right. Keep controls out of the writing until hovered, focused or selected. No static formatting toolbar, Ctrl K label or block hint.

Selected text opens formatting controls for bold/italic/underline, color, font size and highlight. Background color means text highlight, not a new paragraph/card background. Use familiar Markdown typing shortcuts, including # + space; also honor the requested #text heading conversion on Enter. Preserve Japanese IME composition.

Remove the former Tsuzuri name and icon. No replacement logo, slogans, motivational footer, tape decoration or promotional review section. The main purpose of the screen is writing.

Pen/stylus input is deferred. Handwritten fonts remain a visual style for typed text. Existing ink records should remain readable.

Keep network requests, whole-app rendering and unnecessary saves out of the keystroke path. Use actual learner evidence for teaching notes; do not seed fictional errors, proficiency or review outcomes.

## Editing references

The interaction research uses Notion's official [writing/editing guide](https://www.notion.com/help/writing-and-editing-basics) and [text styling guide](https://www.notion.com/help/customize-and-style-your-content). This app follows selected-text formatting and Markdown typing while honoring the learner's specific changes: side-folder page creation, compact #text conversion, explicit font sizes and selected-passage review actions.
