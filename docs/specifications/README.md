# Product and design specifications

This is the versioned record of the study-xt product: what it should do, how writing should feel, and which experiments have been accepted or retired. It consolidates the owner's app-development conversation through December 13, 2026. It is a product contract, not an assertion that every requested capability has shipped.

## Start here

| Document | Purpose |
| --- | --- |
| [Product](product.md) | Teacher/student relationship, pages, sources, reviews, permissions, offline behavior, performance and delivery scope |
| [Interactions](interactions.md) | Precise Select/Text behavior, region boundaries, typing, formatting, keyboard movement and navigation |
| [Visual design](visual-design.md) | Paper, type, pencil marks, highlighters, corrections, menus and side tabs |
| [Decision history](decision-history.md) | Accepted choices, superseded experiments and deferred work |
| [Implementation status](implementation-status.md) | Code baseline, known limitations and verification boundaries |
| [Visual reference archive](../design-references/README.md) | Supplied diagrams, texture samples and UI screenshots, with original-file provenance |
| [Platform parity](../platform-parity.md) | Cross-platform contract and checks still required on real devices |

The latest explicit owner decision wins over an earlier conversation or experiment. These documents are the consolidated reference for future work; original implementation history remains in Git. An implementation detail does not silently become a product requirement.

## Baseline

The owner accepted version 0.1.0 at commit `221839d3478ee838c485c8b6761b014bf1f6b6ee` (tag `v0.1.0`). The subsequent browser fixes covered here are at `2ac0d5ffbe8c6e6cefee293965d638e901ade201`: region-selection formatting and visual-line Up/Down movement. This documentation work changes no application behavior and creates no new release tag.

## Keeping the record useful

For a feature or design change, update its relevant specification in the same change as the implementation. Record a meaningful reversal in the decision history, with what replaces it and why. Keep implementation status honest: distinguish accepted requirements, delivered behavior, provisional treatments, deferred work and known defects. Add relevant synthetic screenshots or diagrams with captions and provenance. Do not copy live learner writing, source transcripts, credentials or private connection settings into this public repository.

Use the interaction and visual acceptance criteria when reviewing changes. Domain tests establish particular data/command invariants; browser checks establish particular UI paths. Neither alone proves physical mobile, stylus, IME or native-app parity.
