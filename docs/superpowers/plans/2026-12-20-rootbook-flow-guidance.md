# Flow guidance in the side pane Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show each flow stage's guidance in the side pane beside a flow note, then remove the classic Flow Map screen.

**Architecture:** The guidance moves out of the Flow Map screen into plain data, `src/data/flowGuidance.js`. Two pure helpers in `src/vault/flowStage.js` map a checklist line to a stage, and a stage to its line. The editor reports the cursor line up to Shell. The side pane renders a "Flow guidance" section and jumps to a stage with Shell's existing `reveal` mechanism. Last, the Flow Map screen and everything only it used are deleted.

**Tech Stack:** React 19, CodeMirror 6, Vite, Vitest with jsdom.

**Spec:** `docs/superpowers/specs/2026-12-20-rootbook-flow-guidance-design.md`

## Global Constraints

- Guidance text is never written into the note body, and never appears in Markdown export, backup or report output.
- No hidden markers and no new properties are added to notes. The stage is found by matching checklist text against `FLOWS[key].nodes[].label`.
- Startup bundle stays ≤ 145 kB gzip. `flowGuidance.js` loads only through a dynamic `import()` from the side pane's flow section.
- The side pane updates only when the cursor's line number or that line's text changes, not on every keystroke elsewhere.
- Coverage limits on vault, backup and export stay met. `flowStage.js` lives under `src/vault`.
- Copy is in sentence case. Section heading: "Flow guidance". Overview hint: "Put the cursor on a checklist item to see its guidance." Card headings: "Why this matters", "A real signal", "Outcomes".
- Branch on `feat/flow-guidance`. Every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Hand-edited checklist lines, such as `- [ ]Decode`, `-  [ ] Decode `, `* [x] DECODE` or `+ [ ] Decode`, still match, or fall back to the overview without errors. Covered in Task 1.
2. A `flow:` naming an unknown flow, a non-string `flow`, or broken YAML: no guidance section and no error. Covered in Task 5.
3. The same flow checklist pasted twice: going to a stage moves to the first matching line. Covered in Task 1.
4. Typing on a non-checklist line, or on the same line without changing it, does not call `onCursorLine` again. Covered in Task 4.
5. A browser with a saved `flow-map` tab, or old Flow Map session keys, opens normally. Covered in Task 6.

---

### Task 1: Stage lookup helpers

**Files:**
- Create: `src/vault/flowStage.js`
- Test: `src/vault/flowStage.test.js`

**Interfaces:**
- Consumes: `FLOWS` from `src/data/flowMapConfig.js`; `openFence` and `closesFence` from `src/vault/links.js`.
- Produces:
  - `checklistItemText(lineText: string) => string | null`: the item text of a checklist line (`-`, `*` or `+`, then `[ ]` or `[x]` in any case, with or without a space after `]`), trimmed; otherwise `null`.
  - `stageAtLine(flowKey: string, lineText: string) => string | null`: the stage id whose node label equals the item text, compared case-insensitively. Returns `null` for an unknown flow, a non-checklist line or no match. Never returns `'start'`.
  - `stageLines(body: string, flowKey: string) => Map<string, { line: number, from: number, to: number }>`: the first checklist line per stage. `line` is 1-based; `from` and `to` are the character offsets of the item text. Lines inside fenced code are skipped.

- [ ] **Step 1: Write the failing tests**

```js
import { describe, expect, it } from 'vitest'
import { checklistItemText, stageAtLine, stageLines } from './flowStage.js'

describe('flowStage', () => {
  it('reads checklist item text in its usual and hand-edited forms', () => {
    for (const line of ['- [ ] Decode', '- [x] Decode', '* [X] Decode', '+ [ ] Decode', '-  [ ] Decode  ', '- [ ]Decode', '  - [ ] Decode']) {
      expect(checklistItemText(line)).toBe('Decode')
    }
    for (const line of ['Decode', '- Decode', '## Decode', '- [] Decode', '']) expect(checklistItemText(line)).toBeNull()
  })
  it('finds the stage by label, ignoring case', () => {
    expect(stageAtLine('decode', '- [ ] Decode')).toBe('decode')
    expect(stageAtLine('decode', '- [x] DECODE')).toBe('decode')
    expect(stageAtLine('decode', '- [ ] Something else')).toBeNull()
    expect(stageAtLine('no-such-flow', '- [ ] Decode')).toBeNull()
    expect(stageAtLine('decode', 'Decode')).toBeNull()
  })
  it('maps every template checklist line back to its stage', () => {
    // flowTemplate(key).body lists each non-start stage as "- [ ] <label>"
  })
  it('lists the first line per stage and skips fenced code', () => {
    const body = '---\nflow: decode\n---\n```\n- [ ] Decode\n```\n- [ ] Decode\n- [ ] Decode\n'
    const lines = stageLines(body, 'decode')
    expect(lines.get('decode').line).toBe(7)
    expect(body.slice(lines.get('decode').from, lines.get('decode').to)).toBe('Decode')
  })
})
```

In the third test, loop over every key of `FLOWS`. Build `flowTemplate(key).body`, take its lines that start with `- [ ]`, and assert that each one gives a non-null `stageAtLine`. Also assert that `stageLines` has one entry per non-start stage.

- [ ] **Step 2: Run the tests to make sure they fail**

Run: `npx vitest run src/vault/flowStage.test.js`
Expected: FAIL, because the module is missing.

- [ ] **Step 3: Implement the three functions in `src/vault/flowStage.js`**

Build a cached `Map(flowKey → Map(lowercased label → stageId))` from `FLOWS[key].nodes`, limited to ids in `FLOWS[key].stages` other than `'start'`.

- [ ] **Step 4: Run the tests to make sure they pass**

Run: `npx vitest run src/vault/flowStage.test.js`
Expected: PASS.

- [ ] **Step 5: Commit** (`feat(vault): find a flow stage from a checklist line`)

---

### Task 2: Guidance data for the data-driven flows

**Files:**
- Create: `src/data/flowGuidance.js`
- Test: `src/data/flowGuidance.test.js`

**Interfaces:**
- Consumes: the content in `src/pages/flowMapStoryContent.jsx` (`EXTENDED_FLOW_STAGE_CONTENT`, `STAGE_GUIDANCE_OVERRIDES`, `STAGE_GUIDANCE_DEFAULTS`, `resolveDefaultGuidance`) and the `<flow>.<handler>` reducers in `src/pages/flowMapMachine.js`, which give `nextStage` and `feedback`.
- Produces: `export const FLOW_GUIDANCE`, typed as `{ [flowKey]: { [stageId]: { text: string, why: string, signal: string, outcomes: Array<{ when?: string, next: string, note?: string }> } } }`.

Copy rules, from the spec:
- `text` is the stage description, plus its `note` if present. A description that is a function of `selectedAction` becomes one sentence per action: "If you started with <action label>: …".
- `why` and `signal` are the resolved strings: the override if there is one, else `resolveDefaultGuidance(stageId)`.
- `outcomes` take one entry per choice button: `when` is the button label, `next` is the machine's `nextStage` for it, and `note` is its non-empty `feedback`. A plain "Continue…" button becomes `{ next }` with no `when`. "Restart" and "Open <tool>" buttons are dropped. The final stage of a flow has `outcomes: []`.

- [ ] **Step 1: Write the failing validation test** over whatever keys `FLOW_GUIDANCE` has:
  - each key is in `FLOWS`;
  - each stage id is in `FLOWS[key].stages` and is not `'start'`;
  - `text`, `why` and `signal` are non-empty strings;
  - every `outcomes[].next` is a stage of that flow.

  Also assert that `Object.keys(FLOW_GUIDANCE)` includes `decode`, `jwt` and `xxe`.

- [ ] **Step 2: Run it and make sure it fails** (`npx vitest run src/data/flowGuidance.test.js`, failing because the module is missing).

- [ ] **Step 3: Write the entries** for `decode` and for every flow in `EXTENDED_FLOW_STAGE_CONTENT`. A throwaway script in the scratchpad may draft them. Read the result by hand against the source, and keep no script in the repo.

- [ ] **Step 4: Run the test and make sure it passes.**

- [ ] **Step 5: Commit** (`feat(data): flow guidance for decode and the data-driven flows`)

---

### Task 3: Guidance data for the 12 hand-written flows

**Files:**
- Modify: `src/data/flowGuidance.js`, `src/data/flowGuidance.test.js`

**Interfaces:**
- Consumes: `render<Name>StoryContent` in `flowMapStoryContent.jsx` for `login`, `discovery`, `enumeration`, `input`, `api`, `response`, `request`, `authz`, `exploitation`, `info-disclosure`, `session` and `upload`, plus their reducers in `flowMapMachine.js`.
- Produces: `FLOW_GUIDANCE` complete for all 26 flows.

- [ ] **Step 1: Add the failing coverage test:** for every key of `FLOWS` and every non-start stage in `FLOWS[key].stages`, `FLOW_GUIDANCE[key][stage]` exists.
- [ ] **Step 2: Run it and make sure it fails**, naming the missing flows.
- [ ] **Step 3: Write the 12 flows' entries** by hand, following Task 2's copy rules. Sample values in the old copy (such as `uryyb`) stay as text.
- [ ] **Step 4: Run `npx vitest run src/data/flowGuidance.test.js` and make sure it passes.**
- [ ] **Step 5: Commit** (`feat(data): flow guidance for the hand-written flows`)

---

### Task 4: Editor reports the cursor line

**Files:**
- Modify: `src/editor/NoteEditor.jsx`, `src/shell/NotePane.jsx`, `src/shell/Shell.jsx`
- Test: `src/editor/NoteEditor.test.jsx` (extend), `src/shell/Shell.test.jsx` or the closest existing Shell test (extend)

**Interfaces:**
- Produces:
  - `NoteEditor` prop `onCursorLine?: (line: number, text: string) => void`. It is called once after mount, then only when the main selection head's line number or that line's text changes.
  - `NotePane` prop `onCursorLine?: (noteId: string, line: number, text: string) => void`, passed through to `NoteEditor`.
  - Shell state `cursor: { noteId, line, text } | null`, cleared when the active note changes.

- [ ] **Step 1: Write the failing editor tests.**
  - Typing on line 1 of `'abc\n- [ ] Decode'` calls `onCursorLine` once at mount with `(1, 'abc')`, then once per change to line 1's text.
  - Moving the selection to line 2 calls it with `(2, '- [ ] Decode')`.
  - Re-dispatching the same selection does not call it again.
- [ ] **Step 2: Run them and make sure they fail.**
- [ ] **Step 3: Implement.** In the existing `updateListener`, compare `{ line, text }` of `state.doc.lineAt(selection.main.head)` with a ref holding the last emitted pair, and call through `onCursorLineRef`. Wire it through `NotePane` to Shell's `setCursor`.
- [ ] **Step 4: Run the editor and shell tests and make sure they pass.**
- [ ] **Step 5: Commit** (`feat(editor): report the cursor line to the shell`)

---

### Task 5: Flow guidance section in the side pane

**Files:**
- Create: `src/shell/FlowGuidance.jsx`
- Modify: `src/shell/SidePane.jsx`, `src/shell/Shell.jsx`, `src/styles/shell/shell.css`
- Test: `src/shell/FlowGuidance.test.jsx`

**Interfaces:**
- Consumes: `stageAtLine` and `stageLines` (Task 1); `FLOW_GUIDANCE` (Tasks 2 and 3), through `import('../data/flowGuidance.js')`; `flowList()` and `FLOWS` for the label and summary; Shell's `setReveal({ noteId, from, to, text, line, block: false, nonce })`.
- Produces:
  - `FlowGuidance({ flowKey: string, body: string, cursor: { line, text } | null, onGoTo: (target: { line, from, to, text }) => void })`.
  - `SidePane` gets new props `cursor` and `onGoToLine(noteId, target)`, and renders `FlowGuidance` first when `parseFrontmatter(note.body).data.flow` is a string key of `FLOWS`.

- [ ] **Step 1: Write the failing tests** (await the lazy data with `findBy…`).
  - **With the cursor on `- [ ] Decode` in a decode note:**
    - shows heading "Flow guidance", the stage label "Decode", that stage's `text`, and the "Why this matters" and "A real signal" texts;
    - shows each outcome's `when` with a button named after the target stage's label;
    - clicking that button calls `onGoTo` with the target's `stageLines` entry.
  - **With the cursor on a non-checklist line:** shows the flow summary, the hint "Put the cursor on a checklist item to see its guidance.", and one button per stage.
  - **An outcome whose target stage has no line in the body** is plain text, not a button.
  - **SidePane:** with `flow: nope`, `flow: 3` or broken YAML there is no "Flow guidance" heading and no error. A note with no `flow` property has no section.
- [ ] **Step 2: Run them and make sure they fail.**
- [ ] **Step 3: Implement.**
  - Load the data in a `useEffect` with a cancelled flag, showing "Loading guidance…" until it arrives.
  - Shell's `onGoToLine` sets `reveal` with a new nonce, so the note's existing reveal path moves the cursor.
  - Style it with the existing `rb-side__*` classes, plus `rb-side__guidance-*` for the cards, using existing tokens only.
- [ ] **Step 4: Run the tests, then `npm run build`.** Check that the startup `index-*.js` gzip is still ≤ 145 kB and that `flowGuidance` is in its own chunk.
- [ ] **Step 5: Commit** (`feat(shell): show flow guidance beside a flow note`)

---

### Task 6: Remove the Flow Map screen

**Files:**
- Delete:
  - `src/pages/FlowMap.jsx`, `FlowMap.test.jsx`, `FlowMap.integration.test.jsx`;
  - `src/pages/flowMapMachine.js` and its test, and `src/pages/flowMapStoryContent.jsx`;
  - `src/components/flow-map/`, `src/styles/pages/FlowMap.css`;
  - `src/utils/flowMapSession.js` and its test.
- Modify:
  - `src/shell/LegacyView.jsx`, `src/shell/workspace.js`, `src/shell/palette.js`, `src/shell/Shell.jsx`;
  - `src/components/ToolContextPanel.jsx`, `src/data/toolContext.js` (only if its shape changes), `src/data/flowMapConfig.js`;
  - `src/styles/shell/tokens.css`, `src/styles/vellum.test.js`;
  - `src/pages/About.jsx`, `src/App.jsx` (Welcome text);
  - `README.md`, `docs/adr/0001-workbook-redesign.md`.
- Test: `src/shell/workspace.test.js`, the tests of `ToolContextPanel` or `LegacyView`, and `src/shell/palette.test.js`.

**Interfaces:**
- Consumes: Shell's existing `createFlowNote(key)`.
- Produces: the `LegacyView` prop `onNewFlowNote(key)`, and `ToolContextPanel` props `relatedFlows: Array<{ flowKey, label }>` and `onNewFlowNote`.

- [ ] **Step 1: Write the failing tests.**
  - `loadWorkspace` drops `{ kind: 'view', view: 'flow-map' }` and moves `activeKey` on.
  - `LIBRARY` has no `flow-map`.
  - A tool page shows "New note from flow: <label>" for each related flow, with no duplicate flows, and clicking one calls `onNewFlowNote(flowKey)`.
  - No "Resume flow" section is shown.
- [ ] **Step 2: Run them and make sure they fail.**
- [ ] **Step 3: Delete and rewire.**
  - Remove the `flow-map` view, `onOpenFlowStage`, the flow-origin session reads in `LegacyView`, and the `--flow-*` tokens with any test checking them.
  - Remove the exports of `flowMapConfig.js` that nothing imports any more. Check with `grep -rn` after the deletes.
  - Change the remaining "Flow Map" text to "flow templates".
  - In the ADR "As built" table, the Flow Map row becomes: "Removed. Each stage's guidance shows in the side pane beside a flow note (`src/data/flowGuidance.js`)."
- [ ] **Step 4: Run all checks.**
  - `npx vitest run`, `npm run lint`, `npx vitest run --coverage` and `npm run build`: all pass.
  - `grep -rni "flow map\|flowMap\b\|flow-map" src` shows only `flowMapConfig` imports.
- [ ] **Step 5: Commit** (`chore: retire the classic Flow Map screen`)

---

### Task 7: Check in the browser

- [ ] Start the dev server with `preview_start`. In a new throwaway note made with "New note from flow: Decode a string":
  - the cursor on `- [ ] Decode` shows that stage's guidance;
  - clicking an outcome's stage moves the cursor there;
  - on the title or summary, the overview shows;
  - the Library has no Flow Map, and the console shows no new errors.
- [ ] Delete the throwaway note through the UI.
- [ ] Take a screenshot as proof.
