# Images in notes

Date: 2026-12-24. Status: built on branch `feat/note-images`. The user chose "just dive in", so the calls below are the builder's.

## Why

Pentest evidence is often a screenshot. Notes and the client report could hold text only.

## What it does

- Paste or drop an image into a note, or use **Add image**. The editor and the preview show it.
- The client report shows it, in the PDF and in the downloaded Markdown (a zip when there are images).
- Backups, restores, the Markdown export and the vault lock all cover images.

## Decisions

- **Storage:** its own IndexedDB store, `images` (database version 3), keyed `[vaultId, name]`. Bytes are kept out of note text, because the app holds every note's text in memory and rewrites it on each save.
- **Names are random** (`img-<32 hex>.png`). The name stays readable under the lock, so it never carries the original file name. That goes into the alt text, which is part of the note.
- **Images never change.** They are added or deleted, so comparing names is enough to notice a change.
- **In a note:** `![caption](attachments/img-….png)`, matched strictly. Any other relative or remote image stays blocked, so nothing is ever requested from a server.
- **Formats:** PNG, JPEG, GIF and WebP, decided by the first bytes and not by the claimed type. No SVG (it can carry scripts). 10 MB each.
- **Vault lock:** each image is sealed with AES-256-GCM, bound to its vault and name. Turning the lock on or off converts images in the same transaction as the notes.
- **Backup:** a vault with images is written as format version 2, so an older Rootbook refuses it instead of silently losing the images. Without images it is still version 1. Only images a note uses are included. The size limit goes from 100 MB to 250 MB.
- **Restore** checks every image as if it had just been pasted.
- **Deleting a note** deletes the images no other note uses. **Remove unused images** in the command palette clears the rest. Nothing is removed automatically.

## Approaches considered

- **Images inside the note text (`data:` URLs):** no new storage, but every save, search and vault load would carry the bytes.
- **Separate store (chosen).**
- **Files on disk (OPFS):** better for very large vaults, but the lock could not convert notes and images in one transaction.

## Not included

Cropping, annotating or blurring, resizing, other attachment types, and sync.
