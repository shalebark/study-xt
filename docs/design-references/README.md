# Supplied visual references

Original files supplied in the owner's development conversation are preserved here as design evidence. They are not a complete screenshot history or a claim that the depicted UI is the current implementation. The current contract is [visual design](../specifications/visual-design.md); reversals are in [decision history](../specifications/decision-history.md).

## Notebook layout sketch

![Owner's wide notebook layout sketch](notebook-layout-sketch.png)

The owner proposed a wide writing area with whitespace margins, tools on the left, and overview/zoom at lower right. Later decisions refine the tools to a vertical lower-left strip and keep rules inside the writable body. The sketch's curved marks illustrate writing placement, not curved text or wavy notebook rules.

## Material references

![Supplied pencil texture sample](pencil-texture-reference.png)

Reference for fine, broken pencil pigment rather than solid pen-like marks. It does not authorize texturing typed glyphs: the owner kept text unchanged while iterating annotation strokes.

![Supplied pencil momentum sample](pencil-momentum-reference.png)

Reference for continuous I/C/S momentum with restrained curvature. The later accepted balance favors I, fewer C, and rare S strokes, at half the earlier underline/strike thickness. It supersedes repetitive wobble.

## Historical UI screenshots

![Compact horizontal tool-strip reference](compact-tool-strip-reference.png)

Supplied compact-tool-strip reference. Its orientation and tool set are historical; the current notebook adds Text and shortcut badges and places tools vertically at lower left.

![Vertical notebook tool-strip reference](vertical-tool-strip-reference.png)

Supplied UI screenshot illustrating the vertical strip. Later decisions add Select (`1`), Text (`2`) and Pan (`Space`). This screenshot is not authority to remove Text mode or accepted shortcut badges.

## Provenance and public-source boundary

[manifest.json](manifest.json) records each checked-in name, original attachment filename, byte count and SHA-256 hash. The PNGs were copied without cropping, recompression or redrawing and visually inspected before inclusion. Temporary attachment paths are not durable repository references.

Screenshots containing real notebook writing and supplied podcast transcripts/audio are not copied into public source. Their design decisions are preserved in the specifications without learner prose. Add future full-page implementation screenshots using clearly fictional demo content and label them as demos.

Excalidraw was the owner's reference for loose minimal controls and paper-like feel; Notion informed typing/formatting and page organization, with the departures in [interactions](../specifications/interactions.md). These references imply neither affiliation nor a license to redistribute either product's source/assets. No ownership or license for an unattributed supplied material sample is inferred here.

Code-native paper-edge and divider assets are also versioned under [public/assets](../../public/assets). Their implementation can evolve; judge the result against the visual specification.

## Redesign implementation

Captured on December 13, 2026 from the production browser build on `codex/redesign` in headless Chrome, with 2× device scale. The notebook ran against intercepted requests for a fictional lesson. The text, correction, original illustration and synthesized audio are described in the [asset record](../redesign/assets.md). The local test server supplied the clip as streamed media, so the audio timeline uses a seek bar. The design review and its original mockups remain in [redesign](../redesign/README.md).

| Desktop at 1440 × 900 | Phone at 390 × 844 |
| --- | --- |
| [Writing with the folders closed](study-writing.png) | [Writing with a compact player](study-mini.png) |
| [Sources beside the writing](study-listening.png) | [Revising a word after feedback](study-feedback.png) |

![The implemented notebook with the transcript open beside editable Japanese writing](study-listening.png)
