# Rootbook phase 2b: flow templates

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any of the 26 Flow Map flows can start a new note. The note holds the flow's stages as a checklist and has a tool block for each of the flow's in-app tools, and the checkboxes can be ticked in the editor.

**Architecture:**
- **Template text:** `src/vault/flowTemplates.js` builds the note body from `FLOWS` in `src/data/flowMapConfig.js`, which is already in the startup bundle through `LegacyView`.
- **Creating notes:** the command palette offers one "New note from flow" command per flow. `Shell` creates and opens the note, and fills the tool blocks the same way palette inserts do.
- **Ticking boxes:** a CodeMirror extension turns GFM task markers into clickable checkboxes. The preview shows each checkbox's state but does not toggle it.

**Tech Stack:** React 19, Vite 8, Vitest 3 (jsdom), CodeMirror 6 (`@lezer/markdown` GFM `Task`/`TaskMarker` nodes).

**Spec:** None. The user skipped the design questions ("just dive in"), so the controller's calls below are the spec.

- **Template content:** generated from the flow data alone, with no hand-written stage advice. The body is, in order:
  1. Frontmatter with `flow: <flowKey>`, `group: <group label>` and `tags: [flow, <flowKey>]`.
  2. The flow's `summary` as a paragraph.
  3. `## Checklist`: one `- [ ] <stage node label>` per stage in `stages` order, skipping the stage whose id is `start`.
  4. `## Tools`: one tool block for each `tools` entry that has a `toolTitle` matching an app tool, in order. Leave the section out when there are none.
  5. `## Outside tools`: `- **<name>**: <purpose>` for each tool without a `toolTitle`. Leave the section out when there are none.
  6. `## Skills`: `- **<name>** (<difficulty>): <reason>` for each suggested skill. Leave the section out when there are none.
  7. `## Notes`: an empty section to write findings in.
- **Note name:** the flow `label`, for example `Login Entry Flow`. If it is taken, use `<label> 2`, `<label> 3` and so on, case-insensitively. The note goes at the vault root.
- **Palette:**
  - Each command is labelled `New note from flow: <label>`, in a group called `Flows`.
  - The commands are listed only when a vault is open.
  - Running one creates the note and opens it in a tab.
- **Tool blocks:** each is filled by `blockTextFor(slug)` (from the palette), so it starts with output from a run on the defaults, exactly like a palette insert.
- **Checkboxes in the editor:** each `- [ ]` and `- [x]` marker (also `*` and `+` bullets, and `[X]`) shows as a checkbox. A click toggles `[ ]` ↔ `[x]` in the text, so the change is saved and can be undone. The marker shows as raw text while the cursor is inside it. `Mod-Enter` toggles the task on the cursor's line.
- **Checkboxes in the preview:** checked and unchecked state shows, but the boxes are disabled. Toggling from the preview is a non-goal.
- **Non-goals:** hand-written stage advice, follow-up flow suggestions, user-defined templates, a progress count, and changes to the legacy Flow Map page.

## Global Constraints

- **Dependencies:** add no npm dependencies.
- **Bundle budgets** (gzip, as `npm run build` reports them):
  - **Startup:** the entry `index-*.js` plus `rolldown-runtime-*.js` stays at or below 145 kB. It is about 124 kB now.
  - **Editor:** the `NoteEditor-*.js` chunk stays at or below 122 kB. It is 119.7 kB now.
- **Utils and data:** do not change `src/data/flowMapConfig.js` or the behaviour of any `src/utils` function.
- **Copy:** use these exact strings:
  - the palette label `New note from flow: <label>` and group `Flows`;
  - the section headings `## Checklist`, `## Tools`, `## Outside tools`, `## Skills` and `## Notes`;
  - the creation error `Could not create note: {message}`, using the existing Shell alert.
- **Safety:** flow text is inserted as Markdown text, never as HTML. YAML frontmatter is written with `serializeFrontmatter` from `src/vault/note.js`, never by string concatenation.
- **Checks:** `npm test`, `npm run lint` and `npm run build` pass at the end of every task.

## Review Focus

1. **A flow label that's already taken.** Creating `Login Entry Flow` twice gives `Login Entry Flow` and `Login Entry Flow 2`, and never overwrites a note (Task 2).
2. **A task marker inside code.** A `- [ ]` inside a fenced block or a tool block's YAML is not a checkbox, and clicking near it changes nothing (Task 3).
3. **Undo after a tick.** Ticking a box and then pressing undo restores `[ ]`. Ticking is one undo step (Task 3).
4. **A template where a tool block fails.** If `blockTextFor` returns an empty fence for a tool, for example when its adapter is missing or its run on the defaults fails, the note is still created with the other blocks (Tasks 1 and 2).
5. **Every flow produces a valid note.** For all 26 flows, the body's frontmatter parses, the checklist has one item per non-start stage, and every tool block slug is a registered tool (Task 1).

---

### Task 1: The template generator

**Files:**
- Create:
  - `src/vault/flowTemplates.js`
  - `src/vault/flowTemplates.test.js`

**Interfaces:**
- Consumes:
  - `FLOWS` and `FLOW_GROUPS` from `src/data/flowMapConfig.js`;
  - `TOOL_SLUGS` (a title → slug map) from `src/blocks/toolSlugs.js`;
  - `serializeFrontmatter` from `src/vault/note.js`.
- Produces:
  - `flowList() → Array<{ key, label, group }>` in `FLOWS` order, with `group` set to the group's label.
  - `flowTemplate(key, blocks = {}) → { name, body } | null`:
    - `blocks` maps a slug to its block text; a missing slug becomes an empty fence (`'```tool:<slug>\n```'`);
    - `name` is the flow label;
    - it returns `null` for an unknown key.
  - `flowToolSlugs(key) → string[]`: the in-app tool slugs of the flow, in order, de-duplicated.

- [ ] **Step 1:** Write `flowTemplates.test.js` with these cases:
  - `flowList()` has 26 entries, the first being `{ key: 'decode', label: 'Decode Flow', group: 'Analysis' }`.
  - `flowTemplate('login')`:
    - `name` is `'Login Entry Flow'`;
    - `parseFrontmatter(body).data` equals `{ flow: 'login', group: 'Entry Points', tags: ['flow', 'login'] }`;
    - the body contains `## Checklist` followed by exactly `- [ ] Login Page`, `- [ ] Test Login`, `- [ ] Result`, `- [ ] Analyze Error` and `- [ ] Next Step`, in that order;
    - there is no `## Tools` section, because login has no in-app tools;
    - `## Outside tools` lists `- **Burp Suite**: …`;
    - `## Skills` lists `- **User Enumeration** (beginner): …`;
    - the body ends with `## Notes\n`.
  - `flowToolSlugs('decode')` returns the slugs for Base64, URL Encoder, HTML Encoder, ROT and Number Base Converter, in order.
  - `flowTemplate('decode', { base64: '```tool:base64\ninput: {}\n```' })` contains that block verbatim, and an empty fence for each other slug.
  - For every key in `flowList()`: the frontmatter parses with no error, the checklist count equals the number of stages minus `start`, and every slug from `flowToolSlugs` is in `Object.values(TOOL_SLUGS)`.
  - `flowTemplate('nope')` returns `null`.
- [ ] **Step 2:** Run `npx vitest run src/vault/flowTemplates.test.js`. The tests should fail because the module is missing.
- [ ] **Step 3:** Implement `flowTemplates.js`.
  - Look up each stage label from the flow's `nodes` by id. If a stage has no node, fall back to the stage id.
  - A `toolTitle` that is not in `TOOL_SLUGS` is listed under `## Outside tools`, not dropped.
- [ ] **Step 4:** `npm test` and `npm run lint` should pass.
- [ ] **Step 5:** Commit: `feat(vault): build flow template notes from the Flow Map data`.

### Task 2: "New note from flow" in the palette

**Files:**
- Modify:
  - `src/shell/palette.js`
  - `src/shell/Shell.jsx`
  - `src/shell/useVault.js` (only if a helper is needed)
- Test:
  - `src/shell/palette.test.js`
  - `src/shell/Shell.test.jsx`

**Interfaces:**
- Consumes:
  - `flowList`, `flowTemplate` and `flowToolSlugs` from Task 1;
  - `blockTextFor(slug)` from `palette.js`;
  - `useVault().createNoteAt(path)` and `saveNote`, or `store.putNote`;
  - `openNote(noteId)` in `Shell`.
- Produces:
  - `buildCommands({ notes, canInsert, hasVault })` adds `{ id: 'flow:<key>', label: 'New note from flow: <label>', group: 'Flows', run: { type: 'flowNote', key } }` for each flow when `hasVault` is true.
  - `Shell` handles the `flowNote` run type:
    - it builds `blocks` by awaiting `blockTextFor` for each slug, in parallel;
    - a slug whose `blockTextFor` rejects is left out of `blocks`, so its fence stays empty;
    - it picks a free name;
    - it creates the note with the template body, opens it, and shows `Could not create note: {message}` on failure.
- Clarification: today `createNoteAt` creates an empty note. Either extend it to `createNoteAt(path, body = '')`, keeping existing callers unchanged, or create the note and then save its body. Use one write if you can, so an empty note is never left behind on failure.

- [ ] **Step 1:** Write the failing tests.
  - `palette.test.js`: with `hasVault: true` there are 26 `Flows` commands, labelled `New note from flow: Decode Flow` and so on. With `hasVault: false` there are none.
  - `Shell.test.jsx`, with the adapters stubbed through the existing `setAdapters` test hook so the test stays fast:
    - running `New note from flow: Login Entry Flow` opens a tab named `Login Entry Flow` whose stored body starts with the frontmatter and contains `- [ ] Login Page`;
    - running it again creates `Login Entry Flow 2`;
    - for a flow with tools (`decode`), the stored body contains a `tool:base64` fence;
    - when `blockTextFor` rejects for one slug, the note is still created with an empty fence for that slug;
    - when the store rejects, the alert appears.
- [ ] **Step 2:** Run those files; the new tests should fail.
- [ ] **Step 3:** Implement the changes. Pass `hasVault: Boolean(vaultId)` where `Shell` builds the commands.
- [ ] **Step 4:** `npm test`, `npm run lint` and `npm run build` should pass. Record the startup size.
- [ ] **Step 5:** Commit: `feat(shell): new note from a Flow Map flow`.

### Task 3: Clickable checkboxes in the editor

**Files:**
- Create:
  - `src/editor/taskCheckboxes.js`
  - `src/editor/taskCheckboxes.test.js`
- Modify:
  - `src/editor/NoteEditor.jsx`
- Test:
  - `src/editor/NoteEditor.test.jsx`

**Interfaces:**
- Produces:
  - `taskMarkers(state) → Array<{ from, to, checked }>`: one entry per `TaskMarker` node in the syntax tree. `from` and `to` cover the `[ ]` or `[x]`. Nodes inside `FencedCode` and `CodeBlock` are excluded; the GFM parser already doesn't create them there, but assert it.
  - `toggleTask(view, from) → boolean`: replaces the marker at `from` with `[x]` or `[ ]`. Use `userEvent: 'input.toggle'`, so it is a single undo step.
  - `taskCheckboxes() → Extension`:
    - a ViewPlugin that replaces each marker with an `<input type="checkbox">` widget, unless the cursor is inside that marker;
    - the widget has the class `rb-task`, `aria-label` `Done` and the `checked` state;
    - a `mousedown` on it calls `toggleTask`, returns `true` and leaves the selection unchanged;
    - a keymap binds `Mod-Enter` to toggle the first task marker on the cursor's line, returning `false` when there is none.

- [ ] **Step 1:** Write the failing tests.
  - `taskCheckboxes.test.js`, using `editorTestUtils.js`:
    - `taskMarkers` finds `[ ]` and `[x]` in `- [ ] a\n* [x] b\n+ [X] c` with the right `checked` values;
    - it finds none inside a ```` ``` ```` fence or a `tool:` block;
    - `toggleTask` flips `[ ]` to `[x]` and back;
    - one `undo` after a toggle restores the original text;
    - `Mod-Enter` on a task line toggles it, and on a plain line returns `false`.
  - `NoteEditor.test.jsx`:
    - a rendered note with `- [ ] a` shows an `input.rb-task`;
    - a mousedown on it changes the emitted text to `- [x] a`;
    - the selection head is unchanged.
- [ ] **Step 2:** Run them; they should fail.
- [ ] **Step 3:** Implement `taskCheckboxes.js` and add `taskCheckboxes()` to the editor extensions. Style `.rb-task` in the editor theme: `accent-color: var(--blue)`, vertical-align middle and a 4px right margin.
- [ ] **Step 4:** `npm test`, `npm run lint` and `npm run build` should pass. The editor chunk must be at or below 122 kB.
- [ ] **Step 5:** Commit: `feat(editor): clickable task checkboxes`.

### Task 4: Checkbox state in the preview, and docs

**Files:**
- Modify:
  - `src/shell/previewHtml.js` (only if the checkboxes are stripped today)
  - `src/styles/shell/shell.css`
  - `README.md`
  - `docs/adr/0001-workbook-redesign.md`
  - `docs/superpowers/plans/2026-12-08-rootbook-phase-0-followups.md`
- Test: `src/shell/previewHtml.test.js`

- [ ] **Step 1:** Add `previewHtml.test.js` cases:
  - `- [ ] a\n- [x] b` renders two `input[type=checkbox][disabled]`, with only the second checked;
  - a pasted `<input type="checkbox" onclick="…">` keeps no `on*` attribute.
- [ ] **Step 2:** Run the test. If the checkboxes already survive sanitizing, the first case passes and only the CSS changes. If they are stripped, it fails.
- [ ] **Step 3:** If needed, allow `input` elements with `type="checkbox"` and the `disabled` and `checked` attributes through `lockDown`, removing any other `input`. Then style `.rb-note__preview li:has(> input[type=checkbox])` with `list-style: none`, and the checkbox with `accent-color: var(--blue)`.
- [ ] **Step 4:** Update the docs.
  - **README:** add one bullet after the links bullet about flow templates and checkboxes.
  - **ADR:** in action item 5, append "Phase 2b (flow templates) is done."
  - **Follow-ups doc:** add a `## Phase 2b review follow-ups` section with:
    - "Preview checkboxes are read-only";
    - "Templates hold no stage advice or follow-up flow suggestions".
- [ ] **Step 5:** `npm test`, `npm run lint` and `npm run build` should pass. Commit: `feat(shell): task checkbox state in the preview; docs`.
