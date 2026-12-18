# Rootbook vault lock: notes encrypted at rest (phase 3a, part 2)

Status: written 2026-12-17. The user said "just dive in", so every call below is mine and can be overturned.
Builds on: `docs/security/threat-model.md` (first known gap: the vault in IndexedDB is plain text at rest), the vault store (`src/vault/store.js`, `src/vault/indexedDbStore.js`), the backup crypto (`src/backup/backupFile.js`).

## Why

Every note, path and vault name sits in IndexedDB as plain text. Anyone who copies the browser profile, images the disk, or uses another account on the machine with access to the profile can read client data. The lock encrypts it, so with Rootbook closed or locked the notes are ciphertext.

## Goals

1. **Opt-in lock, one for the whole browser.** "Lock notes with a passphrase" covers every vault in this browser. Users who never turn it on see no change.
2. **Turning it on:** choose a passphrase (twice, at least 12 characters, same rules and hint as backup), save a recovery key shown once, then every vault and note is encrypted in place. The dialog offers "Back up vault" first and says plainly that losing both the passphrase and the recovery key loses every note in this browser.
3. **Unlocking:** when the lock is on, Rootbook opens on an unlock screen, before any vault is read. Passphrase or recovery key. After a recovery-key unlock, the user is asked to set a new passphrase.
4. **Locking:** "Lock now" in the vault area and the palette; automatic after a period with no activity (5, 15 or 60 minutes, or never; default 15). Locking saves pending edits, then reloads the page, which clears every decrypted copy (React state, editor, search, graph layout cache).
5. **Managing:** change passphrase, show a new recovery key (the old one stops working), change the auto-lock time, turn the lock off (needs the passphrase; decrypts everything in place).
6. **Everything else keeps working while unlocked:** editor, autosave, tree, search, graph, reports, backup and restore (a restore into a locked store is encrypted like any write).

## Non-goals

- Passkeys or the WebAuthn PRF extension to unlock (uneven browser support; a later unlock method can wrap the same key).
- A lock per vault.
- Encrypting `sessionStorage` (Flow Map session, per tab, cleared when the tab closes) or the workspace in `localStorage` (tab ids and tool titles only, no note content).
- Protection while the vault is unlocked: someone at the open app, malware, extensions.

## Anti-goals

- No new dependency. WebCrypto only.
- A crash or closed tab during turn-on or turn-off must leave the data either all plain or all encrypted, never mixed and never lost.
- No key or passphrase in `localStorage`, `sessionStorage`, IndexedDB (other than wrapped), logs, or the URL.
- No silent fall back to the unsaved memory store because another tab holds the database open.
- Startup JS stays ≤ 145 kB gzip. The setup and management dialog loads on demand; the unlock screen is small.

## Approaches

1. **Key hierarchy in the existing IndexedDB store (chosen).** A random secret, wrapped by keys derived from the passphrase and the recovery key, encrypts each record. The store encrypts and decrypts at its edges, so the shell and editor do not change. Changing the passphrase only re-wraps.
2. **Key derived straight from the passphrase.** Simpler, but changing the passphrase re-encrypts everything, and there is no room for a recovery key or a later passkey.
3. **Encrypt the whole database as one blob.** Every autosave would rewrite the whole vault. Too slow past a few hundred notes.

## Design

### Keys

- On turn-on, generate a random 64-byte **vault secret**. Bytes 0–31 import as a non-extractable AES-256-GCM **data key**; bytes 32–63 as a non-extractable HMAC-SHA256 **path key**.
- The secret is wrapped twice with AES-256-GCM: by a key from PBKDF2-SHA256 over the NFC passphrase (600,000 iterations, random 16-byte salt), and by a key from PBKDF2 over the recovery key (same settings, its own salt).
- **Recovery key:** 20 random bytes as 32 Crockford base32 characters in 8 groups of 4 (`7K3M-…`). Typing is case-insensitive; dashes and spaces are ignored; I/L read as 1 and O as 0.
- The secret's bytes and the derived keys live only in memory while unlocked and are never written anywhere.

### Lock record

`meta['lock']`, in the clear: `{ version: 1, iterations, passphrase: { salt, iv, wrapped }, recovery: { salt, iv, wrapped }, autoLockMinutes, check }` (base64 strings). `check` is the data key's encryption of a fixed string, so a wrong passphrase is told apart from damage. Each wrap uses AES-GCM additional data `rootbook-lock:v1:passphrase` or `rootbook-lock:v1:recovery`. `iterations` must be 100,000 to 10,000,000 (the backup file's range): a record outside it is "The lock data is damaged." and `createLock` refuses to make one. Tests lower the floor with `allowWeakIterationsForTests(true)` from `src/test/setup.js` (Vitest `setupFiles`); the app never calls it.

### Records when locked

- Vault: `{ id, iv, blob }`; blob encrypts `{ name, kind, createdAt }`.
- Note: `{ id, vaultId, pathMac, iv, blob }`; blob encrypts `{ path, body, createdAt, updatedAt }`. Any extra note fields go in the blob too.
- `pathMac` = base64 HMAC(path key, `vaultId + "\n" + normalisedPath`). A new unique index `vault_pathMac` on `[vaultId, pathMac]` keeps path uniqueness in the database, so `PATH_TAKEN` works as now. Database version 2 adds the index; plaintext records have no `pathMac` and encrypted ones no `path`, so each index skips the other kind.
- AES-GCM additional data for a blob: `rootbook:v1:vault:<id>` or `rootbook:v1:note:<id>:<vaultId>`, so a blob cannot be moved to another record.
- `meta` values other than `lock` stay in the clear and must never hold user content (today they hold only the Lab Notes migration marker).
- `listVaults` and `listNotes` decrypt and sort in JavaScript. All encryption and hashing happens before an IndexedDB transaction opens (an await on WebCrypto would auto-commit it).
- A record that will not open is skipped, not fatal: listings return the readable ones and the store counts the rest (`damagedCount()`); the shell says once "Some notes could not be decrypted and are hidden." Turning the lock off refuses ("Some notes cannot be decrypted. Remove them in Lock settings, then turn the lock off.") while any record will not open, so nothing is dropped silently. Lock settings scans every record (`findDamaged`), says how many will not decrypt, and after a confirmation removes them (`removeDamaged`, one transaction that checks the lock is still this session's and skips any record rewritten since the scan). A damaged vault that still holds readable notes is replaced, under the same id, by a vault named "Recovered notes". Both refuse with LOCK_CHANGED when the stored lock is no longer the one this session unlocked, so a stale tab never reports every record as damaged. A backup says how many of the vault's notes it left out. (Added 2026-12-19.)
- Every encrypted write checks, in its own transaction and with a plain read, that the stored lock's `check` is the one the session unlocked (`session.lockId`); else it aborts with `LOCKED_ELSEWHERE`. So a tab that missed the reload after the lock was turned off and on again with a new secret cannot write records sealed under the old one. Rewraps keep `check`.

### Turn on, turn off, change

- **Turn on:** read everything, encrypt it all in memory, then one readwrite transaction over `vaults`, `notes` and `meta` replaces every record and writes `lock`. If it fails, nothing changed.
- **Turn off:** unlock, decrypt it all in memory, one transaction writes plain records and deletes `lock`.
- **Change passphrase / new recovery key / auto-lock time:** rewrite `lock` only.
- After any of these, every other Rootbook tab reloads (BroadcastChannel `rootbook-lock`), so no tab keeps writing in the old mode. Locking also locks every tab.

### Old Lab Notes data

Turning the lock on first imports any Lab Notes case in `localStorage` that is not yet in the vault (same conversion as the first migration, into the Lab Notes vault), then removes `lab-workspace-cases`. While the lock is on, the old Lab Notes page cannot save snapshots (they would be plain text); it says why and suggests a note instead.

### Opening the database

- The store closes its connection on `versionchange`, so a newer tab can upgrade.
- A blocked open shows "Rootbook is open in another tab with an older version. Close it and reload." and no longer falls back to the memory store. Missing IndexedDB still falls back as now.

### Startup

`openVaultStore` resolves to a store as now, or, when `lock` exists, a locked handle `{ locked: true, unlock(secretText) }`. App shows the unlock screen for a locked handle and runs the rest of boot (default vault, Welcome note, Lab Notes migration) only after unlock.

### Wording

- Unlock errors: "Wrong passphrase." / "Wrong recovery key." The lock record has a check value, so these are distinguishable from "The lock data is damaged."
- Turn-on warning: "If you lose both your passphrase and your recovery key, every note in this browser is gone for good. Rootbook cannot recover it."

## Left to the builder

Dialog layout (Vellum plate, like the backup dialog), where Lock now sits in the vault area, idle detection details (pointer, key and focus events; check on `visibilitychange`), the exact help text, test seams (iteration count, clock).

## Threat model changes

Mark the at-rest gap as closed when the lock is on, and add: data written before turn-on can survive on disk until the browser compacts its storage; the lock does not protect an unlocked session; auto-lock depends on the tab running; record counts, sizes, ids and which vault a note belongs to stay visible.
