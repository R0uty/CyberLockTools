# Rootbook phase 0: follow-ups

These items came out of the phase 0 reviews and were deliberately left for later. They are ordered by how likely they are to hurt someone.

## Fix before it matters

- **IndexedDB upgrades.** Today `onblocked` rejects the open, a connection that opens late is never closed, and there is no `onversionchange` handler. This is harmless at DB version 1. Before any version bump, a blocked upgrade would fall back to the memory store, which looks like an empty vault to the user. (`src/vault/indexedDbStore.js`)

## Phase 1 polish

- **Tabs.**
  - Only the active tab is rendered, so legacy pages lose their state when you switch tabs.
  - Legacy pages are still dark inside the light shell.
- **Theme and drawer.**
  - Resolved: the Reading light switch overrides a dark operating system (`data-theme="light"`).
  - The drawer has no Escape key or backdrop to close it.
- **Back button.** It now leaves the app, because browser history was replaced by tabs.
- **File tree.**
  - There is no arrow-key navigation using roving tabindex.
  - `aria-expanded` is set on both the folder item and its toggle.
  - Sorting needs a tie-breaker, and React keys could collide between a note and a folder.
- **Note editor.**
  - Autosaves of the same note can still overlap: a save on note switch can run while an earlier one is in flight.
  - If a closed note's save fails after you have opened that note again, the failed text is never shown. It is kept as a draft, and the draft is dropped when the reopened note next saves successfully.
  - After switching A → B → A, a save from the first visit to A can still be in flight when you rename A in the second visit. `commitRename` does not wait for it, so a late write could restore the old path.
  - A rename in flight blocks the save on page hide, because `flush` returns early while `busyRef` is set.
  - The name flickers when Enter is followed by blur.
  - Renaming to a name that sanitizes to the current one does nothing.
  - Error messages linger.
  - Relative images are blocked in the preview.
  - `<template>` content is not stripped. It is inert today.
- **Side pane.** Dates and `undefined` values render oddly, and the outline shows raw inline Markdown.
- **Startup.**
  - The raw `err.message` is shown to the user.
  - Deleting My vault while the import vault exists brings My vault back on the next start.

## Phase 1b

All 40 tools now have saved adapters, so every tool block saves its input and output in the note.

## Phase 1b review follow-ups

The phase 1b reviews rated these as minor and left them for later.

- **Block card:**
  - A number field's draft stays visible over an outside change until the field loses focus.
  - The card decides whether the saved input changed by comparing `JSON.stringify` output, so it depends on key order.
  - A number field holding the text "12" shows as empty. In the note it is a quoted string.
  - The "Not saved in the note" hint is wrong for a hand-typed secret. It still shows for a secret typed by hand into the note's source, until the next write removes it.
  - Tools that finish later, such as regex, write twice per edit. The input is written first, then the output, so undo can land on input with no output.
- **Adapter loading:**
  - The `loadAdapter` retry after a failed load is untested.
  - Tests change the exported `ADAPTER_LOADERS` directly, because there is no `setLoaders` test hook.
- **Encoders:**
  - ROT treats a non-numeric shift as no shift instead of reporting it.
  - html-entities, ROT and jwt-encode do not wrap their utils in try/catch, so a util that starts throwing would escape `run`.
  - jwt-encode has no test for a JSON `null` payload.
- **Formatters:**
  - The CSV field label is always "Input", even when the input is JSON.
  - The YAML adapter has no try/catch of its own; the util catches internally.
  - The CSV from-JSON large-input test is hard to read.
- **Analyzers:**
  - The diff fields are labelled "Original" and "Updated".
  - The QR size and error-level ranges are written twice, in the adapter and in the preview.
  - A whitespace-only regex replacement still shows a "Replaced" section.
  - Regex starts a new Worker on every keystroke and does not stop the previous one.
  - `asText` is duplicated in `http-headers.js` and `cors.js`, and its object branch is dead.
  - CSP bodies for `None` are untested, and flag ordering is tested only with a trailing flag.
- **Payload generators:**
  - The name fallbacks in `payloadList` (title, description, `Payload n`) are untested.

## Phase 1 review follow-ups

The final phase 1 review rated all of these "can wait".

- **Tool blocks:**
  - A note that starts with a tool block opens with the raw source showing, because the cursor starts at 0 and the cursor-inside check is inclusive. The same thing happens when a block is inserted directly above another tool block: that next block shows raw until the cursor moves.
  - Each keystroke in a card is its own undo step. Switch the block-write `userEvent` to `input.type.tool` so typing groups, and update the test that pins `input.tool`.
  - The first render of a card is asynchronous, so CodeMirror can measure a stale height. Consider `estimatedHeight`.
  - A nested YAML value in a block's input shows as `[object Object]`, and editing that field flattens it. Consider making such fields read-only.
  - A select whose saved value is not among its options shows the first option.
  - A refused `writeBlock` is silent.
  - Inserting a block while the cursor is inside another fenced block splits that block. Undo restores it.
- **Adapters:**
  - base64 encode spreads the bytes into `String.fromCharCode`. Above about 100k characters it throws, and the user sees "Invalid Base64 input".
- **Embedded tools:**
  - `EmbedBoundary` has no test and does not log in `componentDidCatch`.
  - Embedded tools keep their own localStorage.
- **Palette:**
  - After a command that opens a tab, focus falls to `body`.
  - Tab is not trapped inside the dialog, although it sets `aria-modal`.
  - New note is listed even when there is no vault.
  - With a note open, the empty-query cap of 50 hides Tools, Views and New note.
- **Live preview:**
  - `.rb-md-quote` padding ties with `.cm-line { padding: 0 }` on specificity.
  - Setext headings and h4–h6 have their marks hidden but get no styling.
  - The quote border has a gap on fenced lines inside a quote.

## Store contract

- `putNote` does not check that the vault exists. It also lets a note id move between vaults silently.
- `createVault` with a duplicate id overwrites the existing vault.
- In IndexedDB, a `putNote` with no `vaultId` skips the unique path index.
- Paths are unique case-sensitively, but `createNote` checks case-insensitively. This will matter for file export.
- A loaded view tab's `category` is not type-checked.
- `crypto.randomUUID` needs a secure context, so plain http on a LAN IP fails at startup.

## Test gaps

- **Store contract:**
  - Invalid-path rejection is not pinned.
  - Nothing checks that a failed transaction that is not a constraint error still rejects.
  - The fallback tests skip `onerror` and `onblocked`.
- **Migration:** the content of a snapshot that had undefined keys is not asserted.
- **File tree:** the test that presses Enter only checks the call count.
- **Note editor:** the `console.error` on unmount is untested.
- **Shell:**
  - The `useVault` deleted-ids and `Untitled N` naming are untested.
  - Middle-click on a tab is untested.
  - Pruning tabs on a vault switch is untested.
  - The LegacyView callbacks are untested.
- **Startup:** the `listVaults` and `createVault` rejection paths are untested.

## Phase 2a review follow-ups

- Links inside HTML comments, indented code and multi-line code spans count for backlinks and rename but do not render as links.
- linkNameFor can produce an ambiguous bare name for two root notes differing only by case.
- A `[[link|alias]]` inside a GFM table cell is cut at the `|`.
- A link whose target contains a backtick is not clickable in the preview.
- In the editor, a plain click on a link opens it, so the mouse cannot place the caret inside link text.
- Accepting a completion mid-word (`[[Re|con]]`) leaves the rest of the word after the inserted `]]`.
- Renaming does not rewrite the renamed note's own links to itself, or notes with an unsaved draft.
- When a rename makes the renamed note shadow another note, the renamed note's own link to that other note becomes a link to itself, with no alert.
- If one link in a note cannot be rewritten safely on rename, none of that note's links are rewritten; the note is counted once in the alert.
- A rename can overwrite a closed note whose save is still in flight, losing that newer text (narrow race; fix by re-reading each note just before writing or awaiting hand-off saves).
- Escaped `\[\[x]]` and entity-encoded brackets still render as links in the preview.
- Creating or renaming a note so that its shorter path takes over an existing bare `[[Name]]` (including a link that was missing before) retargets it silently.

## Phase 2b review follow-ups

- Preview checkboxes are read-only.
- Templates hold no stage advice or follow-up flow suggestions.
- Switching vaults while a flow note is being created still creates it in the old vault and can briefly show a stale tab in the new one (same gap as creating a note or clicking a missing link).
- A forged task marker span pasted as HTML loses its inner text in the preview.
- Ctrl/Cmd+Enter toggles only the main cursor's line.
- The editor checkboxes cannot be reached with Tab (Tab indents); Ctrl/Cmd+Enter is the keyboard path.
- Tool blocks show as plain code in the preview, and pasted textarea, select and button elements still render enabled.

## Vellum redesign follow-ups

- Dark Vellum ("by lamplight") shipped: it follows the system, and the Reading light switch (Light, System, Lamplight) overrides it. Browsers without `light-dark()` get light Vellum.

## Report export follow-ups

- Screenshot attachments in notes: done 2026-12-24, see `docs/superpowers/specs/2026-12-24-rootbook-note-images-design.md`.
