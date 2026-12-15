# Flow Map Vellum Restyle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Flow Map look like the rest of Rootbook (one plate, hairline rules, Fell headings, red italic labels, no letter-spaced capitals), with no logic change.

**Architecture:** Change `src/styles/pages/FlowMap.css` and two labels in `src/pages/FlowMap.jsx`. Guard the rules with tests in `src/styles/vellum.test.js`.

**Tech Stack:** CSS (lightningcss), Vitest, the existing Vellum tokens.

**Spec:** `docs/superpowers/specs/2026-12-15-rootbook-flow-map-vellum-design.md`

## Global Constraints

- Tokens only (no raw colours outside tokens.css); EB Garamond never below 15px; contrast pairs keep passing in Light and Lamplight.
- No `text-transform: uppercase` and no `letter-spacing` above `0.02em` anywhere in FlowMap.css.
- No `border-radius` above 2px and no `box-shadow` in FlowMap.css (forced-colours rules may keep system borders).
- No change to FlowMap behaviour; existing FlowMap tests stay green.
- "Command Palette" → "Find a flow" in the Flow Map (button and dialog heading `Find a flow`); the app's own palette is untouched.

## Review Focus

1. Lamplight: every Flow Map surface still readable (graph labels, done/locked nodes, evidence fields). Checked by screenshot in both themes.
2. Narrow layout (<700px): the step map and the step column stack without overflow.
3. Keyboard focus rings stay visible on rows that lost their box.
4. Forced-colours mode: rows and the plate keep visible borders.
5. The flow finder dialog still traps and returns focus (behaviour unchanged; existing tests).

---

### Task 1: Restyle and labels

**Files:**
- Modify: `src/styles/pages/FlowMap.css`, `src/pages/FlowMap.jsx` (labels at ~1451, ~1541, ~1793)
- Test: `src/styles/vellum.test.js`, `src/pages/FlowMap.test.jsx`

- [ ] **Step 1: Failing tests.** In `vellum.test.js`: FlowMap.css has no `text-transform: uppercase`, no `letter-spacing` above 0.02em, no `box-shadow`, no `border-radius` above 2px; the section heading selectors (`.flow-map-selector-title`, `.flow-map-group-label`, `.flow-map-story h2`) use `var(--font-display)`; label selectors (`.flow-map-group-progress h2`, step-map heading, evidence labels, `.flow-map-story-step`) are italic `var(--font-display)` in `var(--rubric)`. In `FlowMap.test.jsx`: a button named "Find a flow" opens a dialog headed "Find a flow"; no "Command Palette" text remains.
- [ ] **Step 2: Run** `npx vitest run src/styles/vellum.test.js src/pages/FlowMap.test.jsx` → the new tests fail.
- [ ] **Step 3: Implement** per the spec's goals: one plate; inner panels become hairline-separated sections (keep a `--leaf` tint only where a group must read as one, e.g. the evidence form and the dialog); flow and coverage rows as ruled lists with the group colour mark; graph colours per spec; breadcrumb in body type, caret removed; engraved key hints; buttons like `.rb-button`; dialog as a plate with a red rule.
- [ ] **Step 4: Run** `npm test`, `npx eslint .`, `npm run build` → all pass.
- [ ] **Step 5: Browser check** the selector page, an open flow (step, step map, graph, evidence, tools/skills), and the finder dialog in Light and Lamplight at desktop and 600px; fix what looks off.
- [ ] **Step 6: Commit** `git commit -m "style(flow-map): Vellum page, rules, rubric headings, Find a flow"`.
