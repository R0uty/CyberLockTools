# Note revisions and two-tab safety

**Date:** 2026-12-20
**Status:** Approved (scope A, chosen by the owner on 2026-12-20)

## Why

When the same note is open in two tabs, the last save wins, and nothing tells you the other tab's text was lost. Sync (phase 3b) turns "two tabs" into "two devices". The note store needs to notice that a note changed since you loaded it before sync can be built on top of it.

## Goals

- Never overwrite a newer version of a note without noticing.
- Never drop text you typed: if your edit clashes, it is kept as a separate note.
- When another tab changes a note you have open and you have no unsaved edits, show the new text.

## Non-goals

- Deletion markers (tombstones). A deleted note still disappears. Their format waits for the sync design, which ties them to the per-vault manifest in ADR-0002.
- Merging two versions line by line.
- Live updates of the vault list (a vault created in another tab still needs a reload).

## Approaches considered

- **A. Revisions, tab messages and conflict copies now; deletion markers later (chosen).** Fixes the bug you can hit today with the least change to backup, restore, export and lock.
- **B. A plus deletion markers now.** Nothing visible changes today, but every path that reads or rewrites records has to carry the markers, in a format the sync design has not fixed yet.

## Design

**Revision number.** Every note record carries `rev`, a whole number. A record written before this change counts as `rev: 0`. `putNote(note)` compares `note.rev` (missing counts as 0) with the stored record:

- Stored record exists and its `rev` differs: reject with code `CONFLICT`.
- No stored record and `note.rev > 0`: the note was deleted since it was loaded; reject with `CONFLICT`.
- Otherwise write it with `rev` set to the stored `rev + 1` (1 for a new note) and return it.

The check and the write happen in one IndexedDB transaction. In a locked vault, `rev` sits in plain text on the record next to the sealed blob, so the check needs no decryption inside the transaction. Lock on and off carry `rev` across. Backup and restore do not: a restored vault is new, so its notes start at 1.

**Tabs tell each other.** After a write, `useVault` posts `{ vaultId }` on a `BroadcastChannel` named `rootbook-notes`. No note text, title or path is sent. A tab with that vault open reloads its note list. Where `BroadcastChannel` is missing, nothing is sent and the rest still works.

**The open note.** The note pane remembers the revision its text is based on, and queues saves so two never run at once.

- The list brings a newer revision and the pane has no unsaved text: the pane shows the new text.
- The pane has unsaved text and saves against an old revision: the store rejects it with `CONFLICT`.

**Conflict copy.** On `CONFLICT`, the shell saves the clashing text as a new note in the same folder, named `<title> (conflict YYYY-MM-DD HHmm).md` in local time (" 2", " 3" on a clash). It then shows a notice, such as: “Recon” was changed in another tab. Your version was saved as “Recon (conflict 2026-12-20 1403)”. If the note was deleted, the notice says deleted. The pane then shows the stored version. If the copy itself cannot be saved, the text stays unsaved and marked, as any failed save does today. Text typed on while the clashing save ran clashes again with the same stored version; it updates that same copy, with no second notice.

The same applies to:

- text saved when a note is closed, and
- drafts of closed notes. Each draft keeps the revision it was based on.

A rename sends the pane's base revision too, so renaming over a newer version fails with the conflict message instead of overwriting it. Only the open note can be renamed, so the link rewrites in other notes never meet unsaved text in this tab.

## Threat model note

In a locked vault, someone with the disk can now read each note's revision number, which is how many times it was saved. It is not authenticated. Changing it only causes a spurious conflict copy or a missed conflict. It can never leak or corrupt note text.

## Left to the builder

- Exact wording of the notice beyond the pattern above.
- Where the conflict-copy name helper lives.
