# Rootbook Vellum redesign

Status: approved and implemented on branch rootbook-vellum, 2026-12-13.
Mockup: https://claude.ai/artifact/1P8X52BLMhdRhu1BP7PJ29 (artboard "A. Vellum"). The mockup is the reference for the look; this document is the reference for scope and rules.

## Intent

Every screen of Rootbook should look like one thing, and that thing should feel like a book or grimoire. Today it does not look like one thing at all:

- **The shell** (file tree, tabs, note editor, side pane, palette) used the graph-paper look (now removed): `src/styles/shell/tokens.css` (paper, ink, grid, rule, panel, red, blue) and IBM Plex Sans and Mono.
- **The older pages and the 40 tools** (Tools, Flow Map, Pentesting tools / ToolGuides, Agent skills, Lab Notes classic, About, every `src/tools/*.jsx`) use the old dark-silver look. 42 stylesheets hard-code 360 distinct colour values, and most tool output is set in Courier New. `src/styles/app/App.css` defines `--color-*` variables, but only 2 stylesheets use them.

The user picked the **Vellum** direction from three mockups: light aged pages inside an oxblood leather binding, old-print headings with red rubrication, framed "plates" for tools, margin notes for the side pane.

## Goals

1. One set of design values (colours, fonts, sizes, spacing, radii) that every page and tool uses. No page keeps its own hard-coded palette.
2. The Vellum look applied across all of it: shell, editor, preview, side pane, palette, dialogs, the library pages, and every tool, both as a full page and as a tool block inside a note.
3. Changing the look later (or adding a dark variant) means editing the shared values, not 42 stylesheets.

## Non-goals

- No change to how any tool works: inputs, outputs, adapters, `src/utils` and tool behaviour are untouched.
- No markup rewrite of the tools into shared components (approach 3, rejected below). Markup changes only where a style cannot be reached otherwise, such as adding a class.
- No new features, layout changes to the Flow Map logic, or new pages.

## Anti-goals (a failure even if it "works")

- **Costume over substance:** texture, ornament or old type that makes payloads, code, hashes or tool output harder to read. Tool input and output stay in a clear monospace with full contrast.
- **Contrast regressions:** any text under 4.5:1 (3:1 for 24 px and larger). Parchment palettes fail this easily; muted browns must be checked.
- **Leaking requests:** fonts or images loaded from a third party. The CSP allows `font-src 'self' data:`, and the product promises nothing leaves the browser.
- **Startup bloat:** the JS budgets stay (startup ≤ 145 kB gzip, NoteEditor ≤ 122 kB). Font files are not JS, but load only the weights used.
- **Half-done:** a page left in the old dark-silver look. Consistency is the point.

## Constraints

- Fonts are bundled with the app through `@fontsource` packages, the same way IBM Plex is bundled today in `src/main.jsx`.
- CSS only through the existing stylesheets (plain CSS files per page, imported by components). No CSS framework is added.
- The existing tests must stay green. Tests that assert class names or text stay valid; no test should depend on colours.
- `prefers-reduced-motion` is respected for any new motion; there should be little.
- Keyboard focus stays visible on every control.

## Approaches considered

1. **Shared values first, then restyle (chosen).** Define the Vellum values once, then move each of the 42 stylesheets onto them in groups, then add the book details in the shell and editor. Many mechanical edits, each group checkable page by page; later changes are one file.
2. **One override stylesheet on top.** Leave the old CSS and add a Vellum layer that overrides it. Fastest to show, but fights specificity, keeps two sets of CSS, and every new page needs new overrides. Rejected.
3. **Rebuild tool pages on shared components.** One shared tool layout. Most consistent, but rewrites 40 tools' markup, risking behaviour, and is far bigger than a restyle. Rejected.

The user chose approach 1.

## The design values (decided by the mockup)

Colours (names are the proposed variable names):

| Name | Value | Use |
|---|---|---|
| `--binding` | `#3b1d1a` | the app's outer frame (leather) |
| `--binding-deep` | `#24110f` | shadow edge of the binding |
| `--leaf` | `#ebe1ca` | the contents column (file tree, library) |
| `--page` | `#f3ead6` | the main reading/writing page |
| `--plate` | `#f8f1e1` | tool plates and raised surfaces |
| `--field` | `#fffaf0` | input and select backgrounds |
| `--ink` | `#2b2118` | body text |
| `--ink-soft` | `#4a3b2b` | margin text |
| `--ink-faint` | `#685742` | secondary text, captions (4.62:1 on `--selected`, 5.33:1 on `--leaf`) |
| `--rule` | `#cdbf9f` | hairlines |
| `--rule-strong` | `#b9a882` | stronger hairlines (1.95:1, not for control borders) |
| `--rule-control` | `#857150` | borders of inputs, selects and buttons (3:1 or more on every surface) |
| `--rubric` | `#8e2219` | headings in red, the active tab ribbon, the first letter, ticked boxes, findings |
| `--lapis` | `#2c4a8a` | links and focus rings |
| `--selected` | `#dfd2b3` | the current note in the contents |
| `--ochre` | `#7d5a10` | warning colour, Flow Map testing group |
| `--tab` | `#c9b78f` | inactive ribbon tabs (ink on it is 7.99:1) |

Ruling P2 (final review): `--ink-faint` is `#685742`, not `#6b5a45`, because the first value was 4.41:1 on `--selected` (the active palette option).

Ruling P1 (made while planning): `--ochre` is `#7d5a10` everywhere in this document, because the first value `#8a6414` was 4.48:1 on `--page`. `--rule-control` and `--tab` are new: control borders must reach 3:1 and `--rule-strong` does not, and `--tab` is the inactive tab colour from the mockup.

These replace the graph-paper tokens (`--paper`, `--ink`, `--grid`, `--rule`, `--panel`, `--red`, `--blue`) and the old `--color-*` set in `App.css`. Old names may stay as aliases during the move, and are removed at the end.

Type:

- **IM Fell English** (regular and italic): the app name, note titles, section headings, the large red first letter, margin headings, plate titles.
- **EB Garamond** (400, 500, 600, italic 400): everything else in the interface and the note text.
- **IBM Plex Mono** (400, 500): tool inputs and outputs, code, keyboard hints. Courier New and bare `monospace` are replaced everywhere.

## How the pieces look (from the mockup)

- **Binding:** the whole app sits inside the oxblood binding with a narrow margin and a soft drop shadow; small screens drop the margin.
- **Contents (left column):** the leaf colour, the app name in Fell, italic red headings "Notes" and "Library", the current note on the selected tint.
- **Tabs:** open notes are ribbon bookmarks hanging from the top edge (red for the active one, tan for others).
- **Page:** a faint shadow at the spine edge. Note title large in Fell. In preview, the first paragraph gets a red drop cap; headings are red Fell.
- **Checkboxes:** red ticks; a ticked item's text is struck through in red.
- **Tool plates:** the tool block card is a framed plate (double hairline), plate title in Fell, inputs on `--field`, output in Plex Mono on a dark ink strip.
- **Margin (side pane):** Properties, Outline and Backlinks as margin notes: italic red headings, a hairline at the page edge.
- **Palette and dialogs:** a plate with a red rule; the selected row on `--selected`.
- **Library pages and full tool pages:** the same page, plate and type rules. A tool page is a page whose tool is a plate; the Flow Map's nodes and links use the same colours.

## Decided by the user

- The Vellum direction (A), as in the mockup.
- Approach 1: shared values first.
- **Light only.** The existing dark palette (`prefers-color-scheme: dark` and `:root[data-theme="dark"]` in `tokens.css`) is removed; everyone gets Vellum whatever their system setting. A dark Vellum ("by lamplight") is a later follow-up, cheap once everything uses the shared values. Record it in the follow-ups doc.

## Calls made while writing this up (the user can overturn any)

1. **Base type size.** Interface and note text in EB Garamond at 17 px base (it reads smaller than Plex Sans at the same size); nothing in Garamond below 15 px. Dense data (tables, parsed headers, hex dumps, lists of payloads) is set in IBM Plex Mono at 14 px, not Garamond.
2. **Who owns the plate frame.** The tool block card in a note (`ToolBlockCard`, `.rb-block`) gets the plate. A full-page tool gets it from the one container the shell renders tool tabs into, not from each tool's own stylesheet. The 40 tool stylesheets only swap values to the shared names; no per-tool markup change.
3. **Flow Map group colours** (each at least 3:1 on `--plate`, told apart by lightness as well as hue; the builder verifies with the contrast check below):
   recon `#2c4a8a` (lapis), enumeration `#2f6b5e` (verdigris), entry-point `#5a3d7a` (violet), testing `#7d5a10` (ochre), vulnerability `#a4481c` (madder), exploitation `#8e2219` (rubric), analysis `#5c4a36` (umber). These live as shared values, and `GROUP_ACCENT` in `src/pages/FlowMap.jsx` and the `#c0c0c0` fallbacks in `FlowMap.jsx` and `Tools.jsx` point at them.
4. **Status colours:** error `--rubric`, warning `--ochre` `#7d5a10`, success `--verdigris` `#2f6b5e`, info `--lapis`. Severity labels use the same four.
5. **Drop cap.** In the note preview only, and only when the note body's first element is a paragraph (`.rb-note__preview > p:first-child::first-letter`). Notes that start with a heading, list, code, tool block or image get none.
6. **Exported HTML stays neutral.** The Markdown Preview tool's generated document and anything downloaded keep a plain, readable style that works without the bundled fonts. Only the in-app preview is Vellum.
7. **Fonts.** Add `@fontsource/eb-garamond` and `@fontsource/im-fell-english` (Latin subset, only the weights listed above). Remove the IBM Plex Sans imports from `src/main.jsx` once nothing uses them.
8. **Binding and small screens.** The binding wraps the shell root (which every page renders inside). At the existing 699 px breakpoint the binding margin, shadow and spine shading go away and the page fills the screen. The height model and the internal scroll areas stay as they are; the binding is padding on the root, not a new scroll container.
9. **Forced colours.** In `forced-colors: active`, ribbons, plates and tabs fall back to plain system borders, so nothing relies on shadows or backgrounds alone. There is no print stylesheet today, and none is added.
10. **The finish line is checked by tests, not by eye alone:**
    - a test that fails on any raw colour value (hex, `rgb()`, `rgba()`, named colours other than `transparent`/`currentColor`) in `src/styles/**` and in inline styles in `src/pages`/`src/tools`, outside the one tokens file, with a short written allowlist (QR code black and white, the Color Converter's user-chosen colours, the exported Markdown document);
    - a test that computes contrast for every text/background pair the design uses (the tokens table plus the Flow Map and status colours) and fails under 4.5:1, or 3:1 for large text and non-text marks;
    - a browser check of each page group after it is moved.
11. (Done, now removed.) **Old variable names** (`--paper`, `--color-*` and the rest) may live on as aliases while the move is in progress, and are deleted in the last step.
12. **Later ruling P2: the plate lives in the shared CSS.** The full-page plate is the shared `.tool-page` class in `App.css`, which 38 of the 40 tools already use, instead of the container the shell renders tool tabs into (call 2). The result is the same with no markup change, except adding the class to the two tools that lack it.
13. **Later ruling P3: Flow Map groups are told apart by name.** Seven dark pigments that pass contrast cannot also differ clearly in lightness, so the group name is always shown as text and the colour is a second cue. This relaxes call 3's "told apart by lightness as well as hue".

## Left to the builder

- Grouping and order of the 42 stylesheets, provided every group is checked in the browser before it is called done.
- Exact spacing and type sizes, staying close to the mockup.
- How the drop cap is applied in preview (CSS `::first-letter` is the likely route).
- Whether old variable names live on as aliases mid-way.
