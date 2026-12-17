# Encrypted Vault Backup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Back up the open vault to one passphrase-encrypted `.rootbook` file, and restore such a file as a new vault.

**Architecture:** A pure file-format module (`src/backup/backupFile.js`) encrypts and decrypts with WebCrypto. A payload module (`src/backup/vaultBackup.js`) turns a vault plus notes into the plaintext payload and restores a payload into the store as a new vault. A lazy `BackupDialog` in the Shell drives both from the vault area and the palette.

**Tech Stack:** React 19, Vite, Vitest (node and jsdom environments both have `crypto.subtle`), Testing Library, Vellum tokens. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-17-rootbook-encrypted-backup-design.md` (format, restore rules, copy). Threat model: `docs/security/threat-model.md`.

## Global Constraints

- WebCrypto (`crypto.subtle`) only. Do not import `crypto-js` in `src/backup/`. No new dependency.
- AES-256-GCM, a fresh random 12-byte IV per encryption; PBKDF2-SHA256, 600,000 iterations by default, random 16-byte salt; passphrase NFC-normalised before UTF-8 encoding.
- The file header, minus `data`, is the AES-GCM additional data, serialised as `JSON.stringify({ format, version, kdf: { name, hash, iterations, salt }, cipher: { name, iv } })` in exactly that key order.
- Reading accepts only `format "rootbook-backup"`, `version 1`, `PBKDF2`/`SHA-256`, iterations 100,000–10,000,000, 16-byte salt, 12-byte IV; anything else is rejected before deriving a key. Files over 100 MB (100 × 1024 × 1024 bytes) are rejected before reading.
- Passphrase minimum 12 characters (after NFC, counted as `[...str].length`).
- Restore always creates a new vault with new note ids; it never changes or deletes existing data.
- No passphrase or key in storage, logs, state that outlives the dialog, or the file.
- Backup code and dialog load lazily; startup entry JS stays ≤ 145 kB gzip.
- Copy (exact): buttons and palette commands "Back up vault" and "Restore backup"; dialog headings the same; warning "If you lose this passphrase, nobody can open this backup. Rootbook cannot recover it."; errors "Wrong passphrase, or the file is damaged.", "This is not a Rootbook backup.", "This backup was made by a newer version of Rootbook.", "This file is too large to restore (over 100 MB).", "Passphrases do not match.", "Use at least 12 characters."
- Vellum and Lamplight tokens only; EB Garamond never below 15px; keyboard reachable; visible in forced colours.

## Review Focus

1. A tampered file (one header field changed, or one byte of `data` flipped) must fail with the wrong-passphrase message, never decrypt to altered content. Test in Task 1.
2. Restoring the same backup twice, or a backup whose vault name already exists: two separate vaults, the second named "<name> (restored)", then "<name> (restored 2)"; nothing existing changes. Test in Task 2.
3. A hostile or hand-edited payload (non-array `notes`, a note with `../x` path, a numeric body, a duplicate path, a 0-note vault): restores what is valid, reports the skipped count, never throws an unhandled error. Test in Task 2.
4. Passphrase with non-ASCII (é composed vs decomposed) opens the backup either way. Test in Task 1.
5. Closing the dialog mid-derivation or after an error leaves no passphrase in the DOM or state; reopening shows empty fields. Test in Task 3.

---

### Task 1: Backup file format

**Files:**
- Create: `src/backup/backupFile.js`
- Test: `src/backup/backupFile.test.js`

**Interfaces:**
- Produces:
  - `BACKUP_FORMAT = 'rootbook-backup'`, `BACKUP_VERSION = 1`, `DEFAULT_ITERATIONS = 600000`, `MAX_BACKUP_BYTES = 100 * 1024 * 1024`, `MIN_PASSPHRASE = 12`.
  - `async encryptBackup(payload: object, passphrase: string, { iterations = DEFAULT_ITERATIONS } = {}) -> string` (the file text, JSON as in the spec).
  - `async decryptBackup(text: string, passphrase: string) -> object` (the payload).
  - `passphraseProblem(passphrase: string, confirm?: string) -> string | null`: returns the exact "Use at least 12 characters." or "Passphrases do not match." copy, or null. `confirm` is checked only when given.
  - Errors thrown by `decryptBackup` are `Error`s with `code`: `'NOT_BACKUP'` (not JSON, wrong `format`, malformed header), `'NEWER_VERSION'` (`version` > 1), `'BAD_PASSPHRASE'` (decryption fails, or the decrypted bytes are not a JSON object). Their `message` is the spec copy for that case.
  - `encryptBackup` throws `code 'WEAK_PASSPHRASE'` when `passphraseProblem(passphrase)` is non-null.

- [ ] **Step 1: Failing tests** (use `iterations: 100000`, the lowest accepted count, in tests; PBKDF2 at that count takes about 10 ms under Vitest):
  - Round trip: `decryptBackup(await encryptBackup(p, pw, {iterations:100000}), pw)` deep-equals `p`.
  - The file parses as JSON with `format`, `version: 1`, `kdf.iterations: 100000`, a base64 salt that decodes to 16 bytes, an IV that decodes to 12 bytes; the file text does not contain any note path or vault name from `p`.
  - Two encryptions of the same payload give different `salt`, `iv` and `data`.
  - Wrong passphrase → rejects with code `BAD_PASSPHRASE`.
  - Tampering → `BAD_PASSPHRASE`: change `kdf.iterations` to 100001 with the salt kept; change `cipher.iv`'s last character; flip one byte of decoded `data`.
  - `NOT_BACKUP` for `'hello'`, `'{}'`, `{"format":"other"}`, a header with an 8-byte salt, iterations 50, `kdf.name: 'Argon2id'`; `NEWER_VERSION` for `version: 2`. Each rejects without calling `crypto.subtle.deriveKey`/`deriveBits` (spy on `crypto.subtle`).
  - Unicode: encrypt with `'pässwört-ünïcode'.normalize('NFC')`, decrypt with the same string `.normalize('NFD')` → succeeds.
  - `passphraseProblem('short')` → "Use at least 12 characters."; `passphraseProblem('a'.repeat(12), 'b'.repeat(12))` → "Passphrases do not match."; 12 emoji characters → null; `encryptBackup(p, 'short')` rejects with `WEAK_PASSPHRASE`.
  - Default iteration count: an encryption with no options writes `iterations: 600000` (about 60 ms).
- [ ] **Step 2: Run** `npx vitest run src/backup/backupFile.test.js` → fails (module missing).
- [ ] **Step 3: Implement.** Base64 via `btoa`/`atob` over bytes, chunked so large data does not overflow the call stack (`String.fromCharCode(...bytes)` on 100 MB fails). Validate the header fully before deriving. Keys are non-extractable.
- [ ] **Step 4: Run** the test file and `npx eslint src/backup` → pass.
- [ ] **Step 5: Commit** `feat(backup): encrypted backup file format`.

### Task 2: Vault payload and restore

**Files:**
- Create: `src/backup/vaultBackup.js`
- Test: `src/backup/vaultBackup.test.js`

**Interfaces:**
- Consumes: `VaultStore` from `src/vault/store.js` (`createMemoryStore` for tests), `normalizePath` from `src/vault/note.js`.
- Produces:
  - `buildBackupPayload(vault: Vault, notes: Note[]) -> { vault: { name, kind, createdAt }, notes: [{ path, body, createdAt, updatedAt }], exportedAt }`. No ids, no `vaultId`.
  - `backupFileName(vaultName: string, date = new Date()) -> string`: `` `${sanitizeFileName(vaultName)} ${YYYY-MM-DD}.rootbook` `` with the local date.
  - `async restoreBackup(store: VaultStore, payload: object) -> { vault: Vault, restored: number, skipped: number }`.
  - `restoredVaultName(name: string, existingNames: string[]) -> string`: the name if free, else "<name> (restored)", then "<name> (restored 2)", "(restored 3)"… A missing or blank name becomes "Restored vault".

- [ ] **Step 1: Failing tests:**
  - `buildBackupPayload` keeps path, body, createdAt, updatedAt for every note, in the given order, and no `id` or `vaultId` key anywhere (check with `JSON.stringify`).
  - `backupFileName('Acme: Q4/web', new Date(2026, 11, 17))` → `'Acme - Q4-web 2026-12-17.rootbook'`.
  - `restoreBackup` into a memory store with one existing vault "Acme" holding one note: creates a new vault named "Acme (restored)" with all notes, new ids different from any in the payload source, kind kept; the existing vault's note is unchanged. Restoring the same payload again creates "Acme (restored 2)". Returns `restored` count, `skipped: 0`.
  - Hostile payload: `notes` holds `{path:'../x', body:'a'}`, `{path:'ok', body:5}`, `{path:'A.md', body:'1'}`, `{path:'A', body:'2'}` (duplicate after normalising), `null`, and one valid note → `restored: 2` (`A.md` with body `'1'` and the valid one), `skipped: 4`. `notes: 'nope'` → a vault with 0 notes, `skipped: 0`. Unknown `kind: 'secret'` → `'personal'`.
  - `createdAt: 'not a date'` on a note → the stored note gets the restore time, not the string; a valid ISO `createdAt` is kept.
  - `restoredVaultName('', [])` → `'Restored vault'`.
- [ ] **Step 2: Run** `npx vitest run src/backup/vaultBackup.test.js` → fails.
- [ ] **Step 3: Implement.** Write notes one at a time with `putNote`; a `putNote` rejection (other than for a reason already filtered) counts as skipped. Use `createNote` from `src/vault/note.js` for ids and times, then set `createdAt` from the payload when valid.
- [ ] **Step 4: Run** the test file and `npx eslint src/backup` → pass.
- [ ] **Step 5: Commit** `feat(backup): vault backup payload and restore as a new vault`.

### Task 3: Backup dialog and Shell wiring

**Files:**
- Create: `src/backup/BackupDialog.jsx`, `src/styles/shell/backup.css` (imported by the dialog)
- Modify: `src/shell/Shell.jsx`, `src/shell/palette.js`, `README.md` (one paragraph after the Graph paragraph), `src/styles/vellum.test.js` (add backup.css to the Garamond floor list)
- Test: `src/backup/BackupDialog.test.jsx`, `src/shell/palette.test.js`, `src/shell/Shell.test.jsx`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:
  - Default export `BackupDialog({ mode: 'backup' | 'restore', vault: Vault | null, notes: Note[], store: VaultStore, onClose(), onRestored(vaultId: string), iterations?: number, download?: (fileName, text) => void })`. `iterations` and `download` are test seams; the Shell passes neither (default download: Blob + object URL + temporary anchor click, URL revoked after).
  - Palette run types `{ type: 'backup' }` (id `action:backup`, label "Back up vault", group `Vault`, only when `hasVault`) and `{ type: 'restore' }` (id `action:restore`, label "Restore backup", group `Vault`, always).

- [ ] **Step 1: Failing tests:**
  - Dialog, backup mode: a modal `dialog` named "Back up vault" shows the lost-passphrase warning; fields "Passphrase" and "Repeat passphrase" (type password); submitting a short one shows "Use at least 12 characters." and a mismatch shows "Passphrases do not match." (role alert), without calling `download`. A valid submit calls `download` once with `backupFileName(vault.name)` and text that `decryptBackup` opens with the same passphrase to a payload of the vault's notes; then the dialog shows "Backed up <n> notes." and a Close button. The submit button is disabled while encrypting.
  - Dialog, restore mode: a dialog named "Restore backup" with a file input "Backup file" (accept `.rootbook,application/json`) and "Passphrase". A valid file and passphrase calls `onRestored(newVaultId)`; with skipped notes it shows "Restored 2 notes. Skipped 4." first. A wrong passphrase shows "Wrong passphrase, or the file is damaged."; a non-backup file "This is not a Rootbook backup."; a `File` over `MAX_BACKUP_BYTES` (fake `size` via `Object.defineProperty`) shows the too-large message without reading it.
  - Escape and Close call `onClose`; focus moves into the dialog on open and returns to the opener on close.
  - Reopening after an error shows empty passphrase fields (Review Focus 5).
  - palette: "Back up vault" only with `hasVault`; "Restore backup" with and without.
  - Shell: with a vault open, the vault area has "Back up vault" and "Restore backup" buttons; with no vault only "Restore backup" (enabled). Restoring through the dialog (memory store, real backup text from `encryptBackup` with `iterations: 100000`) switches to the new vault and lists it in the vault select. Ctrl+K → "Restore backup" opens the dialog.
- [ ] **Step 2: Run** those test files → the new tests fail.
- [ ] **Step 3: Implement.**
  - Shell state `backupMode: null | 'backup' | 'restore'`; lazy `BackupDialog` in `Suspense` (fallback null). On `onRestored`, reload vaults and `dispatch({ type: 'setVault', vaultId })`.
  - Buttons sit in the vault area below the select (`rb-button`), outside the "New vault" form.
  - Passphrase state lives only in the dialog component; clear it after encrypt/decrypt finishes or fails.
  - Dialog styled as a plate with a red rule, like the command palette; Vellum tokens only.
  - README: one paragraph, plain words: what the backup holds, that it is encrypted in the browser, that a lost passphrase cannot be recovered, that restore makes a new vault.
- [ ] **Step 4: Run** `npm test`, `npx eslint .` and `npm run build`. All must pass. Confirm the backup code is its own chunk and the startup entry is ≤ 145 kB gzip.
- [ ] **Step 5: Commit** `feat(backup): Back up vault and Restore backup in the vault area and palette`.
