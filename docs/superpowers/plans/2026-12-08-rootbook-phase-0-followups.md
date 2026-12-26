# Rootbook phase 0: follow-ups

These items came out of the phase 0 reviews and were deliberately left for later. They are ordered by how likely they are to hurt someone. Fixed items are removed; the last pass over the editor and command palette was on 2026-12-27.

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
  - A rename in flight blocks the save on page hide, because `flush` returns early while `busyRef` is set.
  - The name flickers when Enter is followed by blur.
  - Renaming to a name that sanitizes to the current one does nothing.
  - Error messages linger.
  - Relative images are blocked in the preview.
  - `<template>` content is not stripped. It is inert today.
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
  - The first render of a card is asynchronous, so CodeMirror can measure a stale height. Consider `estimatedHeight`.
  - A refused `writeBlock` is silent.
- **Embedded tools:**
  - `EmbedBoundary` has no test and does not log in `componentDidCatch`.
  - Embedded tools keep their own localStorage.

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
- Renaming does not rewrite the renamed note's own links to itself, or notes with an unsaved draft.
- When a rename makes the renamed note shadow another note, the renamed note's own link to that other note becomes a link to itself, with no alert.
- If one link in a note cannot be rewritten safely on rename, none of that note's links are rewritten; the note is counted once in the alert.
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
