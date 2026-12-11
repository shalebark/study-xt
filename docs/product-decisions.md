# Confirmed product direction

The browser app is the current iteration surface. Keep desktop/mobile behavior in parity through the shared document model and responsive UI; native binaries are deferred.

## Notebook

- The learner types into continuous pages with Markdown shortcuts. Page creation, nesting, moves and search belong in the side folder drawer, using its + and folder menus; there are no in-page child-page lists or creation controls.
- Ordinary writing uses Enter for one newline and wraps naturally at the page edge. No paragraph spacing is added. Headings, lists and quoted text keep their semantic editing behavior; existing saved documents and submitted review offsets are not rewritten.
- Writing remains editable on the same page after review. Teacher marks never recolor the student's ink: the strike and replacement use red. Prefer replacements above the affected words when the actual gap is free; occupied space above sends them nearby to the right. Explanations open beside the mark, without a detached correction list.
- Editing or deleting corrected words silently removes the affected annotations. Native Ctrl/Command+Z restores text and annotations; Ctrl/Command+Shift+Z redoes the edit. Document bindings preserve this identity across saving and reload, without reattaching annotations to identical retyped words. Immutable teacher review records remain available to the teacher API.
- The editor's right-click context menu places Copy without corrections immediately below Copy. Copy acts on selected text when there is a selection. Normal annotated copying retains the selected current writing, active changes and associated explanations; copying without corrections contains only the current student words. There is no standalone Copy button.
- Teacher notes are readable but not editable by the learner. This includes their hierarchy and sources; enforce permissions on the server.
- Both sections can own sources in a matching right-edge drawer, revealed through its side tab. Source material is context, not learner writing.
- Select text and choose Mark for review from its contextual menu. A small check appears beside that passage in the margin. Store its exact target and immutable snapshot; do not use a page-level review button. The learner then asks the teacher to review the marked passage. Automatic AI review is deferred; no API key is configured.
- Save locally before relying on the network. Offline resync preserves both sides of conflicting edits.

## Visual direction

Keep only the tips of the side sticky tabs visible at rest. Approaching their edge region slides them into view with a short transform animation; keyboard focus and pinned drawers also reveal them. Respect reduced-motion preferences. Remove the vertical red paper margin, underline the page title, and use the current slanted vertical text caret experiment.

Excalidraw is the reference for a loose, minimal, paper-like feeling. The entire writing surface is paper, with a single continuous ruling layer independent of editor elements, headings, images or formatting. Do not restart ruling inside paragraphs. Keep small handwritten English/Japanese and graphite ink. Tilted folder tabs reveal My notes/Teacher's notes drawers at the left edge; Sources lives at the right. Keep controls out of the writing until hovered, focused or selected. No static formatting toolbar, Ctrl K label or block hint.

Selected text opens a toolbar above the selection for bold/italic/underline, font family, color, font size and highlight. Background color means text highlight, not a new paragraph/card background. Use familiar Markdown typing shortcuts, including # + space; also honor the requested #text heading conversion on Enter. Preserve Japanese IME composition.

The writing default is28px, with every integer size from14px to63px selectable and52.5px notebook ruling. Preserve the original Caveat English letterforms and spacing, with Zen Kurenaido covering Japanese. Try a vertical caret leaning 12 degrees right to suit the English handwriting. Measure its position and height from the current text insertion point, without changing fonts or spacing. Restore the native caret during IME composition and whenever the measured caret is unavailable; hide the custom caret for selections and unfocused writing. Teacher writing uses locally bundled Klee One, separately measured for annotation placement. Its OFL license is distributed at `/licenses/Klee-One-OFL.txt`.

Remove the former Tsuzuri name and icon. No replacement logo, slogans, motivational footer, tape decoration or promotional review section. The main purpose of the screen is writing.

Pen/stylus input is deferred. Handwritten fonts remain a visual style for typed text. Existing ink records should remain readable.

Keep network requests, whole-app rendering and unnecessary saves out of the keystroke path. Use actual learner evidence for teaching notes; do not seed fictional errors, proficiency or review outcomes.

## Editing references

The interaction research uses Notion's official [writing/editing guide](https://www.notion.com/help/writing-and-editing-basics) and [text styling guide](https://www.notion.com/help/customize-and-style-your-content). This app follows selected-text formatting and Markdown typing while honoring the learner's specific changes: side-folder page creation, compact #text conversion, explicit font sizes and selected-passage review actions.

Formatting opens at a plain text cursor as well as a selected passage. The font controls show the resolved current size rather than an unspecified Size label. With no formatting bar open, hovering over writing shows a small non-interactive font-family and size label without changing the cursor or text.

The softer stationery pass uses pale, lightly feathered horizontal rules, faint paper grain, graphite-weight icon strokes and heading underlines, softly shaded sticky tabs, and loose-paper menus with quiet borders and diffuse shadows. Preserve body-text clarity, fixed ruling, font metrics, annotation placement and the accepted slanted caret. Avoid text-distorting filters or animated grain.

Pencil marks use six static SVG stroke/rub variations selected by block and mark order, with a stable title variant per page. Underlines are layered uneven graphite strokes; highlights retain stored colors with rubbed pigment and ragged edges. The page title gets the automatic pencil underline; H1 text does not. Keep all glyphs, metrics, selection semantics and clipboard formatting unchanged. Fragment backgrounds clone across wrapped lines, and the decorative title mirror is hidden from assistive technology.

Graphite strokes are now measured per visible line fragment: short strokes stay calm, long strokes wander through their full length with curved caps. A shared static speckle pattern breaks up pigment on title/text underlines and strikethroughs, including red teacher strikes. Grain stays anchored to each stroke while scrolling. Glyphs and highlights are unchanged; drawing is pointer-transparent, clipped to the writing viewport and beneath side panels. Native/background styling remains a fallback until measurement succeeds.

Highlighter swipes have straight top/bottom edges with six stable chisel-end angles and asymmetric pigment pooling at their tips. Endcaps are painted only at fragment ends, not tiled through the stroke; wrapped fragments clone the treatment. Stored highlight colors and text remain unchanged. Keep accepted underlines unchanged; strikes use the same stroke geometry with a finer, more continuous graphite finish so grain does not compete with crossed letters.

Highlighter pigment is measured per text fragment and painted behind level text. All chisel cuts lean bottom-left to top-right; whole swipes rise by1–3degrees with long fragments closer to1degree to limit overlap. Preserve six stable angle/pressure variations and tip gradients; do not rotate glyphs or alter their line boxes. Underline and strike geometry stays unchanged.

Pencil gestures now follow I/C/S momentum:70% near-straight I,25% single-parabola C,5% tangent-matched two-parabola S. Avoid repetitive sinusoidal wobble. Fine low-contrast grain is evenly distributed through jittered cells and shared by underlines and all strikes, including teacher red. Keep highlights and glyphs unchanged.

Quick visual test: halve underline and strikethrough stroke thickness, retaining the accepted I/C/S geometry, grain and colors. Underlines use0.9/1.4px and strikes0.75/1px for short/long fragments.

Writing color menus offer four named choices:Black,Red,Blue,Green. Text, underline and strike colors are separate attributes with independently tuned hex values. Underline/strike icons open their palettes, includingNone toremoveonlythatmark. Keep highlight choices unchanged. Strikes, including teacherred, use muchstronger pigment at the accepted half-width; colorselection doesnotrecolorletters. Preserve markcolors through clipboard, undo and save/reload; validate onlysafe six-digithex attrs. Existing othertextcolors are preserved in saved pages.

Annotation graphics, teacher handwriting/leaders and the custom caret live in absolute editor-local layers inside the native writing scroller. Compute document positions on content/font/size changes, not scroll; retain offscreen annotations and let the browser clip them. Native scrolling carries glyphs and annotations together, avoiding a viewport-fixed React catch-up frame. Teacher explanations and formatting/context menus dismiss on writing scroll instead of following it.

The native baseline is75% larger across font sizes, ruled spacing, controls, icons, pencil geometry and teacher measurements. No CSS zoom or scaling transform is used. Responsive insets and scrollable popups stay bounded by the actual viewport.

Font compatibility: existing textStyle.fontSize integer8–36 without fontSizeVersion remains stored unchanged and displays at1.75×. New actual-pixel choices use `{ fontSize:'28px', fontSizeVersion:2 }`. HTML imports set version2; copied HTML emits the resolved visible size, so repeated copy/paste does not grow text again. Legacy fractions render exactly (9→15.75px). Review snapshots, learner text, annotations and sources are never rewritten for this sizing update.
