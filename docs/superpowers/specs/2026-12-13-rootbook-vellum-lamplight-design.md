# Rootbook Vellum by lamplight (dark variant)

Status: approved by the user, 2026-12-13; implemented on branch rootbook-lamplight.
Mockup: https://claude.ai/artifact/1P8X52BLMhdRhu1BP7PJ29, board "A2. Vellum by lamplight". The mockup is the reference for the look; this document is the reference for scope and rules.
Builds on: `docs/superpowers/specs/2026-12-13-rootbook-vellum-redesign-design.md` (the light Vellum spec, now on main).

## Intent

Light Vellum shipped as light only, with a dark version ("by lamplight") left as a follow-up. The user wants it now: the same book read at night. Same type, binding, ribbons, plates and rubrication; dark warm pages and candle-coloured ink instead of parchment and brown ink.

The user wants both: Rootbook follows the computer's light/dark setting by default, and a switch in the app can force Light or Lamplight.

## Goals

1. A full dark palette for every Vellum design value, so every page, tool, the editor, the palette and dialogs work in lamplight with no per-page dark rules.
2. Rootbook follows the operating system's `prefers-color-scheme` when the user has not chosen.
3. A three-way switch, **Light / System / Lamplight**, saved in this browser, available from the contents column and from the command palette.
4. The same guarantees as light Vellum, checked by tests, in both palettes: no raw colours outside the tokens file, every text/background pair the design uses at 4.5:1 or more (3:1 for large text and non-text marks).

## Non-goals

- No change to how any tool works.
- No new look: lamplight is the same design in different colours, not a new layout or new ornaments.
- No per-note or per-vault theme. The choice is per browser.
- No sync of the choice across devices (there is no account sync yet).

## Anti-goals

- **Half-dark:** any page, tool, dialog or editor part left light (or with light-only colours that become unreadable) in lamplight.
- **Pure black and pure white:** lamplight is warm dark brown and cream, not #000 on #fff.
- **Contrast regressions** in either palette.
- **A flash of the wrong theme** when the app loads with a saved choice that differs from the system setting.
- **Two copies of every colour that drift apart.** Each design value is written once, with its light and dark value side by side.
- **Startup bloat:** the JS budgets stay (startup ≤ 145 kB gzip, NoteEditor ≤ 122 kB).

## Constraints

- CSS only through the existing stylesheets; no framework.
- The tokens file (`src/styles/shell/tokens.css`) stays the one place colours are defined. The raw-colour guard and its `ALLOW` list keep working.
- CSP: no inline scripts are added to `index.html` unless the CSP already allows them (it does not need loosening for this).
- QR codes stay true black on white (they must scan) and the Markdown Preview's exported document stays neutral. Both are already allowlisted and do not change.
- `prefers-reduced-motion` and `forced-colors` keep working in both palettes. Switching themes has no animation.

## Approaches considered

1. **Each design value holds both colours: `light-dark()` (chosen).** Every colour token becomes `--x: light-dark(<light>, <dark>)`. `:root` gets `color-scheme: light dark`, so the browser follows the system with no JavaScript. The switch sets `data-theme="light"` or `data-theme="dark"` on `<html>`, which sets `color-scheme: light` or `color-scheme: dark`; "System" removes the attribute. Native controls (scrollbars, selects, checkboxes, date pickers) follow automatically. Each value's two colours sit side by side, so the contrast test checks both from one file. Needs a browser from 2024 or later (Chrome 123, Firefox 120, Safari 17.5); older browsers fall back to light.
2. **A second block of token values under a dark selector.** The classic way; works in any browser, but every colour is written twice in blocks that must be kept in step, and both "system dark" and "forced dark" need their own selectors. Rejected: drift risk.
3. **A separate dark stylesheet loaded on demand.** Saves a little CSS for light users, but risks a flash when switching and splits the single source of colour. Rejected.

The user chose approach 1.

## The lamplight values (decided by the mockup)

| Name | Light (unchanged) | Lamplight | Use |
|---|---|---|---|
| `--binding` | `#3b1d1a` | `#1a0f0c` | the outer frame |
| `--binding-deep` | `#24110f` | `#0e0706` | shadow edge |
| `--leaf` | `#ebe1ca` | `#211a14` | contents column |
| `--page` | `#f3ead6` | `#1c1612` | the main page |
| `--plate` | `#f8f1e1` | `#262019` | tool plates, raised surfaces |
| `--field` | `#fffaf0` | `#14100c` | inputs |
| `--selected` | `#dfd2b3` | `#3b2f22` | current row |
| `--tab` | `#c9b78f` | `#4b3c2a` | inactive ribbon |
| `--ink` | `#2b2118` | `#ecdcb8` | body text |
| `--ink-soft` | `#4a3b2b` | `#cdb994` | margin text |
| `--ink-faint` | `#685742` | `#ad9874` | captions, secondary |
| `--rule` | `#cdbf9f` | `#3e3226` | hairlines |
| `--rule-strong` | `#b9a882` | `#56462f` | plate frames |
| `--rule-control` | `#857150` | `#8d7755` | control borders |
| `--rubric` | `#8e2219` | `#e57a63` | red headings, drop cap, ticks, findings |
| `--lapis` | `#2c4a8a` | `#93b2ec` | links, focus |
| `--ochre` | `#7d5a10` | `#d9a845` | warning |
| `--verdigris` | `#2f6b5e` | `#79c2a8` | success |
| `--flow-recon` | `#2c4a8a` | `#93b2ec` | |
| `--flow-enumeration` | `#2f6b5e` | `#79c2a8` | |
| `--flow-entry-point` | `#5a3d7a` | `#bba0e2` | |
| `--flow-testing` | `#7d5a10` | `#d9a845` | |
| `--flow-vulnerability` | `#a4481c` | `#e9965f` | |
| `--flow-exploitation` | `#8e2219` | `#e57a63` | |
| `--flow-analysis` | `#5c4a36` | `#c6ad89` | |

Ruling (build): `--rule-control` lamplight is `#8d7755`, not `#8a7452`, because the first value was 2.91:1 on lamplight `--selected` (needs 3:1).

Status tokens (`--error`, `--warning`, `--success`, `--info`) stay aliases and follow automatically.

### New role tokens

Some rules use ink as a background on purpose. In lamplight, `--ink` becomes cream, which is right for some of them and wrong for others, so two roles get their own tokens:

| Name | Light | Lamplight | Use |
|---|---|---|---|
| `--output` / `--output-ink` | `#2b2118` / `#f3ead6` (same as today: ink strip, page text) | `#100c09` / `#ecdcb8` | tool output strips and dark code wells: a recessed dark strip in lamplight, with a 1px `--rule` border |
| `--ribbon` / `--ribbon-ink` | `#8e2219` / `#f3ead6` (same as today) | `#8e2219` / `#ecdcb8` | the active tab ribbon: stays deep oxblood in lamplight, with cream text |

Active fills (pressed toggles, active filter pills, primary buttons) keep using `--ink` as the background and `--page` as the text. In lamplight that becomes a cream fill with dark text, which is what the mockup shows (the Write button). They need no change.

## How the switch behaves

- **Choices:** Light, System, Lamplight. Default is System.
- **Saved** in this browser's local storage, through the existing `src/utils/localStorage.js` helpers, under one key. A missing or unknown value means System.
- **Applied before the shell paints:** `src/main.jsx` reads the saved choice and sets `data-theme` on `<html>` before rendering (backstop; `public/theme-init.js` does it before first paint), so a forced choice never flashes the other theme. System needs nothing set.
- **Contents column:** a small "Reading light" three-way control at the foot of the column, above "Notes are stored in this browser", as in the mockup. It is a real radio group (or pressed buttons with `aria-pressed`), reachable by keyboard, with visible focus.
- **Palette:** three commands, "Theme: Light", "Theme: System", "Theme: Lamplight", in a "Settings" group.
- **Small screens:** at the 699px breakpoint the control stays in the contents drawer.

## Decided by the user

- The lamplight look as in the mockup board "A2. Vellum by lamplight".
- Follow the system setting, with an in-app switch to force Light or Lamplight.
- Approach 1 (`light-dark()` tokens).
- Approved this document, 2026-12-13.

## Calls made while writing this up (the user can overturn any)

1. **Mockup board wording "Reading light"** is the label for the switch; the choices are "Light", "System", "Lamplight".
2. **Contrast in both palettes:** the PAIRS test runs every pair against both the light and the lamplight value of each token, with the same floors. The lamplight faint/selected pair is 4.65:1.
3. **Shadows and the spine shading** keep their `color-mix(... var(--binding-deep) N%, transparent)` form; in lamplight they deepen slightly. The builder may raise the percentages in lamplight only if the page edge disappears; any such value goes through a token, not a raw colour.
4. **The lamplight page glow** in the mockup (a faint warm radial light at the top of the page) is optional polish. If added, it is a `color-mix` of `--ochre` at no more than 7% and is not shown in `forced-colors` or to `prefers-reduced-transparency`.
5. **Syntax colours and the editor:** the CodeMirror theme already reads tokens, so it follows. Any highlight colour that is a raw value moves to a token.
6. **The no-dark-rules guard** in `src/styles/vellum.test.js` is replaced: `prefers-color-scheme: dark` and `data-theme="dark"` rules are allowed only in `tokens.css`; page stylesheets still may not have their own dark rules.
7. **Old browsers** without `light-dark()` get light Vellum. Recorded as accepted.
8. **Follow-ups doc and README:** the "Dark Vellum is not built" line is removed; README mentions the switch in one line.
9. **The mockup source is in the repo** at `docs/superpowers/specs/assets/2026-12-13-lamplight-mockup.html` (plain HTML with inline styles; it loads Google Fonts, which the app must not). It is the visual authority for the switch's markup and placement, the output strip, the ribbon and the page glow. The app's switch is checked against it in the browser.
10. **Other ink backgrounds:** if one of the ~38 `var(--ink)` backgrounds is neither an output strip nor an active fill, the builder may add another role token, provided its light value equals what the rule shows today, it has a lamplight value, and its text pairs go into PAIRS.
11. **Light faint/selected is no longer an exception:** light `--ink-faint` was darkened to `#685742` in the final review of light Vellum and passes 4.62:1 on `--selected`; the pair is in PAIRS. Both palettes keep the same floor and the existing guards; nothing in the light column of the table changes.
12. **No flash on load:** a tiny classic (non-module) same-origin script, `public/theme-init.js`, loaded from `<head>` in `index.html`, reads the saved choice and sets `data-theme` before first paint. This fits the existing CSP (`script-src 'self'`); no inline script and no CSP change. The storage key is defined once in a shared module for the app and repeated in `theme-init.js`, with a test asserting the two agree.
13. **JS-side colours:** `ColorConverter.jsx`, `CSSBeautifier.jsx`, `src/blocks/adapters/color.js` and `src/utils/colorConverter.js` hold user data and samples (already allowlisted or outside `src/styles`); they do not follow the theme. The Flow Map reads its group colours through CSS variables in inline styles, so it follows with no re-read. CodeMirror's theme keeps reading tokens; the builder checks its default selection, cursor and gutter styles in lamplight and, if any stay light, sets the theme's `dark` flag from the active theme through a compartment.

## Left to the builder

- Sorting the ~38 rules that use `var(--ink)` as a background into "output strip" (moves to `--output`) and "active fill" (unchanged); the light look must not change for any of them.
- Exact markup and placement details of the switch, staying close to the mockup.
- How the PAIRS test reads both values out of `light-dark()`.
- Whether any page needs a lamplight-specific tweak once seen in the browser; every such tweak is a token value, never a per-page dark rule.
