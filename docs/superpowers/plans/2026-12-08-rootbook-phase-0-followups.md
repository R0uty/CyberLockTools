# Rootbook phase 0: follow-ups

These items came out of the phase 0 reviews and were deliberately left for later. They are ordered by how likely they are to hurt someone.

## Fix before it matters

- **IndexedDB upgrades.** Today `onblocked` rejects the open, a connection that opens late is never closed, and there is no `onversionchange` handler. This is harmless at DB version 1. Before any version bump, a blocked upgrade would fall back to the memory store, which looks like an empty vault to the user. (`src/vault/indexedDbStore.js`)

## Phase 1 polish

- **Tabs.**
  - Only the active tab is rendered, so legacy pages lose their state when you switch tabs.
  - Legacy pages are still dark inside the light shell.
- **Theme and drawer.**
  - There is no `data-theme="light"` override for users whose operating system is dark.
  - The drawer has no Escape key or backdrop to close it.
- **Back button.** It now leaves the app, because browser history was replaced by tabs.
- **File tree.**
  - There is no arrow-key navigation using roving tabindex.
  - `aria-expanded` is set on both the folder item and its toggle.
  - Sorting needs a tie-breaker, and React keys could collide between a note and a folder.
- **Note editor.**
  - Autosaves of the same note can still overlap: a save on note switch can run while an earlier one is in flight.
  - If a closed note's save fails after you have opened that note again, its text is kept as a draft but only shown the next time you open the note.
  - The name flickers when Enter is followed by blur.
  - Renaming to a name that sanitizes to the current one does nothing.
  - Error messages linger.
  - Relative images are blocked in the preview.
  - `<template>` content is not stripped. It is inert today.
- **Side pane.** Dates and `undefined` values render oddly, and the outline shows raw inline Markdown.
- **Startup.**
  - The raw `err.message` is shown to the user.
  - Deleting My vault while the import vault exists brings My vault back on the next start.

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
