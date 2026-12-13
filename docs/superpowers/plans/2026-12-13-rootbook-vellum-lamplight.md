# Vellum by lamplight Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the dark "by lamplight" Vellum palette, following the system setting by default, with a Light / System / Lamplight switch saved in the browser.

**Architecture:** Every colour token in `src/styles/shell/tokens.css` becomes `light-dark(<light>, <dark>)`, with `color-scheme` on `:root` deciding which half applies. A small theme module sets `data-theme` on `<html>` to force a choice; a classic script in `<head>` applies the saved choice before first paint. Two new role tokens split "ink used as a background" into output strips and the active ribbon.

**Tech Stack:** React 19, Vite 8, Vitest 3 (jsdom), plain CSS custom properties, CodeMirror 6.

**Spec:** `docs/superpowers/specs/2026-12-13-rootbook-vellum-lamplight-design.md` (approved). Visual reference: `docs/superpowers/specs/assets/2026-12-13-lamplight-mockup.html`.

## Global Constraints

- Colours are defined only in `src/styles/shell/tokens.css`; the raw-colour guard and its `ALLOW` list keep working unchanged.
- The light column of the spec's table does not change; the light look of every page must be pixel-identical in colour after this work.
- Lamplight values exactly as the spec table, e.g. `--page: light-dark(#f3ead6, #1c1612)`, `--ink: light-dark(#2b2118, #ecdcb8)`, `--ink-faint: light-dark(#685742, #ad9874)`.
- New role tokens: `--output: light-dark(#2b2118, #100c09)`, `--output-ink: light-dark(#f3ead6, #ecdcb8)`, `--ribbon: #8e2219` (both modes), `--ribbon-ink: light-dark(#f3ead6, #ecdcb8)`.
- Every text/background pair in PAIRS passes in both palettes: 4.5:1 text, 3:1 large text and non-text marks.
- Page stylesheets may not contain `prefers-color-scheme: dark` or `data-theme="dark"` rules; only `tokens.css` may.
- CSP stays `script-src 'self'`: no inline scripts, no CSP edits.
- Storage key `rootbook.theme`; values `light`, `system`, `dark`; anything else means `system`. UI labels: "Light", "System", "Lamplight"; switch label "Reading light"; palette commands "Theme: Light", "Theme: System", "Theme: Lamplight" in group "Settings".
- QR codes and the Markdown Preview export keep their allowlisted colours.
- Budgets: startup ≤ 145 kB gzip (index + rolldown-runtime), NoteEditor ≤ 122 kB gzip.
- No theme-switch animation; `prefers-reduced-motion` and `forced-colors` keep working.

## Review Focus

1. **Browser without `light-dark()`** (older Safari/Firefox): custom properties holding an unsupported function become invalid, so the app would lose all colour. Expected: plain light Vellum. Pinned in Task 1 by an `@supports not` fallback block whose values the test checks equal the light half of every token.
2. **Storage unavailable or garbage** (private mode throwing on `localStorage`, a stale value like `"sepia"`): expected System, no crash, switch shows System. Pinned in Task 3.
3. **Choice changed in another open tab**: expected the other tab follows on the next `storage` event. Pinned in Task 3.
4. **Saved Lamplight on a light-mode computer at load**: expected no light flash; the head script sets `data-theme` before the module script runs. Pinned in Task 3 by an `index.html` order test and a `theme-init.js` key test.
5. **Ink-filled controls in lamplight** (pressed toggles, active pills, primary buttons, keyboard focus ring on them): expected cream fill, dark text, still-visible focus ring. Pinned in Task 2 by a pair test (`--page` on `--ink` in both palettes) and the existing dark-controls focus test, extended to both palettes.

---

### Task 1: Lamplight tokens and both-palette guards

**Files:**
- Modify: `src/styles/shell/tokens.css`
- Modify: `src/styles/vellum.test.js`

**Interfaces:**
- Produces: tokens `--output`, `--output-ink`, `--ribbon`, `--ribbon-ink`; every colour token resolvable in two modes; `:root { color-scheme: light dark }`, `:root[data-theme="light"] { color-scheme: light }`, `:root[data-theme="dark"] { color-scheme: dark }` in `tokens.css`.
- Produces (test helper, in `vellum.test.js`): `hexIn(name: string, mode: 'light' | 'dark') -> string` resolving `var()` aliases and `light-dark(a, b)`.

- [ ] **Step 1: Write the failing tests** in `vellum.test.js`:
  - Replace `VALUES` colour entries with `{ light, dark }` pairs from the spec table plus the four role tokens; `it('defines every Vellum value in both palettes')` asserts each colour token's text equals `light-dark(<light>, <dark>)` (or the plain value where light equals dark, e.g. `--ribbon`), aliases and type tokens unchanged.
  - `it.each(PAIRS x ['light','dark'])('%s on %s is at least %s:1 (%s)')` using `hexIn`. Add pairs `['--output-ink', '--output', 4.5]`, `['--ribbon-ink', '--ribbon', 4.5]`.
  - `it('sets color-scheme for system, light and dark')` asserts the three `color-scheme` rules above exist in `tokens.css`.
  - `it('falls back to light Vellum without light-dark()')` asserts `tokens.css` has an `@supports not (color: light-dark(#000, #fff))` block that defines every colour token, and each value equals that token's light half.
  - Rename `it('has no dark palette')` to `it('keeps dark rules in tokens.css only')`: same regexes, but skip `TOKENS`.
  - Fix the stale comment above `describe('selected surfaces')` (light faint on selected is 4.62:1 since the final review).
- [ ] **Step 2: Run** `npx vitest run src/styles/vellum.test.js`. Expected: FAIL (values, color-scheme, fallback).
- [ ] **Step 3: Implement** in `tokens.css`: each colour as `light-dark(light, dark)`; the four role tokens; the three `color-scheme` rules; the `@supports not` fallback block with plain light values. Update the header comment ("Light and lamplight; every colour in the app comes from here").
- [ ] **Step 4: Run** `npx vitest run src/styles/vellum.test.js` then `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(styles): lamplight values for every Vellum token`.

### Task 2: Output strips and the ribbon use their role tokens

**Files:**
- Modify: the stylesheets that set `background(-color): var(--ink)` (`git grep -nE "background(-color)?:\s*var\(--ink\)" src`), about 38 rules across `src/styles/app/App.css`, `src/styles/shell/shell.css` and `src/styles/pages/*.css`
- Modify: `src/styles/shell/shell.css` (active tab ribbon)
- Test: `src/styles/vellum.test.js`

**Interfaces:**
- Consumes: `--output`, `--output-ink`, `--ribbon`, `--ribbon-ink` from Task 1.

Sort each rule: **output strip** (tool output, code wells, dark result boxes: text the tool produced) → `background: var(--output); color: var(--output-ink);` plus, for lamplight's recessed look, `border: 1px solid var(--rule)` only where the light look already has a border or the border is invisible in light (`--rule` on `--page`/`--plate` is a hairline either way; if adding a border would change the light look, skip it). **Active fill** (pressed toggles, active pills, primary buttons, the Write/Read selected half) → unchanged `var(--ink)` / `var(--page)`. Anything that is neither may get a new role token under spec call 10; record it in the report.

- [ ] **Step 1: Write the failing tests:**
  - `it('tool output strips use the output role')`: for the selectors the implementer lists in a `OUTPUT_SELECTORS` array in the test (filled while sorting), each rule sets `var(--output)` and not `var(--ink)` as background.
  - `it('the active tab is a ribbon')`: the active `.rb-tabs__tab` rule in `shell.css` uses `var(--ribbon)` and `var(--ribbon-ink)`.
  - Extend `it('shell keeps focus visible on dark controls')` so the ring colour it asserts passes 3:1 on `--ink` in both palettes (use `hexIn`).
- [ ] **Step 2: Run** `npx vitest run src/styles/vellum.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the sorting above and the ribbon change.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Browser check (controller):** light mode unchanged on: a note in Read with a tool block, Base64 page, JSON formatter output, SQLi generator, Tools page, Flow Map story.
- [ ] **Step 6: Commit** `feat(styles): output strips and ribbon get their own roles`.

### Task 3: The theme switch

**Files:**
- Create: `src/shell/theme.js`, `src/shell/theme.test.js`
- Create: `src/shell/ThemeSwitch.jsx`, `src/shell/ThemeSwitch.test.jsx`
- Create: `public/theme-init.js`
- Modify: `index.html` (one `<script src="/theme-init.js"></script>` in `<head>`)
- Modify: `src/shell/palette.js`, `src/shell/palette.test.js`, `src/shell/Shell.jsx`, `src/styles/shell/shell.css`
- Modify: `src/main.jsx` (call `applyTheme(readTheme())` before render, as a backstop)

**Interfaces:**
- Produces in `src/shell/theme.js`:
  - `export const THEME_KEY = 'rootbook.theme'`
  - `export const THEMES = ['light', 'system', 'dark']`
  - `export const THEME_LABELS = { light: 'Light', system: 'System', dark: 'Lamplight' }`
  - `readTheme() -> 'light' | 'system' | 'dark'` (via `readLocalValue`; unknown → `'system'`)
  - `applyTheme(choice, root = document.documentElement) -> void` (`light`/`dark` set `data-theme`; `system` removes it)
  - `setTheme(choice) -> void` (validates, writes via `writeLocalValue`, applies, dispatches `window` event `rootbook:theme`)
  - `useTheme() -> [choice, setTheme]` (React hook; updates on `rootbook:theme` and on `storage` events for `THEME_KEY`)
- Produces: palette command `{ id: 'theme:<choice>', label: 'Theme: <Label>', group: 'Settings', run: { type: 'theme', theme: '<choice>' } }` for each of `THEMES`; Shell runs `setTheme(run.theme)` for `run.type === 'theme'`.
- Produces: `<ThemeSwitch />` with a visible label "Reading light" and three buttons with `aria-pressed`, inside `role="group"` `aria-label="Reading light"`, class `rb-theme-switch`, rendered in the left nav directly above `.rb-left__storage`.

- [ ] **Step 1: Write the failing tests:**
  - `theme.test.js`: `readTheme` returns `'system'` for missing, `'sepia'`, and when `localStorage.getItem` throws; `applyTheme('dark')` sets `data-theme="dark"`, `applyTheme('system')` removes it; `setTheme('light')` stores `'light'` and fires `rootbook:theme`; `setTheme('sepia')` stores nothing.
  - `theme.test.js`: `it('theme-init.js uses the same key and values')` reads `public/theme-init.js` and asserts it contains `'rootbook.theme'`, `'light'` and `'dark'`.
  - `theme.test.js`: `it('index.html applies the saved theme before the app script')`: a non-module `<script src="/theme-init.js">` appears in `<head>`, before the `type="module"` script, and no inline script exists.
  - `ThemeSwitch.test.jsx`: renders "Reading light" and three buttons; the current choice has `aria-pressed="true"`; clicking "Lamplight" sets `document.documentElement.dataset.theme === 'dark'`; a `storage` event with `key: 'rootbook.theme', newValue: 'light'` updates the pressed button.
  - `palette.test.js`: `buildCommands` includes the three Settings commands with the exact labels.
- [ ] **Step 2: Run** `npx vitest run src/shell/theme.test.js src/shell/ThemeSwitch.test.jsx src/shell/palette.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `theme.js`, `ThemeSwitch.jsx`, `public/theme-init.js` (classic script, a `try` around `localStorage`, sets `document.documentElement.dataset.theme` only for `light`/`dark`), the `index.html` tag, palette commands, the Shell `run.type === 'theme'` branch, the `main.jsx` backstop, and `.rb-theme-switch` styles in `shell.css` matching the mockup (italic label in `--ink-faint`, a bordered segmented control with `--rule-control` border, pressed button `--ink` fill with `--page` text, 15px).
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build`. Expected: PASS; budgets hold.
- [ ] **Step 5: Commit** `feat(shell): Light, System and Lamplight switch`.

### Task 4: Lamplight pass, editor and docs

**Files:**
- Modify (only if the browser pass shows a need): `src/editor/NoteEditor.jsx` (CodeMirror `dark` flag through a compartment), token percentages in `shell.css` shadows (through tokens only)
- Modify: `README.md`, `docs/superpowers/plans/2026-12-08-rootbook-phase-0-followups.md`, the spec's Status line

- [ ] **Step 1: Browser pass in lamplight (controller)** at desktop and 375px, comparing with the mockup: contents column and switch, tabs and ribbon, a note in Write and Read (drop cap, ticks, links, selection, cursor, gutter), the palette, the side margin, Tools, Flow Map (overview, a story, node states), Agent skills, Lab Notes, About, and five tools (Base64, JSON Formatter with output, SQLi generator with a selected payload, Diff Viewer, Color Converter). Then System mode with the OS/emulated scheme set to dark and to light. List anything light or unreadable.
- [ ] **Step 2: Fix** each listed item through token values or the CodeMirror `dark` flag only (no per-page dark rules). The optional page glow (spec call 4) may be added here, as a token-based `color-mix` of `--ochre` at most 7%, off in `forced-colors`. If the CodeMirror flag is needed, add `it('editor theme follows the active theme')` to `NoteEditor.test.jsx` asserting the compartment reconfigures on `rootbook:theme`, and keep NoteEditor ≤ 122 kB.
- [ ] **Step 3: Docs:** README gets one line on the Reading light switch; the follow-ups doc replaces "Dark Vellum ('by lamplight') is not built…" with a line saying it shipped and that browsers without `light-dark()` get light Vellum; the spec Status says implemented.
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build`; record sizes.
- [ ] **Step 5: Commit** `feat(styles): lamplight pass and docs`.
