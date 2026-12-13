# Rootbook Vellum Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every Rootbook page and tool one look, Vellum (a light book or grimoire), built on one shared set of design values.

**Architecture:**
- **Shared values:** `src/styles/shell/tokens.css` becomes the single home of every colour, font and type size.
- **Tests set the finish line:** one test fails on any raw colour outside the tokens file; another fails on any text/background pair below its contrast floor. The raw-colour test carries a `PENDING` list of files not yet moved, and each task empties part of it.
- **Order:** tokens and tests first, then the shell, then the shared legacy CSS, then the pages and tools in groups. A last task removes the old names.

**Tech Stack:** React 19, Vite 8, Vitest 3 (jsdom), plain CSS per page, CodeMirror 6 theme in JS, `@fontsource` fonts.

**Spec:** `docs/superpowers/specs/2026-12-13-rootbook-vellum-redesign-design.md`. The mockup is artboard "A. Vellum" at https://claude.ai/artifact/1P8X52BLMhdRhu1BP7PJ29.

## Global Constraints

### Values and type

- **Token names and values are exactly the spec's table,** with three changes made while planning (Ruling P1):
  - `--ochre: #7d5a10`, because the spec's `#8a6414` is 4.48:1 on `--page`;
  - a new `--rule-control: #857150` for the borders of inputs, selects and buttons, because `--rule-strong` is under 3:1;
  - a new `--tab: #c9b78f` for inactive ribbon tabs (ink on it is 7.99:1).
- **Flow Map group values:**
  - `--flow-recon: #2c4a8a`
  - `--flow-enumeration: #2f6b5e`
  - `--flow-entry-point: #5a3d7a`
  - `--flow-testing: #7d5a10`
  - `--flow-vulnerability: #a4481c`
  - `--flow-exploitation: #8e2219`
  - `--flow-analysis: #5c4a36`
- **Status values:**
  - `--error: var(--rubric)`
  - `--warning: var(--ochre)`
  - `--success: var(--verdigris)`, where `--verdigris: #2f6b5e`
  - `--info: var(--lapis)`
- **Fonts:**
  - `--font-display: 'IM Fell English', 'EB Garamond', Georgia, serif`
  - `--font-body: 'EB Garamond', Georgia, serif`
  - `--font-mono: 'IBM Plex Mono', ui-monospace, monospace`
- **Type sizes:**
  - `--text-base: 17px`
  - `--text-small: 15px` (the floor for Garamond)
  - `--text-mono: 14px`
- **No other font sizes in Garamond below 15 px.** Dense data (tables, parsed headers, hex, payload lists) uses `--font-mono` at `--text-mono`.

### Colour rules

- **Light only.** No `prefers-color-scheme: dark` or `data-theme="dark"` rules anywhere in `src/styles`.
- **No raw colours outside `tokens.css`:** no hex, `rgb()`, `rgba()`, `hsl()`, `hsla()`, and no named colours other than `transparent` and `currentColor`.
- **Translucency comes from the tokens,** written as `color-mix(in srgb, var(--x) N%, transparent)`.
- **JSX allowlist.** Raw colours are allowed in JSX only in the files listed in `ALLOW` in `src/styles/vellum.test.js`, each with its reason:
  - QR code black and white;
  - the Color Converter's user and sample colours;
  - the Markdown Preview tool's exported document;
  - sample text a tool shows as input, only if it is sample data.

### Behaviour and limits

- **No behaviour change.** Do not change tool logic, adapters, `src/utils`, or any tool's markup, except a class name where a style cannot otherwise be reached.
- **Bundle budgets** (gzip, from `npm run build`):
  - startup (`index-*.js` plus `rolldown-runtime`) at most 145 kB;
  - `NoteEditor-*.js` at most 122 kB.
- **Fonts are bundled** through `@fontsource` (CSP `font-src 'self' data:`). Use the Latin subset and only these weights:
  - EB Garamond 400, 500, 600 and italic 400;
  - IM Fell English 400 and italic 400;
  - IBM Plex Mono 400 and 500.
- **Keyboard focus stays visible:** one global `:focus-visible` rule uses `var(--lapis)`, and no page removes outlines without a replacement.
- **Motion:** any new motion respects `prefers-reduced-motion`. Remove the legacy `fadeIn` entrance animations from tool pages; they are not part of Vellum.

### Process

- **Every task** ends with `npm test`, `npm run lint` and `npm run build` passing.
- **Browser check:** every task that moves styles ends with a check in the dev server (`.claude/launch.json` config "rootbook-dev", port 5173), at desktop width and at 375 px, of each page it touched.

## Review Focus

1. **Readable text on every tinted surface.** Text on the selected note, hover tints, inactive tabs, plates and fields meets its contrast floor. Pinned by the contrast pairs in Task 1.
2. **Phones.** At 375 px wide, no page scrolls sideways and the binding margin is gone. Pinned by the 375 px browser check in each task, and by a test in Task 2 that `shell.css` drops the binding inside `@media (max-width: 699px)`.
3. **Long output.** Long payloads, hashes and tool output wrap or scroll inside their plate, as before, and never spill out of it. Pinned by a browser check with a long input in Tasks 3, 6, 7 and 8.
4. **High-contrast mode.** With `forced-colors: active`, the active tab and plates are still told apart. Pinned by a Task 2 test that `shell.css` has a `@media (forced-colors: active)` block that sets borders on `.rb-tabs__tab` and `.rb-block`.
5. **Keyboard.** Every control shows a focus ring. Pinned by a Task 2 test that `shell.css` has a `:focus-visible` rule using `var(--lapis)`, and by tabbing through each touched page in the browser checks.

---

### Task 1: Vellum values, fonts and the guard tests

**Files:**
- Modify: `src/styles/shell/tokens.css`: rewrite it with every value in Global Constraints and the spec's table. Delete the dark blocks.
  - Keep the old names as aliases: `--paper: var(--page)`, `--grid: var(--leaf)`, `--panel: var(--plate)`, `--red: var(--rubric)`, `--blue: var(--lapis)`.
  - `--ink` and `--rule` keep their names with the new values.
- Modify: `src/main.jsx`: add the Latin-subset imports for EB Garamond and IM Fell English, with the weights in Global Constraints. Keep the IBM Plex Sans imports for now; Task 9 removes them.
- Modify: `package.json`: add `@fontsource/eb-garamond` and `@fontsource/im-fell-english`.
- Create: `src/styles/contrast.js`, `src/styles/rawColours.js`
- Test: `src/styles/contrast.test.js`, `src/styles/rawColours.test.js`, `src/styles/vellum.test.js`

**Interfaces:**
- Produces:
  - `contrastRatio(fg: string, bg: string): number` takes 6-digit hex values and uses WCAG relative luminance.
  - `rawColoursIn(css: string): string[]` returns each raw colour found in declaration values, ignoring comments.
  - `rawColoursInJs(source: string): string[]` returns hex and `rgb/rgba/hsl/hsla(` matches inside string or template literals.
  - `vellum.test.js` exports nothing. Its `PENDING` (a `Set` of repo-relative paths) and `ALLOW` (`{ path: reason }`) are the lists later tasks edit.

- [ ] **Step 1: Write the failing tests**

`contrast.test.js`:
```js
expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
expect(contrastRatio('#2b2118', '#f3ead6')).toBeCloseTo(13.16, 1)
expect(contrastRatio('#f3ead6', '#2b2118')).toBeCloseTo(13.16, 1)
```

`rawColours.test.js`:
```js
expect(rawColoursIn('a{color:#fff}')).toEqual(['#fff'])
expect(rawColoursIn('a{color:var(--ink)}')).toEqual([])
expect(rawColoursIn('a{box-shadow:0 1px 2px rgba(0,0,0,.2)}')).toEqual(['rgba('])
expect(rawColoursIn('a{background:white}')).toEqual(['white'])
expect(rawColoursIn('a{color:transparent;border-color:currentColor}')).toEqual([])
expect(rawColoursIn('/* #fff */ a{}')).toEqual([])
expect(rawColoursIn('a{background:color-mix(in srgb, var(--ink) 20%, transparent)}')).toEqual([])
expect(rawColoursIn('.white-box{color:var(--ink)}')).toEqual([])
expect(rawColoursInJs("const s = { color: '#c0c0c0' }")).toEqual(['#c0c0c0'])
expect(rawColoursInJs('const x = 1 // #fff')).toEqual([])
```

`vellum.test.js` (reads files with `node:fs`; paths are relative to the repo root):
- **`it('defines every Vellum value')`:** parses `tokens.css` and checks each name/value pair. That is the spec table with Ruling P1 applied, plus the Flow Map, status, font and size values from Global Constraints.
- **`it('has no dark palette')`:** checks that no file under `src/styles` outside `PENDING` contains `prefers-color-scheme: dark` or `data-theme="dark"`. So each task also deletes any dark rules in the files it moves.
- **`it.each(PAIRS)('%s on %s is at least %s:1')`:** resolves token names to hex from `tokens.css`. Floor 4.5:
  - `--ink`, `--ink-soft`, `--ink-faint`, `--rubric` and `--lapis` on each of `--page`, `--leaf`, `--plate` and `--field`;
  - `--ink` and `--ink-soft` on `--selected`;
  - `--ink` on `--tab`;
  - `--page` on `--ink`;
  - `--page` on `--rubric`;
  - `--error`, `--warning`, `--success` and `--info` on `--page`, `--leaf` and `--plate`.

  Floor 3:
  - each `--flow-*` on `--plate` and `--page`;
  - `--rule-control` on `--page`, `--leaf`, `--plate`, `--field` and `--selected`.
- **`it('has no raw colours outside tokens.css')`:** scans every `.css` under `src/styles`, except `shell/tokens.css`, with `rawColoursIn`. It also scans every non-test `.jsx` and `.js` in `src/pages` and `src/tools` with `rawColoursInJs`. It fails listing `file: values` for every file that has raw colours and is neither in `PENDING` nor a key of `ALLOW`.
- **`it('PENDING holds only files that still need moving')`:** fails for a `PENDING` path that does not exist or has no raw colours left.
- **`it('loads the Vellum fonts')`:** `src/main.jsx` imports from `@fontsource/eb-garamond` and `@fontsource/im-fell-english`.

Start `PENDING` with exactly the paths the scan finds today:
- the stylesheets that have raw colours (about 40; a page stylesheet with none is not listed);
- `src/pages/FlowMap.jsx`, `src/pages/Tools.jsx`, `src/tools/PasswordGenerator.jsx`, `src/tools/ColorConverter.jsx`, `src/tools/CSSBeautifier.jsx`, `src/tools/MarkdownPreview.jsx` and `src/tools/QRCodeGenerator.jsx`.

`ALLOW` starts empty.

- [ ] **Step 2: Run them and check they fail.**

Run: `npx vitest run src/styles`
Expected: FAIL. The two helpers do not exist, and the token values and font imports are missing.

- [ ] **Step 3: Implement the helpers, the new `tokens.css`, the font packages and imports.**

Run `npm install -D` or `npm install` (whichever the project uses for `@fontsource/ibm-plex-mono`) for the two packages. Confirm the Latin-subset CSS files exist in the installed packages before importing them.

- [ ] **Step 4: Run the tests and check they pass.**

Run: `npx vitest run src/styles`, then `npm test`, `npm run lint` and `npm run build`.
Expected: all pass. Startup and NoteEditor are within budget.

- [ ] **Step 5: Commit.** Message: `feat(styles): Vellum design values, fonts and colour guard tests`.

### Task 2: The shell in Vellum

**Files:**
- Modify: `src/styles/shell/shell.css` and remove it from `PENDING`.
- Modify: `src/editor/NoteEditor.jsx`, the CodeMirror theme object only.
- Modify: `src/shell/Shell.jsx`, only if the root needs a class for the binding.
- Test: `src/styles/vellum.test.js` (new shell cases)

**Interfaces:**
- Consumes: the Task 1 token names.
- Produces:
  - **Plate classes for legacy pages:** `.rb-legacy` stays the container for library and tool pages. Task 3 styles `.tool-page` inside it as a plate.
  - **Body and focus:** the base `body` font is `var(--font-body)` at `var(--text-base)`, and the global `:focus-visible` rule is set in `shell.css`.

What to build (the mockup's Vellum artboard is the reference):
- **Binding:**
  - the shell root sits inside the `--binding` frame, with an 18 px margin and a shadow made with `--binding-deep`;
  - inside `@media (max-width: 699px)`, the margin, shadow and spine shading are removed;
  - the height model and the scroll areas do not change.
- **Contents column:**
  - `--leaf` background, the app name in `--font-display`;
  - "Notes" and "Library" headings in italic `--rubric`;
  - the current note on `--selected`.
- **Tabs** (`.rb-tabs__tab`):
  - ribbon bookmarks: a `clip-path` notch at the bottom;
  - the active tab is `--rubric` with `--page` text;
  - other tabs are `--tab` with `--ink` text.
- **Page:**
  - `--page` with spine shading on the left edge, a `linear-gradient` from `color-mix(in srgb, var(--binding) 16%, transparent)` to transparent over 26 px;
  - the note title in `--font-display`.
- **Preview** (`.rb-note__preview`):
  - headings in `--font-display` `--rubric`;
  - `.rb-note__preview > p:first-child::first-letter` is a drop cap: `--font-display`, `--rubric`, three lines tall;
  - links in `--lapis`;
  - task checkboxes with `accent-color: var(--rubric)`.
- **Editor theme:**
  - text `--ink` on `--page`;
  - caret and focus `--lapis`;
  - `.rb-task` with `accent-color: var(--rubric)`;
  - code and tool fences in `--font-mono`.
- **Tool block card** (`.rb-block`), the plate:
  - background `--plate`;
  - a double hairline, `1px solid var(--rule-strong)` plus `outline: 1px solid var(--rule-strong); outline-offset: 3px`;
  - the title in `--font-display`;
  - fields on `--field` with `--rule-control` borders;
  - output in `--font-mono` on an `--ink` strip with `--page` text.
- **Side pane:** margin notes, with italic `--rubric` headings in `--font-display`, a hairline at the page edge, and `--ink-soft` text.
- **Command palette and dialogs:** `--plate` with a `--rubric` top rule. The selected row is on `--selected`.
- **Forced colours and focus:**
  - `@media (forced-colors: active)` gives `.rb-tabs__tab`, `.rb-tabs__tab[aria-selected="true"]` and `.rb-block` a `1px solid CanvasText` border; the active tab also gets `2px`;
  - `:focus-visible { outline: 2px solid var(--lapis); outline-offset: 2px }`.

- [ ] **Step 1: Write the failing tests.** Add these to `vellum.test.js`:
  - `it('shell drops the binding on phones')`: `shell.css` has a `@media (max-width: 699px)` block that sets the binding margin to `0`.
  - `it('shell keeps tabs and plates visible in forced colours')`: the `forced-colors: active` block mentions `.rb-tabs__tab` and `.rb-block` with `border`.
  - `it('shell has a lapis focus ring')`: matches `/:focus-visible\s*\{[^}]*var\(--lapis\)/`.
  - `it('preview drop cap only on a leading paragraph')`: `shell.css` contains `.rb-note__preview > p:first-child::first-letter`.

  Also remove `src/styles/shell/shell.css` from `PENDING`.
- [ ] **Step 2: Run them.** Run: `npx vitest run src/styles/vellum.test.js`
  Expected: FAIL, both on the new cases and on raw colours in `shell.css`.
- [ ] **Step 3: Restyle `shell.css` and the editor theme as listed.**
- [ ] **Step 4: Run the tests.** Run: `npm test`, `npm run lint`, `npm run build`. Expected: all pass.
- [ ] **Step 5: Browser check.** At desktop width and at 375 px:
  - open a note, toggle Preview, and tick a checkbox;
  - open the palette with Ctrl+K;
  - Tab through the contents, tabs, editor and side pane, and confirm every focus ring is visible.
- [ ] **Step 6: Commit.** Message: `feat(shell): Vellum shell, editor, plates and margin notes`.

### Task 3: Shared legacy styles (`App.css`)

**Files:**
- Modify: `src/styles/app/App.css` and remove it from `PENDING`.
- Test: `src/styles/vellum.test.js` (`PENDING` edit only)

**Interfaces:**
- Consumes: the Task 1 tokens and the Task 2 base `body` rule.
- Produces: `.tool-page` is the full-page plate, the same look as `.rb-block` (Ruling P2). The shared classes the tools use become Vellum:
  - `.tool-header`, `.info-box`, `.textarea`, `.textarea-group`, `.toggle-btn`, `.tool-card`, `.markdown-preview-box`, `.tool-context-*`, `.nav*`, `.divider`, `.slider` and the rest.

Steps:
- **Values:**
  - replace the `--color-*` definitions in `App.css`'s `:root` with aliases to the Vellum tokens, so the 2 files that use them keep working until Task 9;
  - map every raw colour to the nearest token by role: text to `--ink`, `--ink-soft` or `--ink-faint`; surfaces to `--page`, `--plate` or `--field`; borders to `--rule`, `--rule-strong` or `--rule-control`; accents to `--rubric` or `--lapis`; status colours to `--error`, `--warning`, `--success` or `--info`;
  - change every `Courier New` and bare `monospace` font to `var(--font-mono)`;
  - large radii (14–20 px) become 2–4 px.
- **Remove decoration:**
  - delete the `fadeIn` entrance animation and its uses;
  - delete the silver gradient `::before`/`::after` decoration on `.tool-page`.
- [ ] **Step 1:** Remove `App.css` from `PENDING`. Run `npx vitest run src/styles/vellum.test.js`. Expected: FAIL, listing `App.css`.
- [ ] **Step 2:** Restyle `App.css` as above.
- [ ] **Step 3:** Run `npm test`, `npm run lint`, `npm run build`. Expected: all pass.
- [ ] **Step 4: Browser check** at both widths:
  - open three tools as pages (Base64, Hash Generator, Regex Tester), with a 2,000-character input in one;
  - open the same three as tool blocks in a note;
  - check that the full page and the block read as the same plate, and that the long output stays inside it.
- [ ] **Step 5: Commit.** Message: `feat(styles): Vellum shared tool and page styles`.

### Task 4: Library pages

**Files:**
- Modify: `src/styles/pages/Tools.css`, `Skills.css`, `ToolGuides.css`, `About.css`, `LabNotes.css`, and `src/pages/Tools.jsx` (inline `#c0c0c0` fallback becomes `var(--rule-strong)`). Remove each from `PENDING`.

Steps:
- [ ] **Step 1:** Remove the six paths from `PENDING`, run the guard and see it fail.
- [ ] **Step 2:** Move the values by role, as in Task 3. Headings use `--font-display`. Cards become plates, with the double hairline only on the main content block of a page and single hairlines on lists of cards, so pages are not a grid of framed boxes.
- [ ] **Step 3:** Run `npm test`, `npm run lint`, `npm run build`.
- [ ] **Step 4: Browser check** of Tools, Pentesting tools, Agent skills, Lab Notes (classic) and About, at both widths.
- [ ] **Step 5: Commit.** Message: `feat(styles): Vellum library pages`.

### Task 5: Flow Map

**Files:**
- Modify: `src/styles/pages/FlowMap.css` and `src/pages/FlowMap.jsx`. Remove both from `PENDING`.
- Test: `src/pages/FlowMap.test.jsx`

**Interfaces:**
- Consumes: the `--flow-*` tokens.
- Produces: `GROUP_ACCENT` values are CSS variable references, for example `recon: 'var(--flow-recon)'`. The fallback is `'var(--flow-analysis)'`. They reach CSS through the existing `--flow-accent` inline style, so no other code changes.

- [ ] **Step 1: Write the failing test.** In `FlowMap.test.jsx`, `it('colours a flow by its group token')`: render the map and pick a recon flow; its element's `style` has `--flow-accent: var(--flow-recon)`. Remove both paths from `PENDING`.
- [ ] **Step 2:** Run `npx vitest run src/pages/FlowMap.test.jsx src/styles/vellum.test.js`. Expected: FAIL.
- [ ] **Step 3:** Update `GROUP_ACCENT` and restyle `FlowMap.css` by role. Graph lines and node borders use `--rule-strong` or the flow accent. The group's name stays shown as text wherever its colour is used (Ruling P3).
- [ ] **Step 4:** Run `npm test`, `npm run lint`, `npm run build`.
- [ ] **Step 5: Browser check** at both widths: the map, a flow's stages, the story view, and search.
- [ ] **Step 6: Commit.** Message: `feat(flowmap): Vellum Flow Map with pigment group colours`.

### Task 6: Payload generators

**Files:**
- Modify, and remove from `PENDING`, these files in `src/styles/pages/`:
  - `CommandInjectionGenerator.css`, `GraphQLInjectionGenerator.css`, `HTTPParameterPollutionGenerator.css`, `LDAPInjectionGenerator.css`
  - `NoSQLInjectionGenerator.css`, `PathTraversalGenerator.css`, `ReverseShellGenerator.css`, `SSRFGenerator.css`
  - `SQLInjectionGenerator.css`, `SSTIGenerator.css`, `XSSGenerator.css`, `XXEGenerator.css`, `CSPGenerator.css`

Notes:
- `GraphQLInjectionGenerator.jsx` and `SQLInjectionGenerator.jsx` do not use `.tool-page`. Give their root element the `tool-page` class (a class-only markup change, allowed by Global Constraints).
- Payload lists use `--font-mono` at `--text-mono`. Severity and risk labels use the status tokens.

- [ ] **Step 1:** Remove the paths from `PENDING`, run the guard and see it fail.
- [ ] **Step 2:** Move the values by role.
- [ ] **Step 3:** Run `npm test`, `npm run lint`, `npm run build`.
- [ ] **Step 4: Browser check:**
  - at both widths, open each generator as a page;
  - for the longest one (SSTI), generate the full list, check that it scrolls inside the plate, and copy one payload.
- [ ] **Step 5: Commit.** Message: `feat(tools): Vellum payload generators`.

### Task 7: Converters and encoders

**Files:**
- Modify, and remove from `PENDING`, these files in `src/styles/pages/`:
  - `ColorConverter.css`, `CronParser.css`, `CSSBeautifier.css`, `CSVFormatter.css`
  - `HTMLEncoder.css`, `JSONFormatter.css`, `NumberBaseConverter.css`, `SQLFormatter.css`
  - `TimestampConverter.css`, `XMLFormatter.css`, `YAMLFormatter.css`

  Also `src/tools/ColorConverter.jsx` and `src/tools/CSSBeautifier.jsx`.

JSX:
- **Allowed data:** colours in these JSX files that are the user's own values or sample input go in `ALLOW` with that reason, for example `'src/tools/ColorConverter.jsx': 'user-chosen and sample colours are data'`.
- **Styling colours** in these files move to tokens.

- [ ] **Step 1:** Remove the paths from `PENDING`, run the guard and see it fail.
- [ ] **Step 2:** Move the values. Add the `ALLOW` entries for data colours only.
- [ ] **Step 3:** Run `npm test`, `npm run lint`, `npm run build`.
- [ ] **Step 4: Browser check** of each tool as a page at both widths. Paste a 2,000-line JSON into the JSON formatter and check that the output scrolls inside the plate.
- [ ] **Step 5: Commit.** Message: `feat(tools): Vellum converters and formatters`.

### Task 8: Analysers, generators and the rest

**Files:**
- Modify, and remove from `PENDING`, these files in `src/styles/pages/`:
  - `CORSAnalyzer.css`, `DiffViewer.css`, `HTTPHeadersParser.css`, `JWTDebugger.css`, `JWTEncoder.css`
  - `MarkdownPreview.css`, `PasswordGenerator.css`, `QRCodeGenerator.css`, `RegexTester.css`
  - `SubnetCalculator.css`, `UUIDGenerator.css`

  Also `src/tools/PasswordGenerator.jsx`, `src/tools/MarkdownPreview.jsx` and `src/tools/QRCodeGenerator.jsx`.

Notes:
- **Diff Viewer:** added and removed lines use `--success` and `--error`, as text colour plus a `color-mix` tint at 12% at most. Removed lines also keep their `-` marker.
- **Password strength:** the meter uses `--error`, `--warning` and `--success`.
- **QR code:** the code's `#000000`/`#ffffff` go in `ALLOW` (`'QR codes must be true black on white to scan'`).
- **Markdown Preview:** the tool's exported document style goes in `ALLOW` (`'exported document stays neutral and works outside the app'`). Its in-app preview uses tokens.
- **Regex Tester:** match highlights use `color-mix(in srgb, var(--lapis) 18%, transparent)`, with the text kept in `--ink`.

- [ ] **Step 1:** Remove the paths from `PENDING`, run the guard and see it fail.
- [ ] **Step 2:** Move the values and add the two `ALLOW` entries.
- [ ] **Step 3:** Run `npm test`, `npm run lint`, `npm run build`.
- [ ] **Step 4: Browser check** at both widths:
  - Diff Viewer with a 200-line diff;
  - Regex Tester with many matches;
  - QR code generation, checking the code is still black on white;
  - Markdown Preview's export, checking the file has no Vellum fonts;
  - every other tool in this group opened once.
- [ ] **Step 5: Commit.** Message: `feat(tools): Vellum analysers and generators`.

### Task 9: Remove the old names; docs

**Files:**
- Modify: `src/styles/shell/tokens.css`, removing the `--paper`, `--grid`, `--panel`, `--red` and `--blue` aliases.
- Modify: `src/styles/app/App.css`, removing the `--color-*` aliases.
- Modify: every file that still uses those names (`git grep -nE "var\(--(paper|grid|panel|red|blue|color-)"`), so each uses the Vellum name.
- Modify: `src/main.jsx`, removing the IBM Plex Sans imports, and `package.json`, removing `@fontsource/ibm-plex-sans` if nothing else imports it.
- Modify: `README.md` (the look line), `docs/adr/0001-workbook-redesign.md`, `docs/superpowers/plans/2026-12-08-rootbook-phase-0-followups.md`.
- Modify: the spec's tokens table, to record Ruling P1's values.
- Test: `src/styles/vellum.test.js`

Docs:
- **ADR:** add a note that the graph-paper look is replaced by Vellum, with a pointer to the spec.
- **Follow-ups doc:** add a `## Vellum redesign follow-ups` section with "Dark Vellum ('by lamplight') is not built; the app is light only".

- [ ] **Step 1: Write the failing tests:**
  - `it('PENDING is empty')`: `expect([...PENDING]).toEqual([])`.
  - `it('uses no retired variable names')`: no file under `src` matches `var\(--(paper|grid|panel|red|blue|color-[a-z-]+)\)`.
  - `it('no longer loads IBM Plex Sans')`: `src/main.jsx` does not import `@fontsource/ibm-plex-sans`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Make the changes listed above.
- [ ] **Step 4:** Run `npm test`, `npm run lint`, `npm run build`, and record the sizes.
- [ ] **Step 5: Browser sweep** at desktop width: every library page once, five tools, a note in Write and Read, and the palette.
- [ ] **Step 6: Commit.** Message: `refactor(styles): retire old colour names; docs for Vellum`.

Every task: a listed file that is not in `PENDING` (it had no raw colours) is still moved to the Vellum fonts and values; just skip its `PENDING` edit.

## Rulings made while planning

- **P1, two colours darkened and two added.** Compared with the spec table:
  - **`--ochre` darkened to `#7d5a10`:** at `#8a6414` it was 4.48:1 on the page;
  - **new `--rule-control: #857150`:** control borders must reach 3:1, and the mockup's `#b9a882` is 1.95:1;
  - **new `--tab: #c9b78f`:** the inactive tab colour from the mockup.

  The spec table is updated in Task 9.
- **P2, the plate lives in the shared CSS.** The full-page plate is the shared `.tool-page` class in `App.css`, which 38 of 40 tools already use. The spec said "the container the shell renders tool tabs into". This gives the same result with no markup change, except adding the class to the two tools that lack it.
- **P3, Flow Map groups are told apart by name.** Seven dark pigments that pass contrast cannot also differ clearly in lightness, so the group name is always shown as text and the colour is a second cue. This relaxes the spec's "told apart by lightness as well as hue".
