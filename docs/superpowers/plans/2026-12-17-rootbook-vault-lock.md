# Rootbook vault lock Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An opt-in passphrase lock that keeps every vault and note in IndexedDB encrypted at rest, with a recovery key, unlock screen, Lock now and auto-lock.

**Architecture:** A random 64-byte vault secret (AES-GCM data key + HMAC path key) is wrapped by PBKDF2 keys from the passphrase and a recovery key and stored in `meta['lock']`. The IndexedDB store encrypts records at its edges when given keys, so Shell, editor, search and graph are unchanged. App boots to an unlock screen when the lock exists; locking flushes edits and reloads the page.

**Tech Stack:** React 19, Vite, Vitest (+ jsdom per file, `fake-indexeddb`), WebCrypto.

**Spec:** `docs/superpowers/specs/2026-12-17-rootbook-vault-lock-design.md` (read it; its Design section pins record shapes, additional data strings and wording).

## Global Constraints

- No new dependency. WebCrypto only; never `crypto-js`.
- PBKDF2-SHA256, 600,000 iterations (`DEFAULT_ITERATIONS` from `src/backup/backupFile.js`), 16-byte salt, AES-256-GCM with a fresh 12-byte IV per encryption. Every iteration count is injectable for tests (tests use 1,000).
- Passphrase rules and hint: reuse `passphraseProblem` and `MIN_PASSPHRASE` from `src/backup/backupFile.js`; hint text "Use four or more random words. Longer is stronger."
- Additional data strings, exactly: `rootbook-lock:v1:passphrase`, `rootbook-lock:v1:recovery`, `rootbook:v1:vault:<id>`, `rootbook:v1:note:<id>:<vaultId>`, check plaintext `rootbook-lock-check`.
- `pathMac` input: `vaultId + "\n" + normalisedPath`, HMAC-SHA256 with the path key, base64.
- No crypto `await` inside an open IndexedDB transaction.
- No key, secret or passphrase in localStorage, sessionStorage, IndexedDB (except wrapped), console, or URL.
- Startup JS ≤ 145 kB gzip as `npm run build` reports it; the lock dialog is a lazy chunk.
- Copy (exact): "Wrong passphrase." / "Wrong recovery key." / "The lock data is damaged." / "If you lose both your passphrase and your recovery key, every note in this browser is gone for good. Rootbook cannot recover it." / "Rootbook is open in another tab with an older version. Close it and reload."
- EB Garamond never below 15px (`src/styles/vellum.test.js`). Vellum/Lamplight tokens only.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A save racing Lock now: text typed within the 400 ms autosave window must be in the store before the reload. Test in Task 4 (`lockNow awaits pending saves`).
2. A second tab still in plain mode after another tab turns the lock on must not write plaintext. Test in Task 4 (BroadcastChannel reload) and Task 2 (a plain store refuses writes once `meta['lock']` exists: `putNote` rejects with code `LOCKED_ELSEWHERE`).
3. Renaming a note to a path another note has, while locked, must still give `PATH_TAKEN`. Covered by running the store contract on the encrypted store (Task 2).
4. A wrong or mistyped recovery key (lowercase, spaces, O vs 0) must unlock when it is the right key and fail with "Wrong recovery key." otherwise. Test in Task 1.
5. Turn-on interrupted mid-write leaves the data all plain. Test in Task 3.

---

### Task 1: Lock crypto

**Files:**
- Create: `src/utils/bytes.js` (move `toBase64`, `fromBase64` out of `src/backup/backupFile.js`, which then imports them), `src/vault/lockCrypto.js`, `src/vault/lockCrypto.test.js`

**Interfaces:**
- Produces:
  - `toBase64(Uint8Array): string`, `fromBase64(string): Uint8Array | null` in `src/utils/bytes.js`.
  - `createLock(passphrase, { iterations = DEFAULT_ITERATIONS, autoLockMinutes = 15 } = {}) → Promise<{ record, session, recoveryKey }>`.
  - `unlock(record, text, method: 'passphrase' | 'recovery') → Promise<session>`; rejects with `err.code` `WRONG_PASSPHRASE` / `WRONG_RECOVERY` / `LOCK_DAMAGED` and the spec's messages.
  - `rewrapPassphrase(record, session, newPassphrase, { iterations }) → Promise<record>`; `rewrapRecovery(record, session, { iterations }) → Promise<{ record, recoveryKey }>`.
  - `session` = `{ dataKey: CryptoKey, pathKey: CryptoKey, secret: Uint8Array, unlockedBy: 'passphrase' | 'recovery' }` (keys non-extractable).
  - `sealVault(session, { id, name, kind, createdAt }) → Promise<{ id, iv, blob }>`; `openVault(session, rec) → Promise<vault>`.
  - `sealNote(session, note) → Promise<{ id, vaultId, pathMac, iv, blob }>` (note.path must already be normalised); `openNote(session, rec) → Promise<note>`.
  - `pathMac(session, vaultId, path) → Promise<string>`.
  - `formatRecoveryKey(Uint8Array(20)) → 'XXXX-…'` (8 groups of 4, Crockford base32), `parseRecoveryKey(text) → Uint8Array | null`.
  - `record` shape per spec: `{ version: 1, iterations, passphrase: { salt, iv, wrapped }, recovery: { salt, iv, wrapped }, autoLockMinutes, check: { iv, data } }`.

- [ ] **Step 1: Write failing tests** in `lockCrypto.test.js` (node env, iterations 1000):
  - `createLock` then `unlock(record, pw, 'passphrase')` and `unlock(record, recoveryKey, 'recovery')` both give sessions whose `openNote(sealNote(n))` round-trips `{ path, body, createdAt, updatedAt }` and extra fields.
  - Wrong passphrase rejects `WRONG_PASSPHRASE`; wrong recovery `WRONG_RECOVERY`; a record with a flipped byte in `check.data` rejects `LOCK_DAMAGED` (passphrase correct).
  - `parseRecoveryKey(key.toLowerCase().replace(/-/g, ' '))` equals the original bytes; `O`→`0`, `I`/`L`→`1`; a 31-character or invalid-character input gives `null`.
  - A note blob moved onto another id (`{ ...sealedA, id: 'b' }`) fails `openNote`; a vault blob likewise.
  - `pathMac` is the same for the same `(vaultId, path)` and differs across vaults.
  - No sealed record JSON contains the path, body or vault name strings.
  - After `rewrapPassphrase`, the old passphrase fails and the new one opens notes sealed before; after `rewrapRecovery`, the old recovery key fails.
  - `JSON.stringify(record)` never contains the passphrase or recovery key.
- [ ] **Step 2: Run** `npx vitest run src/vault/lockCrypto.test.js` → FAIL (module missing).
- [ ] **Step 3: Implement.** Wrapping is AES-GCM encryption of the 64 secret bytes under the PBKDF2 key (not `wrapKey`), so one code path; import halves with `extractable: false`. Base32 alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ`.
- [ ] **Step 4: Run** the test file and `npx vitest run src/backup` → PASS.
- [ ] **Step 5: Commit** `feat(lock): key hierarchy, recovery key and record sealing`.

### Task 2: Encrypted IndexedDB store and locked open

**Files:**
- Modify: `src/vault/indexedDbStore.js`, `src/vault/indexedDbStore.test.js`

**Interfaces:**
- Consumes: Task 1 `sealVault/openVault/sealNote/openNote/pathMac/unlock`.
- Produces:
  - `DB_VERSION = 2`; upgrade from 1 adds unique index `vault_pathMac` on `['vaultId', 'pathMac']` without touching data.
  - `createIndexedDbStore({ dbName, indexedDB, session? })`: with `session`, all VaultStore methods read/write sealed records (contract unchanged); store gains `kind: 'indexeddb'`, `encrypted: boolean`, `lockInfo(): Promise<null | { autoLockMinutes, unlockedBy }>`, and internal `_db`, `_session` for Task 3.
  - A plain store whose database has `meta['lock']` rejects `putNote`, `createVault`, `deleteNote` with `err.code = 'LOCKED_ELSEWHERE'` (check `lock` in the same transaction as the write: add `meta` to the transaction scope).
  - `openVaultStore(options)` resolves to a store as now, or `{ kind: 'locked', unlock(text, method) → Promise<store> }` when `meta['lock']` exists. The connection closes on `versionchange`. A blocked open rejects with `err.code = 'DB_BLOCKED'` and the spec's message (no memory fallback); missing IndexedDB or a SecurityError still falls back to memory.

- [ ] **Step 1: Failing tests** in `indexedDbStore.test.js`:
  - `runStoreContract('indexeddb encrypted', …)` with a store built from a fresh lock (write `meta['lock']` from `createLock`, then `createIndexedDbStore({ session })`).
  - Raw leak test: after writing a vault named `Acme Corp` and note `Findings/SQLi on login.md` with body `password=hunter2`, read every record of `vaults`, `notes`, `meta` straight from the IDBFactory; `JSON.stringify` of all of them contains none of those strings.
  - Upgrade test: a v1 database with plain data opens as v2 with data intact and both indexes present.
  - `openVaultStore` returns `kind: 'locked'` when `lock` exists; `unlock` with the right passphrase returns an encrypted store that lists the vault; wrong passphrase rejects `WRONG_PASSPHRASE`.
  - A plain store opened before the lock was written rejects `putNote` with `LOCKED_ELSEWHERE` afterwards.
  - A factory whose `open` request fires `onblocked` makes `openVaultStore` reject with `DB_BLOCKED`.
- [ ] **Step 2: Run** `npx vitest run src/vault` → new tests FAIL.
- [ ] **Step 3: Implement.** For `putNote` encrypted: normalise path, compute `pathMac` and seal before opening the transaction; to keep the existing `createdAt`, read the existing record in a readonly transaction first, then seal, then write in a readwrite transaction (last write wins, as today). `ConstraintError` on `vault_pathMac` → `PATH_TAKEN`.
- [ ] **Step 4: Run** `npx vitest run src/vault` → PASS.
- [ ] **Step 5: Commit** `feat(lock): encrypted records in the IndexedDB store and a locked open`.

### Task 3: Turn on, turn off, change

**Files:**
- Create: `src/vault/lockLifecycle.js`, `src/vault/lockLifecycle.test.js`
- Modify: `src/vault/migrateLabNotes.js` (+ test), `src/utils/labWorkspace.js`

**Interfaces:**
- Consumes: Task 1, Task 2 store internals `_db`, `_session`.
- Produces:
  - `prepareLock(store, passphrase, { iterations, readCases }) → Promise<{ recoveryKey, commit(): Promise<void> }>`. `commit` first runs `importRemainingLabNotes(store, readCases)`, then reads all vaults and notes, seals all in memory, then one readwrite transaction over `vaults`, `notes`, `meta` puts every sealed record (same ids; plain fields gone) and writes `lock`; then calls `clearWorkspaceCases()`. Test seam: `commit({ failAt })` aborts the transaction after `failAt` puts.
  - `disableLock(store, passphrase, { failAt })`: verifies via `unlock`, decrypts all in memory, one transaction writes plain records and deletes `lock`.
  - `changePassphrase(store, { current, next, iterations })`: `current` required unless `lockInfo().unlockedBy === 'recovery'`; rewrites `lock` only.
  - `newRecoveryKey(store, current, { iterations }) → Promise<string>`; `setAutoLock(store, minutes: 0 | 5 | 15 | 60)` (0 = never).
  - `importRemainingLabNotes(store, readCases) → Promise<number>`: cases whose `case:<id>` note is missing go into `LAB_NOTES_VAULT_ID` (create the vault if missing) with `caseToNote` and a free path.
  - `clearWorkspaceCases()` in `labWorkspace.js` removes `lab-workspace-cases` from localStorage.

- [ ] **Step 1: Failing tests** (fake-indexeddb, iterations 1000):
  - Turn on with two vaults and three notes: after `commit`, `openVaultStore` → locked → unlock → same vaults, notes, paths, bodies, `createdAt`; raw records contain no plain text.
  - `commit({ failAt: 2 })` rejects and `openVaultStore` then returns a plain store whose notes are unchanged and readable, and `lock` is absent.
  - `disableLock` with the wrong passphrase rejects `WRONG_PASSPHRASE` and changes nothing; with the right one, the store reopens plain with identical data; `disableLock(…, { failAt: 1 })` leaves it locked and intact.
  - `changePassphrase` then reopen: new passphrase unlocks, old fails; without `current` after a passphrase unlock rejects `WRONG_PASSPHRASE`; after a recovery unlock it succeeds.
  - `newRecoveryKey`: old key fails, new key unlocks. `setAutoLock(store, 5)` → `lockInfo().autoLockMinutes === 5`.
  - Lab Notes: a case not yet imported is a note in the Lab Notes vault after `commit`, and `readWorkspaceCases()` returns `[]`.
- [ ] **Step 2: Run** `npx vitest run src/vault` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/vault src/utils` → PASS.
- [ ] **Step 5: Commit** `feat(lock): turn the lock on and off, change passphrase and recovery key`.

### Task 4: Unlock screen, Lock now, auto-lock, other tabs

**Files:**
- Create: `src/vault/lockSession.js` (+ test), `src/shell/UnlockScreen.jsx` (+ test), `src/styles/shell/lock.css`
- Modify: `src/App.jsx` (+ `App.test.jsx`), `src/shell/NotePane.jsx`, `src/shell/Shell.jsx`, `src/shell/palette.js` (+ test), `src/pages/LabNotes.jsx`

**Interfaces:**
- Consumes: Task 2 `openVaultStore` locked handle, `store.lockInfo()`.
- Produces:
  - `lockSession.js`: `startAutoLock({ minutes, onIdle, target = window, now = Date.now, checkEveryMs = 30000 }) → stop()` (activity = `pointerdown`, `keydown`, `focus`; also checks on `visibilitychange`; 0 = off); `announceLockChange()` and `onLockChange(callback) → unsubscribe` over BroadcastChannel `rootbook-lock` (no-op without BroadcastChannel); `isNotesLocked()` / `setNotesLocked(bool)` module flag.
  - `NotePane` gets prop `flushRef`: Shell's ref is set to `() => Promise<void>` that saves any pending body and awaits the save in flight.
  - Shell: `lockNow()` = await `flushRef.current?.()`, `announceLockChange()`, `location.reload()` (injectable `reload` prop for tests). Shows "Lock now" in `.rb-vault` and palette `action:lock-now` (group `Vault`) only when `store.encrypted`. Starts auto-lock from `lockInfo().autoLockMinutes`. `onLockChange` → reload.
  - App: a `kind: 'locked'` handle renders `<UnlockScreen handle onUnlocked={(store) => …}>` and runs the rest of `bootVault` only after unlock; `DB_BLOCKED` renders the spec message. After a recovery unlock, App opens the lock dialog in `change` mode (Task 5 props; until Task 5 lands, Shell receives `initialLockMode="change"`).
  - UnlockScreen: passphrase field (type password), "Use recovery key instead" toggle, Unlock button, error text in `role="alert"`, busy state during PBKDF2.
  - LabNotes: when `isNotesLocked()`, the save button is disabled and a note reads "Saving snapshots here is off while notes are locked, because they would be stored unencrypted. Copy what you need into a note."

- [ ] **Step 1: Failing tests:**
  - `lockSession.test.js` (fake timers): `onIdle` fires after `minutes` without activity, not if a `keydown` happens in between, never when `minutes === 0`.
  - `UnlockScreen.test.jsx` (jsdom): wrong passphrase shows "Wrong passphrase."; right one calls `onUnlocked` with the store; recovery mode calls `unlock(text, 'recovery')`.
  - `App.test.jsx`: a locked `openStore` shows the unlock screen and does not call `listVaults` before unlock; after unlock the Shell shows the vault. A `DB_BLOCKED` rejection shows the blocked message.
  - Shell test: `lockNow awaits pending saves` — type in the editor, trigger Lock now within 400 ms, assert `putNote` resolved with the new body before `reload` is called.
  - `palette.test.js`: `action:lock-now` present only with `encrypted: true` passed to `buildCommands`.
- [ ] **Step 2: Run** those files → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` → all pass; `npm run build` → startup chunk ≤ 145 kB gzip.
- [ ] **Step 5: Commit** `feat(lock): unlock screen, Lock now, auto-lock and other tabs`.

### Task 5: Lock dialog, docs

**Files:**
- Create: `src/vault/LockDialog.jsx` (+ test)
- Modify: `src/shell/Shell.jsx`, `src/shell/palette.js` (+ test), `docs/security/threat-model.md`, `docs/adr/0001-workbook-redesign.md`, `README.md`

**Interfaces:**
- Consumes: Task 3 lifecycle functions, Task 4 `announceLockChange`, Shell `lockNow`, backup dialog opener.
- Produces: `LockDialog({ mode: 'setup' | 'manage' | 'change', store, onClose, onBackup, reload, iterations?, readCases? })`, lazy-loaded by Shell like `BackupDialog`.
  - Setup (store not encrypted): warning text from Global Constraints, "Back up vault first" button (`onBackup`), passphrase twice with hint, then shows the recovery key with Copy and a required checkbox "I have saved my recovery key somewhere safe", then "Turn on lock" runs `commit`, `announceLockChange()`, `reload()`.
  - Manage (encrypted): Change passphrase (current + new twice), New recovery key (current; shows the key once), Auto-lock select (Never, 5, 15, 60 minutes), Turn off lock (passphrase; then announce + reload).
  - Change (after a recovery unlock): new passphrase twice only.
  - Shell: "Lock…" button in `.rb-vault` (label "Lock notes…" when plain, "Lock settings" when encrypted), palette `action:lock` (label "Lock notes with a passphrase" / "Lock settings", group `Vault`), hidden for the memory store.
  - Docs: threat model gap list updated per spec's "Threat model changes"; ADR phase 3 line mentions the lock spec; README gains a Lock paragraph.

- [ ] **Step 1: Failing tests** (`LockDialog.test.jsx`, jsdom, fake-indexeddb, iterations 1000): setup cannot turn on before the checkbox is ticked; after turn on, `reload` is called and reopening gives a locked handle; mismatched passphrases show "Passphrases do not match."; manage → Turn off with wrong passphrase shows "Wrong passphrase."; Auto-lock change persists to `lockInfo()`. Palette test for `action:lock` labels.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**, styles in `src/styles/shell/lock.css`.
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build` (startup ≤ 145 kB gzip) → pass.
- [ ] **Step 5: Commit** `feat(lock): lock settings dialog; docs`.
