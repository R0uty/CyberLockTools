# Flow guidance in the side pane, and retiring Flow Map

**Date:** 2026-12-20
**Status:** Draft, for the user's approval

## Intent

The classic Flow Map screen is the last big piece of the old app. ADR-0001 retires it once flow templates cover it. Today they don't: a template writes the summary, a checklist of stage names and the tool blocks into a note, but the per-stage guidance stays behind in the screen. That covers what to do, why it matters, what counts as a real signal, and which stage to go to next for each outcome. Removing the screen now would delete that guidance.

This change moves the guidance into data and shows it in the side pane beside a flow note. It then removes the Flow Map screen, so a pentest flow happens in a note like everything else.

## Decisions the user made

- **Where the guidance shows:** beside the note, in the side pane. It is not written into the note. Flow notes feed client reports, so guidance text must not end up in them.
- **How the pane knows the stage:** it matches the checklist text. The template writes `- [ ] Decode`, and the pane looks up "Decode" among that flow's stage labels. There are no hidden markers in the note.

## Goals

- A note whose properties hold `flow: <key>` shows guidance for the checklist item the cursor is on. This includes notes made from templates before this change, since every template already writes `flow:`.
- Every flow's guidance from the Flow Map screen survives in plain data: 26 flows, 150 stages.
- Branches ("if you see X") read as text, and their target stage is a button that moves the cursor to that checklist item.
- The Flow Map screen and its machinery are removed. Nothing else in the app links to it.

## Non-goals

- Flow Map's progress tracking ("0/2 completed"), outcome profile and recommended next flows. The note's checkboxes are the progress now.
- The decode flow's worked example values (`uryyb` → `hello`) as interactive steps. They stay as text in the guidance.
- Writing new guidance, or editing the existing guidance beyond turning it from screen copy into reference text. One example: "Choose the result that best matches" becomes "Outcomes:".

## Anti-goals

- Guidance text must never be written into the note body or appear in Markdown export, backup or report output.
- No hidden markers or extra properties added to notes.
- The editor must not get slower: the pane updates on cursor-line changes, not on every keystroke's re-render of the whole tree.

## Approaches considered

| | Approach | Trade-off | Outcome |
|---|---|---|---|
| A | Guidance written into the note under each checklist item | Always beside the work, but long notes, and the guidance leaks into reports | Rejected by the user |
| B | Guidance in the side pane, stage found by matching the checklist text | Notes stay plain and older notes work. A renamed item falls back to the flow overview | **Chosen** |
| B′ | Side pane, stage found by hidden `<!-- stage:id -->` markers | Survives renames, but clutters notes and exports, and older notes have none | Rejected |
| C | Render the old screen's story components in the pane | Less copying, but dead buttons and 2,700 lines of screen code kept | Rejected (my call) |

## The design

### 1. Guidance data: `src/data/flowGuidance.js`

One plain object, keyed by flow key and then by stage id (the ids in `FLOWS[key].stages`):

```js
export const FLOW_GUIDANCE = {
  decode: {
    decode: {
      text: 'Start with simple decoding checks. Try ROT, Base64, or the URL Encoder/Decoder tool and see whether the string becomes readable.',
      why: '…',        // from STAGE_GUIDANCE_OVERRIDES, else the default for this kind of stage
      signal: '…',
      outcomes: [      // the stage's choices, with the machine's next stage and feedback
        { when: 'Readable text', next: 'success' },
        { when: 'Still encoded', next: 'decode', note: 'The output still looks encoded. Try another simple decoder and compare the result.' },
      ],
    },
  },
}
```

- **`text`:** the stage's description paragraphs. A description that depended on an earlier choice (for example JWT's `inspect-claims`, which varies by `selectedAction`) is flattened into one sentence per choice: "If you started with alg:none: …".
- **`why` / `signal`:** resolved once, at copy time, from `STAGE_GUIDANCE_OVERRIDES` or `resolveDefaultGuidance`, so the data holds the final text.
- **`outcomes`:** each choice button's label, with the `nextStage` and `feedback` that `flowMapMachine.js` gives for it. Buttons that only navigate ("Continue to attack tests", "Restart") are dropped; a "Continue" becomes `next` with no `when`.
- **Sources:** the 14 data-driven flows come from `EXTENDED_FLOW_STAGE_CONTENT`. The 12 hand-written flows (`login`, `discovery`, `enumeration`, `input`, `api`, `response`, `request`, `authz`, `exploitation`, `info-disclosure`, `session`, `upload`), plus `decode`, are copied by hand from their render functions.
- A test checks coverage: every flow in `FLOWS` has an entry, every non-start stage has `text`, `why` and `signal`, and every `next` names a stage of that flow.

### 2. Finding the stage: `src/vault/flowStage.js`

- `stageAtLine(flowKey, lineText)` takes a line such as `- [ ] Decode`, `- [x] decode` or `* [ ] Decode  `. It returns the stage id whose label matches the item's text, ignoring case and outer spaces, or `null`. Lines that are not checklist items return `null`.
- `stageLines(body, flowKey)` returns a map from stage id to the line number of its checklist item. It skips fenced code, the same way the outline does, and is used to move the cursor to a branch's target.

### 3. Cursor line from the editor

- `NoteEditor` gets an `onCursorLine(lineNumber, lineText)` prop. An `EditorView.updateListener` calls it only when the selection's head moves to a different line, or when that line's text changes.
- Shell keeps `cursor` state ({ noteId, line, text }) for the active note and passes it to `SidePane`. The editor's `apiRef` gains `goToLine(lineNumber)`, which moves the cursor to the end of that line's text, focuses the editor and scrolls the line into view.

### 4. Side pane section: "Flow guidance"

The section is shown only when the note's properties have a `flow` that is a known flow key. It sits first in the pane, above Properties.

```
Flow guidance · Decode a string
Decode                                   ← stage label
Start with simple decoding checks. …     ← text
Why this matters   …
A real signal      …
Outcomes
  Readable text      → [Success]          ← button: go to that checklist item
  Still encoded      → [Decode]  The output still looks encoded. …
```

- **Cursor off a checklist item, or on an unmatched one:** the section shows the flow's summary and its stages as buttons, each going to its checklist item. One line says: "Put the cursor on a checklist item to see its guidance."
- **A target stage with no checklist line** (deleted or renamed): shown as plain text, not a button.
- The styling follows the existing side-pane sections (`rb-side__*`), with no new colours.

### 5. Removing Flow Map

The following goes:

- `src/pages/FlowMap.jsx`, `flowMapMachine.js` and `flowMapStoryContent.jsx`, with their tests;
- `src/components/flow-map/`, `src/styles/pages/FlowMap.css` and `src/utils/flowMapSession.js`;
- the `flow-map` view in `LegacyView`, `workspace.js` and `palette.js`. A saved `flow-map` tab is dropped on load; a test covers this.

What changes elsewhere:

- **Tool pages (`ToolContextPanel`):** the "Resume flow" box and the session flow origin go. The related-flow links become "New note from flow: <label>", which runs the same `flowNote` command the palette uses. `LegacyView` gets that callback from Shell.
- **`src/data/flowMapConfig.js`** stays: templates, the palette and `toolContext` use it. The parts only the screen used, such as the storage keys and stage history, are removed when nothing else imports them.
- **Text that names Flow Map** changes to "flow templates": About, the Welcome note text for new vaults, and the README. ADR-0001's "As built" row for Flow Map becomes "Removed; guidance in the side pane".
- **The `tokens.css` "Flow Map groups" colours** (`--flow-*`) go: only the Flow Map screen uses them. Any check of them in `src/styles/vellum.test.js` goes with them.
- **Tool pages** use Shell's existing `createFlowNote(key)`, which the palette's `flowNote` command already runs. Shell passes it to `LegacyView` as `onNewFlowNote`.

## Constraints

- Startup bundle stays under 145 kB gzip. The guidance data (about 50 kB raw) must load only with the side pane's flow section, through a lazy import, not at startup.
- The coverage limits on vault, backup and export stay met, and `flowStage.js` sits under `src/vault`, so it is covered.
- All copy is in sentence case, matching the rest of the shell.

## Left to the builder

- The exact wording where a choice-dependent description is flattened.
- Whether `outcomes` notes show inline or under the button.
- How the lazy import of `flowGuidance.js` shows while loading. A single "Loading guidance…" line is fine.

## Review focus

1. A checklist line edited by hand, such as `- [ ]Decode`, `-  [ ] Decode ` or a different case, should still match, or fall back to the overview without errors.
2. A note whose `flow:` names a flow that doesn't exist, or whose YAML is broken, shows no guidance section and no error.
3. Two checklists in one note, for example a flow pasted twice: "go to" moves to the first matching line.
4. Fast typing on a checklist line must not re-render the side pane on every keystroke unless that line's text changed.
5. An old browser with a saved Flow Map tab, or Flow Map session-storage keys, opens normally.
