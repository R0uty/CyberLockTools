# Note revisions Implementation Plan

> Executed inline (native), one commit per task, TDD.

**Goal:** Notes carry a revision; stale saves are refused and kept as conflict copies; tabs tell each other about changes.

**Spec:** docs/superpowers/specs/2026-12-20-rootbook-note-revisions-design.md

## Global Constraints

- Error code `CONFLICT`, message `This note was changed in another tab.`
- Channel name `rootbook-notes`, message `{ type: 'notes', vaultId }`, nothing else.
- Conflict copy path: same folder, `<title> (conflict YYYY-MM-DD HHmm).md`, then ` 2`, ` 3`… on a clash.
- Missing `rev` counts as 0. A new note is stored with `rev: 1`.
- Startup JS stays under 145 kB gzip.

## Review Focus

- Two quick autosaves in a row must not clash with each other (saves are queued, base rev comes from the last save).
- A refreshed list that arrives before our own save returns must not revert the editor (adopt only a strictly newer rev).
- The note deleted in another tab while it has unsaved text: the text survives as a conflict copy.
- Locked vault: `rev` survives lock on and lock off.
- Closed-note drafts save against the revision they were typed on, not the latest one.

### Task 1: Store revisions (memory + IndexedDB plain + encrypted, lock carry-over)
Files: `src/vault/store.js`, `src/vault/indexedDbStore.js`, `src/vault/lockCrypto.js`, `src/vault/storeContract.js`, `src/vault/lockLifecycle.test.js`.
Contract tests: new note gets rev 1; update returns rev+1; stale rev rejects `CONFLICT` and leaves the record; rev>0 on a missing record rejects `CONFLICT`; legacy record without rev accepts a note without rev. Lock test: rev survives enable then disable.

### Task 2: Tab channel and useVault
Files: `src/vault/noteChannel.js` (+test), `src/shell/useVault.js` (+test).
`createNoteChannel()` → `{ announce(vaultId), subscribe(fn) → unsubscribe }`, no-op without BroadcastChannel. useVault announces after each successful write and refreshes on a message for its open vault.

### Task 3: Conflict copy helper
File: `src/vault/conflict.js` (+test). `conflictPath(path, date, n = 1)`.

### Task 4: Pane and shell
Files: `src/shell/NotePane.jsx`, `src/shell/Shell.jsx` (+tests).
Pane: base rev ref, queued saves, adopt strictly newer rev when nothing pending, send base rev on close and with drafts (`draftRev` prop, `keepUnsaved` target carries base rev). Shell: `saveNote` handles `CONFLICT` by writing the conflict copy and showing the notice, resolving `{ ...stored, conflict: { copyTitle, deleted } }`; a repeat clash against the same stored revision updates that copy without a second notice; draft revs kept; rename sends the base revision.

### Task 5: Docs and browser check
Threat model line, README sentence, two-tab check in the browser pane.
