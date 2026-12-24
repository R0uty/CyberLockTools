# Rootbook note safety: trash, history, storage and backup reminders

Status: approved 2026-12-24 ("just dive in").

## Why

Deleting a note is permanent, undo ends when a note closes, the browser may clear the vault, and nothing says a vault was never backed up. For someone's pentest notes, losing work is the worst everyday failure.

## What the user gets

- **Trash.** Delete moves a note to the trash for 30 days, with its images and history. Restore puts it back (`Name 2` when the path is taken). Delete permanently and Empty trash ask first.
- **History.** Each note lists its older versions, up to 50 for 30 days: read, copy, restore, or clear them all. Restoring keeps the current text as a version first.
- **Protected storage.** After the first save, Rootbook asks the browser not to clear its data, and says so when the browser refuses.
- **Backup reminder.** A notice when a vault changed and has had no backup for 14 days; it can be put off for a week.

## Approaches

1. **A separate store, `kept`, for deleted notes and older versions (chosen).** Everything that lists notes stays as it is.
2. **A `deletedAt` mark on the note.** Search, graph, report, export and backup would each have to skip it; one miss puts a deleted finding in a client report. It also keeps the path taken.
3. **Automatic backup files.** A browser cannot write files unasked, and they do not help with one overwritten note.

## Rules

- `kept` holds `{ id, vaultId, noteId, kind: 'deleted' | 'version', at, note }`; database version 4. Older builds cannot open the vault afterwards.
- With the lock on, `note` is sealed like a note. `at` and `kind` stay readable, so expiry needs no decryption, and are bound to the sealed part, so changing them makes the entry unreadable. Turning the lock on or off converts `kept` in the same transaction as the notes. Clear damaged records covers it.
- Deleting is one transaction: the note leaves `notes` and enters `kept`, or nothing changes. Unsaved text is saved first, so the trash holds the latest text.
- A save that changes the text keeps the text it replaces when the last version (or, with none, the note's creation) is 10 minutes old, when the save removes 200 characters or more, or when restoring a version. The save and the version are one transaction.
- A restored note keeps its id, so its history stays with it.
- Images of a note in the trash stay. When it is deleted for good (or expires) the images nothing else uses go with it, unless some note or trash entry cannot be read.
- Covering or cropping an image still deletes the original at once, even if a note in the trash uses it. Versions and trashed notes then show it as missing.
- "Remove unused images" keeps images used in the trash, not those used only in history.
- Expired entries are removed when Rootbook opens, in every vault, and when the trash is opened.
- Backups and exports hold current notes only.
- The last backup time per vault is kept in `meta`, unsealed: `backup:<vaultId>`. Restoring a backup counts as one for the new vault.

## Not included

Comparing versions side by side, searching the trash, deleting whole vaults, history for tool blocks alone, and automatic backup files.
