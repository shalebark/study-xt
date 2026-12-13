# Visual design specification

Status: current agreed direction, recorded 2026-12-13. This document consolidates the learner's design decisions and the current implementation. The current choices below take precedence over earlier experiments or screenshots.

See the [design reference index](../design-references/README.md) for supplied UI references, sketches and screenshots. Those references describe appearance and layout; they are not evidence of learner performance.

## Design intent

The app should feel like writing on Japanese stationery and receiving a teacher's pen corrections on that same sheet. Excalidraw is the influence for quiet tools, loose outlines and direct manipulation. The notebook remains the primary experience: continuous typed writing, nearby corrections and useful white margins.

The paper carries the screen. Controls should be small, legible and available when needed, with faint borders, restrained shadows and slightly uneven corners. Imperfections belong in paper edges and drawn marks, while the text remains crisp. Keep typing and scrolling smooth; decorative layers must not intercept writing or follow it a frame late.

There is no visible brand, logo, slogan, motivational footer, tape decoration or promotional review section. Metadata may use the descriptive name **Study notebook**. Avoid dashboard framing, permanent navigation columns, a large header bar and boxed text-area guides.

## Paper, width and ruling

At 100% zoom, use all available sheet width up to 2000px. Keep the paper edge fixed around the scroll viewport. From 1020px, pinned Sources reserves `clamp(364px, 30vw, 442px)` plus a 16px gap on the right. Smaller screens use an overlay. Resolve writing gutters against the available paper width.

Current unzoomed layout values:

| Element | Value |
| --- | --- |
| Outer screen inset | 16px, reduced to 8px below 720px |
| Side gutters at sheet widths ≥1100px | `clamp(140px, 10cqw, 190px)` |
| Side gutters on narrower sheets | 112px at 901–1099px, 90px at 761–900px and 72px below that |
| Phone gutters below 720px viewport width | 22px, leaving 330px for writing at 390px |
| Top paper padding | 42px, 50px on phones including 36px reserved above the scroller for the top tabs |
| Title layout height | 36px |
| Gap after the title | 48px, 44px on phones |
| Body start within the sheet at 100% | 126px on desktop, 130px on phones |
| Body ruling pitch | 30px |
| Bottom padding | 180px, 240px on phones to clear the controls |

Margins are blank paper. Rules belong only to the writable body. The gap cannot become a writing region. A continuous muted-red divider stretches across the writing width, centered at world Y102 or Y106 on phones.

Within the body, one continuous rule layer follows the actual body bounds. Its phase is `-(bodyY % 30)`, or −6px on desktop and −4px within the phone scroller. Keep that rhythm through paragraphs, headings, lists, images and placed writing.

Paper, rules, writing and annotations move together during native scrolling and explicit view zoom. Zoom changes the view of the document; it does not rewrite stored font sizes. The surrounding controls remain at screen size.

### Paper edges

The main writing frame has top, left, right **and bottom** paper edges. They suggest the thickness of a cut sheet rather than a clean CSS card border. Use shallow, calm irregularity, a fine neutral seam, an inner light edge and a subtle outer shadow. Avoid repetitive waves, obvious torn-paper teeth and heavy elevation.

Use the existing 512×24px decorative SVG strips around the sheet viewport, clipped to a shallow rim so they cannot obscure controls. Keep the sheet #FCFCF8 against a #E8EBE7 desk. Never filter writing or the tall document.

## Typography and caret

Typing is the primary input. Handwriting is a font treatment, not a requirement to draw letters.

| Role | Current treatment |
| --- | --- |
| Student English | Locally bundled Caveat, weight 500; preserve its original letterforms and spacing |
| Student Japanese | Zen Kurenaido, weight 400, in the writing font stack |
| Teacher writing | Distinct locally bundled Klee One, weight 400 |
| Default student writing | 16px with 30px line height |
| Available explicit sizes | Every integer from 8px to 36px |
| Page title | 29px desktop / 27px mobile, in a 36px layout line |
| Teacher replacement labels | 15px / 19px line height, measured using the teacher font |
| Utility labels | Generally 14px; small status/shortcut metadata may use 12px |

Serif and Sans are optional formatting choices. The default remains the small handwritten English/Japanese combination. Larger writing is available through explicit formatting, including formatting box-selected writing. Font changes must preserve the rest of that writing's marks and leave unselected passages untouched.

Normal writing uses a single-line Enter and no added paragraph gap. Headings and other semantic elements keep their editing behavior without getting their own ruled backgrounds.

The accepted caret is a thin vertical line leaning 12 degrees to the right, measured from the actual insertion point. It preserves Caveat's glyph shapes and spacing; do not solve caret overlap by replacing the English font, modifying font metrics or adding artificial tracking. The custom caret hides for selections and unfocused writing. Native caret/composition feedback remains available during Japanese IME composition and when measurement is unavailable.

The page title receives an automatic pencil underline. H1, H2 and H3 text do **not** receive an automatic underline; user-applied underlining remains available. The decorative title mirror must remain hidden from assistive technology.

## Graphite and teacher ink

The notebook uses warm white paper and graphite detail, with restrained stationery colors around it. Both the paper and its cut edges use `#fcfcf8`. Default writing is `#3f423e`. The body rules use `#c0d1dc66`, giving a faint blue-gray line without competing with text.

Text, underline and strikethrough have the same four visible color names, but independent attributes and pigment values:

| Name | Text | Underline | Strikethrough |
| --- | --- | --- | --- |
| Black | Inherited default `#3f423e` | `#625f54` | `#26231f` |
| Red | `#b3483a` | `#9a4b43` | `#9f2923` |
| Blue | `#337ea9` | `#517896` | `#205f91` |
| Green | `#448361` | `#5b7d58` | `#2c663c` |

The visible label is **Black**, not Graphite. Underline and strike icons open their own color menus with **None** to remove that decoration. Choosing a decoration color must not recolor the letters. Existing saved colors outside the four offered text choices remain readable and preserved.

Teacher corrections preserve the student's original color. Teacher red belongs to the strike, replacement, nearby explanation affordance and passage checkmark. Current replacement ink uses `#b34e42`; the stronger teacher strike uses `#9f2923`.

### Pencil stroke character

Drawn underlines and strikes use stable I/C/S momentum rather than repeated sinusoidal wobble:

| Gesture | Share | Shape |
| --- | --- | --- |
| I | 70% | One near-straight movement |
| C | 25% | One shallow quadratic curve |
| S | 5% | Two tangent-matched quadratic curves |

Choices are deterministic. A stroke must not change personality on each render or while scrolling. Short marks stay calm; longer marks allow a little more bend. The page rectangle tool uses the same pencil family, rather than a heavy UI box.

The accepted thin finish halves the earlier widths: underlines are 0.9px for fragments under 45px and 1.4px for longer fragments; strikes are 0.75px / 1px. Fine, evenly distributed, low-contrast micrograin supplies graphite texture. Keep it stable and local to each stroke. Strikes, including teacher red, have stronger pigment independently of the lighter underline finish so crossed-out writing remains clear at the thin width.

Measure actual text fragments, including nested font sizes, to place strikes through the correct letters and underlines beneath their baseline. Do not use a parent's font box when it disagrees with the styled text. Decorative layers remain pointer-transparent, move natively with the document and sit below the drawers and editing menus.

## Highlighter swipes

Highlights are chisel-tip marker swipes, not rough squiggles or paragraph backgrounds. Keep straight top/bottom edges and six stable variations in cap angle and pressure. Both end cuts run bottom-left to top-right. A short highlight must retain enough pigment to remain recognizable.

The **pigment** rises toward the right by 1–3 degrees; letters and line boxes stay level. Long fragments approach 1 degree to avoid excessive vertical spread. The six maximum angle variants are 1°, 1.4°, 1.8°, 2.2°, 2.6° and 3°. Endcaps occur only at the two ends of each rendered fragment, with darker, asymmetrical pigment pooling near the tips. Wrapped lines receive their own fragment treatment.

Retain the stored highlight color through this decoration. The existing highlight palette remains separate from the four pencil/text colors. Do not rotate glyphs, distort selection geometry or replace the marker with a tiled ragged pattern. Underline/strike treatment remains independent when marks overlap a highlight.

## Navigation and editing chrome

The sage notebook and apricot feather identify My notes and Teacher’s notes. Blue headphones identify Sources. The icon tips sit along the sides on desktop and along the top on phones. Each remains recognizable without hover. Keep the short reveal motion optional under reduced motion.

Hover, keyboard focus and touch/click all provide a route to the drawers. Clicking pins a drawer open; moving between a tab and its panel must not cause flicker. Escape closes and returns focus without immediately reopening the drawer. The short reveal motion respects reduced-motion preferences. Page creation, nesting, moving and search belong in the side folders, not inside the writing.

The compact page tools sit low in the left margin with shortcuts inside the buttons. Overview and zoom sit in the bottom-right margin. Use a bottom tool row and a collapsible overview on phones. Place the compact recording above that row. Selection and feedback controls take priority in constrained layouts.

Formatting appears at an active caret, text selection or box-selected writing. It is a small, loose-paper contextual toolbar, not a permanent bold/italic/header strip. Font-family and size controls, four-color text/decoration palettes and highlights use this same surface. Menus stay legible at screen size while the paper is zoomed. Hovering over writing may show a small non-interactive font-family/size hint.

Box-selected passages use a pale gray-blue inline tint. A marquee is visible only during its drag. Writing regions have no permanent frames, dotted guides, resize boxes or invisible move-button hit areas around their text. Current Select/Text/Pan behavior belongs in the interaction specification; the appearance must not imply extra block containers.

Copy and Copy without corrections are neighbors in the context menu. Selected-passage review uses the contextual action. A fine broken ochre underline belongs to the pending words. Completed-review checks, teacher marks and learner highlights remain visually distinct.

## Teacher annotations on the same sheet

The student continues editing the same document after review. Prefer a small teacher replacement above the affected writing when the actual space is free; otherwise place it close to the right of that visual line. Large text alone is not a reason to reject an empty gap above it. Use measured ink and collisions, not a fixed font-size cutoff.

Explanations open near their correction. Avoid a detached notes list that forces the reader to match distant numbers to the writing. Teacher handwriting is distinct, but remains small enough for the spaces between ruled lines. Teacher-note pages are readable and visually identifiable as read-only; their sources follow the same ownership boundary.

Correction placement belongs to its own text region. Another overlapping region can cover that correction; it must not push the teacher's replacement away from the words it belongs to. Overlap is an accepted consequence of independent writing, not a trigger for document reflow.

Annotations, caret and pigment use editor-local coordinates inside the native scroller. Scrolling must carry them with the letters without a delayed viewport-fixed repaint. Formatting menus and explanation popovers may dismiss on writing scroll. Changing the appearance must preserve original student ink, editable text, review identity and annotation anchors.

## Superseded experiments

These are historical context, not the current design contract:

| Earlier experiment | Current decision |
| --- | --- |
| Separate free-form canvas as the primary screen | Default to the notebook. Useful placement, selection, rectangle and pan tools can operate within it without replacing its title, paper or continuous writing. |
| Global 75% enlargement | Retired. The native writing baseline is 16px / 30px; explicit font formatting and view zoom remain available. |
| Oversized handwriting and large title | Use the smaller typography values above. |
| Replacing Caveat English or changing its font metrics to repair the caret | Preserve the original font; use the measured slanted caret. |
| Pen/stylus writing pad | Deferred. Typed handwriting remains; existing saved ink stays readable and unboxed. |
| Rules through the whole viewport and header gap | Rules remain continuous only within the writable body; margins and title gap are blank. |
| Automatic underline on headings | Automatic underline belongs to the page title only. |
| Repeated wavy pencil strokes and rough highlighter edges | Use I/C/S momentum and straight chisel-tip highlights. |
| Strongly squiggly paper cuts or a clean 1px card frame | Calm cut contours with subtle physical depth on all four sides. |
| Persistent text-region outlines and hover grips | No text-region chrome; direct interaction and transient text selection communicate state. |
| Separate reviewed-copy/snapshot editing modes | Show teacher marks on the same editable page. |
| Tsuzuri name/icon, slogans, fixed sidebar/header and decorative footer | No visible replacement branding or promotional frame. |

## Implementation references

- [Notebook surface and responsive paper geometry](../../components/notebook-surface.css), [notebook controller](../../components/notebook-surface.tsx)
- [Shared notebook chrome, typography and annotation styles](../../components/notebook.css), [font stacks and base colors](../../app/globals.css), [bundled fonts](../../app/layout.tsx)
- [Font sizes and independent palettes](../../lib/editor-formatting.ts), [contextual formatting menus](../../components/editor-menus.tsx)
- [I/C/S geometry and grain](../../lib/pencil-strokes.ts), [measured strokes and highlighter swipes](../../components/pencil-stroke-layer.tsx)
- [Measured slanted caret](../../components/writing-caret.tsx), [teacher annotation placement](../../lib/correction-layout.ts), [teacher overlay](../../components/correction-overlay.tsx)
- [Header divider](../../public/assets/notebook-header-divider.svg), [top paper edge](../../public/assets/notebook-edge-top.svg), [left edge](../../public/assets/notebook-edge-left.svg), [right edge](../../public/assets/notebook-edge-right.svg), [bottom edge](../../public/assets/notebook-edge-bottom.svg)

Future visual changes should be checked with English and Japanese, short and wrapped writing, mixed font sizes, teacher marks, native scrolling, zoom and a narrow viewport. Use the reference index to record approved visuals rather than treating an old prototype as the current specification.
