# Demo assets and provenance

The example is a fictional lesson about a train on the coast. The writing, deliberate particle substitution, teacher explanation, page names, source grouping and status labels are design fixtures. They describe no actual learner, teacher, queue entry, assessment, source transcript or past experience.

## Captures

- **Current** — [paper](mocks/current.png), [caret](mocks/current-caret.png), [sources](mocks/current-sources.png) and [phone](mocks/current-phone.png). Rendered the [original notebook component](../../components/notebook.tsx) at [0ef1b0b](https://github.com/shalebark/study-xt/commit/0ef1b0b28e9909588b040f764749930c08179309) with its compiled styles. A local browser fixture supplied a demo notebook, a synthetic correction, generated media and seven timed lines. No hosted notebook connection. The old capture shows audio at the start. The proposal opens near the third line.
- **Proposed** — the remaining screen PNGs come from [sheet.html](prototype/sheet.html), rendered in Chrome at 2× density. Desktop is 1440 × 900 CSS px. Phone is 390 × 844 CSS px. The current and proposed screens use the same example sentences with differences in styling, spacing and the new margin gloss. [Both](mocks/both.png) opens the explanation while Sources is visible. [Revised](mocks/revised.png) captures the example after the replacement was manually typed.
- **Phone study** — [comparison board](mocks/phone-study.png) from page 9 of [review.html](review.html). The PDF uses the same HTML, high-resolution captures, print styles and local Japanese fonts. The three compact layout diagrams are schematic. The notebook title on the cover and the walkthrough frame are presentation elements.

## Local materials

| Asset | Origin |
| --- | --- |
| [Coastal illustration](prototype/coast.png) | New artwork produced with the built-in OpenAI image generation tool for this proposal. The full prompt follows below. |
| [Listening example](prototype/coast.mp3) | Original seven-line fictional Japanese script. Synthesized locally with Microsoft Haruka Desktop, assembled with short pauses, encoded as mono MP3. The sample is about 31 seconds long. The timestamps, script and measured waveform are in [sheet.js](prototype/sheet.js). The Unverified label demonstrates a product state. |
| Caveat, Zen Kurenaido and Klee One | WOFF2 files from the project's installed Fontsource packages. [Caveat license](prototype/caveat-LICENSE.txt) · [Zen Kurenaido license](prototype/zen-kurenaido-LICENSE.txt) · [Klee One license](prototype/klee-one-LICENSE.txt) |
| Interface symbols | Lucide React paths from the installed dependency. [License](prototype/lucide-LICENSE.txt) |
| Edges and title divider | Copied from the repository’s [paper assets](../../public/assets) for standalone offline viewing. |

## Final illustration prompt

> Use case: illustration-story
>
> Asset type: a real full-bleed landscape picture prompt for a Japanese notebook lesson, 3:2 horizontal.
>
> Create a delightful, exceptionally art-directed contemporary Japanese gouache travel print of ONE small vermilion local train with cream window stripe rounding a bend alongside the sea on the Japanese coast. Seen from the hillside above and just in front. A single warm red-orange railcar with charming detailed front windows and headlamp is the focal point lower right of center, just above foreground grasses and small yellow wildflowers. Thin railway poles, a few graceful catenary lines lead us around the bend to the right. At left the sparkling vast blue-green ocean, a few white sailboats, distant layered hazy indigo headlands. A few sloped rooftops and dark pine foliage at right. Soft pale sky, expressive big cream summer clouds at top, two distant gulls. Natural graphic composition, expressive light and deep shadows, overlapping layers. Limited vivid inks of deep Prussian blue, sea glass teal, pine green, cream and punchy orange red. Elegantly simplified shapes with confident imperfect edges, flat blocks, dry-brush textured flecks of unpainted paper and subtle print grain. Quiet poetry of an old railway poster, fresh, premium and distinctly hand-made. No text or letters of any kind, no logo, no signs, no people, no borders, no frame or margins, no interface, no paper mockup. Artwork goes all the way to all four edges.
