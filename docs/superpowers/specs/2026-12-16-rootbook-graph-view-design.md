# Rootbook graph view

Status: approved by the user, 2026-12-16. Short design.
Builds on: ADR-0001 phase 2 ("graph view"), phase 2a links (`src/vault/links.js`), the Vellum and Lamplight specs.

## Why

A vault fills up during an engagement: hosts, findings, tool runs, scratch notes. The Backlinks list shows one note's incoming links; nothing shows how the notes hang together, or which ones nothing links to. The graph is a map of the `[[links]]` you already wrote, so you can see what ties to the note you are on and spot loose ends. The user handed the "what is it for" choice to me ("continue"); the calls below are mine and can be overturned.

## Goals

1. A **Graph** tab (Library entry, palette command "Open graph") that draws the open vault's notes as dots and `[[links]]` as lines.
2. It opens **around the note you were on**: that note and every note within two links of it, centred. A switch, "Around this note / Whole vault", shows everything; with no note open it starts on Whole vault.
3. Click a dot to open that note; hover or focus shows its name; a dot's size grows with how many links touch it. Notes with no links appear in Whole vault as a loose row at the edge, so orphans are easy to spot.
4. Usable without a mouse: the same notes are listed as a keyboard-reachable list beside the drawing (name, link count), and Enter opens one.
5. Vellum and Lamplight: ink dots and hairline links on the page, the note you came from in rubric red, its direct links drawn darker. Readable in both themes and in forced-colours mode.

## Non-goals

- Links from tool blocks, header fields or folders. Only `[[links]]` count, as in Backlinks. (Later, if wanted.)
- A graph in the side pane, filters by tag/folder, saved layouts, zoom-to-fit animations, 3D.
- Colouring by folder or note type.

## Anti-goals

- Startup bloat: the graph code loads only when the tab opens; startup JS stays ≤ 145 kB gzip.
- No new dependency: d3 is not added. A small force layout (repel, spring, centre; a few hundred ticks, then stop) is written in `src/graph/` and tested on its own.
- No layout jitter forever: the layout settles and stops; it does not animate while you read.

## Approaches

1. **Own small force layout, drawn as SVG, in a lazy Graph tab (chosen).** No dependency, Vellum styling with CSS, dots are real elements for focus and hover. Cost: SVG slows past a few thousand dots; the Whole vault view caps at 1500 notes and says so.
2. d3-force on canvas, as ADR-0001 sketched. Scales further, but adds a dependency and a canvas that needs its own hit-testing, focus and theming. Rejected for now.
3. A local graph in the side pane only. Small and always visible, but no whole-vault view and no orphans. Rejected; "Around this note" covers its use inside the tab.

## Left to the builder

Force constants, tick count, dot sizes, pan and zoom (wheel and drag, plus +/- buttons), the list's layout, and how the 1500 cap message reads.
