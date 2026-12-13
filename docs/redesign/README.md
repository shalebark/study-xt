# Study · Notebook redesign

**Approved design · 13 December 2026**

The browser implementation on `codex/redesign` follows this review of [0ef1b0b](https://github.com/shalebark/study-xt/commit/0ef1b0b28e9909588b040f764749930c08179309). The walkthrough and PDF preserve the original design presentation. See the [implementation captures](../design-references/README.md#redesign-implementation) and [current specifications](../specifications/README.md) for the working product.

[Read the illustrated review](Study-design-review.pdf) · [Open the walkthrough locally](index.html) · [Interaction specification](interaction-spec.md) · [Evidence and critique](design-record.md)

![Proposed desktop notebook. A teacher’s explanation sits by its sentence. The paired audio, picture and transcript stay open. All content is fictional.](mocks/both.png)

## Try it in two minutes

Open **index.html** in a browser from a local copy of this folder. It works offline. The dark bar belongs to the walkthrough. The arrow pointing out of a square opens the current scene on its own. **Before** shows a static capture of the existing app at a comparable size.

1. In **01**, play the line at 0:09. Try repeating it. Choose **Minimize**, then use the small player to replay the line while writing. Click the artwork in the player to reopen the transcript.
2. In **03**, mark the highlighted sentence. Compare **04** with **05**. One passage is stored locally and the other is available to the teacher. Nothing is sent by the demo.
3. In **06**, choose **Edit を in my sentence**. Type **に**, then undo. The correction returns with the original character.
4. Switch to **Phone** and repeat a scene. In **07**, search for **海**. The feather opens the teacher’s folder. **08** is read-only. **09** shows the full sheet with both drawers closed.

The scenes reset independently. This is an interaction prototype with fictional writing, one prerecorded synthetic voice and a scripted correction. The editing, audio and search controls run locally. Page creation, uploads, synchronization, teacher services and the production spatial editor are outside the prototype. The primary review action follows one sample sentence. See the [verification limits](design-record.md#verification).

## Edge cases · Review pages 13–15

In the existing notebook, **Text (2)** creates independent areas anywhere on blank ruled paper. **Select (1)** drags writing to move it. The demo only creates areas below the final paragraph and only moves the example gloss. The full behavior remains in the product design.

Typing or pasting past the right edge wraps to the current area's left edge. Moving closer to the edge can make it wrap sooner. You can edit your own corrected words. Undo restores both the original text and its marks. Teacher-owned pages remain read-only.

## Compare the screens

| Study task | Current app | Proposed desktop | Proposed phone |
| --- | --- | --- | --- |
| Write without a drawer | [Sheet](mocks/current.png) | [Sheet](mocks/focus.png) | [Before](mocks/current-phone.png) · [After](mocks/focus-phone.png) |
| Listen beside the page | [Drawer](mocks/current-sources.png) | [Temporary split](mocks/listen.png) | [Transcript](mocks/listen-phone.png) |
| Type while listening | [Caret toolbar](mocks/current-caret.png) | [Compact player](mocks/write.png) | [Replay while writing](mocks/write-phone.png) |
| Select a passage | — | [Review action](mocks/select.png) · [Styles](mocks/style.png) | [Selection row](mocks/select-phone.png) |
| Check delivery | — | [Offline](mocks/offline.png) · [Waiting](mocks/waiting.png) | [Waiting](mocks/waiting-phone.png) |
| Revise a word | — | [Explanation](mocks/feedback.png) · [After typing](mocks/revised.png) | [Teacher feedback](mocks/feedback-phone.png) |
| Navigate | — | [My notes](mocks/notes.png) · [Teacher page](mocks/teacher.png) | [Page tree](mocks/notes-phone.png) |

![Three proposed phone screens showing playback, passage marking and the local teacher explanation.](mocks/phone-study.png)

The [editable design review](review.html) prints as fifteen landscape pages with backgrounds enabled. The [asset record](assets.md) identifies the illustration prompt, audio, fonts, captures and licenses. The existing app needs no configuration changes to view the proposal.
