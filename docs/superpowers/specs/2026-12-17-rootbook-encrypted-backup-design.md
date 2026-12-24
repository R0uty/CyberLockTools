# Rootbook encrypted vault backup (phase 3a)

Status: written 2026-12-17. The user said "just dive in", so every call below is mine and can be overturned.
Builds on: ADR-0001 phase 3, `docs/security/threat-model.md` (read it first), the vault store (`src/vault/store.js`).

## Why

A vault lives in one browser on one machine. Clearing site data, a new laptop or a broken disk loses every note, and there is no way to move a vault to another device. Phase 3 in ADR-0001 is accounts plus end-to-end encrypted sync, but that needs a server the owner has to choose, host and pay for. An encrypted backup file needs no server, keeps the "nothing leaves your browser unencrypted" promise, and is the same encryption format the sync server would store later. So it comes first.

## Goals

1. **Back up vault:** from the vault area or the palette, choose a passphrase (typed twice, at least 12 characters) and download one file, `Rootbook backup <YYYY-MM-DD>.rootbook` (the date only, never the vault name), holding every note of the open vault, encrypted.
2. **Restore backup:** choose a `.rootbook` file, type its passphrase, and get it back as a **new** vault, named from the backup (with " (restored)" added if that name is taken). It never overwrites or merges into an existing vault. Available with or without a vault open.
3. Before the first backup, the dialog says plainly that a lost passphrase cannot be recovered.
4. Clear failures: wrong passphrase or damaged file ("Wrong passphrase, or the file is damaged."), not a Rootbook backup, a newer format version, a file over 100 MB.
5. The file format is documented and versioned, so a later version can add Argon2id or sync without breaking old files.

## Non-goals

- Sync, accounts, passkeys, a server (phase 3b).
- Merging a backup into an existing vault, or restoring single notes.
- Encrypting the vault at rest in the browser (a known gap, threat model).
- Automatic or scheduled backups, reminders, saving to a folder with the File System Access API (Chromium only).
- Backing up every vault at once.

## Anti-goals

- No new dependency. WebCrypto only; `crypto-js` is not used for this.
- Not on the startup path: the backup code and dialog load when first opened. Startup JS stays ≤ 145 kB gzip.
- No passphrase or key stored anywhere, logged, or kept after the dialog closes.
- A restore must never change or delete existing notes.

## Approaches

1. **Encrypted backup file, download and upload (chosen).** Works in every browser, no server, and the format carries over to sync.
2. **Server sync with passkeys, as ADR-0001 sketches.** The real goal, but it needs hosting the owner must pick and pay for, plus a recovery design. Deferred to phase 3b.
3. **Plain Markdown folder export.** Useful, and the ADR promises it, but unencrypted client data on disk is exactly the risk the threat model names. It can come later as a separate, clearly labelled export.

## File format (version 1)

Version 2 (2026-12-24) adds images, and the size limit is now 250 MB: see `2026-12-24-rootbook-note-images-design.md`.

A UTF-8 JSON file:

```json
{
  "format": "rootbook-backup",
  "version": 1,
  "kdf": { "name": "PBKDF2", "hash": "SHA-256", "iterations": 600000, "salt": "<base64, 16 bytes>" },
  "cipher": { "name": "AES-GCM", "iv": "<base64, 12 bytes>" },
  "data": "<base64 ciphertext>"
}
```

- Key: PBKDF2-SHA256 over the passphrase (UTF-8, NFC-normalised), with the salt and iterations above, giving a 256-bit AES-GCM key.
- Additional data: the UTF-8 bytes of `JSON.stringify` of the header **without** `data`, with keys in the order shown. Changing any field the format defines makes decryption fail; unknown extra fields are ignored.
- Plaintext: UTF-8 JSON `{ "vault": { "name", "kind", "createdAt" }, "notes": [{ "path", "body", "createdAt", "updatedAt" }], "exportedAt" }`. Note and vault ids are not stored.
- Reading accepts only `format: "rootbook-backup"`, `version: 1`, `kdf.name: "PBKDF2"` with `hash: "SHA-256"`, iterations from 100,000 to 10,000,000, a 16-byte salt and a 12-byte IV. Anything else is rejected before any key is derived.

## Restore rules

- The vault is created with `kind` from the backup if it is one of `engagement`, `ctf` or `personal`, else `personal`.
- Each note gets a new id and goes through `putNote` as usual, so paths are normalised. A note whose path is invalid, whose body is not a string, or whose path repeats an earlier one is skipped. The result says "Restored 41 notes. Skipped 2." when any were skipped.
- `createdAt` comes from the backup when it is a valid ISO date; `updatedAt` becomes the restore time (`putNote` sets it).
- If a step fails partway, the new vault is left with what was written and the message says so; existing vaults are untouched.

## Left to the builder

Dialog layout (Vellum plate, like the palette), where the two buttons sit in the vault area, the wording of help text, how passphrase suggestions are shown (or not), test seams such as an injectable iteration count.
