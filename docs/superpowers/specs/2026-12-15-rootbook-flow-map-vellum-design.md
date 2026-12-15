# Flow Map in the Vellum style

Status: approved by the user, 2026-12-15. Short design (a restyle).
Builds on: `docs/superpowers/specs/2026-12-13-rootbook-vellum-redesign-design.md` (call 12 the `.tool-page` plate, call 13 group names as text) and the Lamplight spec.

## Why

The Vellum pass gave the Flow Map Vellum colours but kept the old layout: frames nested three and four deep, letter-spaced capital labels (STEP 1, STEP MAP, WHY THIS MATTERS), small plain headings, a terminal-style breadcrumb with a blinking caret, and a "Command Palette" button that is not the app's Ctrl+K palette. Next to notes and the left column it reads as a different app. The user wants it in line with the overall style.

## Goals

- The Flow Map reads like a page of the notebook: one plate per page (the existing `.tool-page` double hairline), with content inside separated by hairline rules, not boxes.
- Type as elsewhere: page title and flow names in IM Fell English; section headings in rubric red Fell; small labels in red italic Fell in normal case (like *Notes* / *Library* in the left column); body in EB Garamond; no `text-transform: uppercase`, no letter-spaced labels.
- Step number as a large rubric numeral beside the step title.
- Groups: a small mark in the group's `--flow-*` colour beside the group name (the name stays as text, call 13).
- Flow graph: nodes and edges in the group colours, the current step filled with the rubric accent, done steps marked; labels unchanged.
- Breadcrumb in body type with a plain separator; no blinking caret. Key hints as small engraved keys (`--plate` with a `--rule-strong` border, mono).
- Buttons match the shell's `.rb-button` look. "Command Palette" in the Flow Map is renamed "Find a flow" (button, dialog heading "Find a flow"); its behaviour is unchanged.
- Light and Lamplight both work; contrast and the 15px Garamond floor hold.

## Non-goals and anti-goals

- No change to Flow Map logic, flows, steps, progress, evidence export or the stepper's behaviour.
- No new markup structure beyond label/class tweaks the restyle needs.
- Not the SaaS card kit: no rounded cards, no drop shadows, no gradients.

## Approaches

1. **Restyle the stylesheet and labels (chosen).** Keeps the working page; all change is in `FlowMap.css` plus copy.
2. Rebuild the page's structure: more freedom, but risks the flow logic for little visible gain. Rejected.
3. Colours only: what the Vellum pass did; it is why the page looks off. Rejected.

## Left to the builder

Exact spacing, rule weights and which inner panels become rules versus a single light tint (`--leaf`) where grouping must stay visible (evidence form, the command dialog). The command dialog becomes a plate with a red rule, like the app palette.
