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

Phase 1 ships saved adapters for six tools: JWT Debugger, JSON Formatter, Base64, URL Encoder, Timestamp Converter and Reverse Shell Generator. The other 34 tools render inside a `tool:<slug>` block as the embedded tool, and nothing they do is saved in the note yet. Each one needs a saved adapter:

- ROT (`rot`)
- HTML Encoder (`html-entities`)
- Hash Generator (`hash`)
- JWT Encoder (`jwt-encode`)
- YAML Formatter (`yaml`)
- Markdown Preview (`markdown`)
- XML Formatter (`xml`)
- SQL Formatter (`sql-format`)
- CSV Formatter (`csv`)
- Color Converter (`color`)
- CSS Beautifier (`css`)
- Number Base Converter (`number-base`)
- UUID Generator (`uuid`)
- Password Generator (`password`)
- QR Code Generator (`qr`)
- Cron Parser (`cron`)
- Regex Tester (`regex`)
- Text / JSON Diff Viewer (`diff`)
- HTTP Headers Parser (`http-headers`)
- CSP Generator & Analyzer (`csp`)
- CORS Analyzer (`cors`)
- XXE Generator (`xxe`)
- XSS Generator (`xss`)
- SQL Injection Generator (`sqli`)
- NoSQL Injection Generator (`nosqli`)
- GraphQL Injection Generator (`graphql`)
- SSTI Generator & Analyzer (`ssti`)
- HTTP Parameter Pollution Generator (`hpp`)
- SSRF Generator (`ssrf`)
- Command Injection Generator (`cmdi`)
- LDAP Injection Generator (`ldapi`)
- Path Traversal Generator (`path-traversal`)
- IP Subnet Calculator (`subnet`)
- Text to DSL (`dsl`)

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
  - revshell inherits `String.replace` `$`-patterns from `generatePayload` (for example `$&` in LHOST).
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
