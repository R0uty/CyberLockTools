# Rootbook threat model

Status: first version, 2026-12-17. Written before phase 3, as ADR-0001 asks. Covers what ships today (a vault in the browser), phase 3a (encrypted backup files) and, in outline, phase 3b (accounts and a sync server). Revisit it before phase 3b is built.

## What we protect

1. **Note contents.** Pentest notes: client names, hosts, credentials found, findings, evidence. The worst thing that can happen is a client's data leaking.
2. **Vault and note names and paths.** They often name the client ("Acme Corp/Findings/SQLi on login.md"), so they are as sensitive as the contents.
3. **The shape of the vault:** how many notes, how big, when they changed. This is less sensitive, but still says "this person is working on something large right now".

The tools themselves, the flows and the reference library are public and need no protection.

## Who we defend against

| Who | Can do | Today | Phase 3a (backup file) | Phase 3b (sync) |
|---|---|---|---|---|
| Someone who gets a copy of a backup file: from a cloud folder, a USB stick, an email or a shared drive | Read the file offline, try passphrases at their own pace | n/a | Must learn nothing beyond the file's size and format version. Guessing is slowed by a key derivation function. | Same, for every object on the server |
| The sync server, its host or anyone who breaches it | Read and change everything stored on it, and see who connects and when | n/a | n/a | Must learn no note contents, names or paths. Can see sizes, counts and timing. Can delete or roll back data, and must not be able to forge it without detection. |
| Someone on the network | Watch and change traffic | The app is static files; HTTPS covers it | Nothing goes over the network | HTTPS plus end-to-end encryption |
| Malicious content arriving in a note: a pasted payload, an imported folder or scan file, a restored backup from someone else | Get HTML or script into the page | Preview HTML goes through DOMPurify; tool blocks are data, not code | A restored backup or imported folder is treated exactly like typed notes: same sanitiser, nothing runs on import. A scan file holds text the scanned target chose, so its values become escaped text or fenced code, Burp's HTML is reduced to text, and XML that declares entities is refused. Images are accepted by their bytes (PNG, JPEG, GIF, WebP; never SVG), pasted or restored | Same |
| Someone with the user's unlocked computer and browser | Everything the user can do | **Not defended.** With the vault lock off, the vault in IndexedDB is plain text. With it on, notes are encrypted at rest, but an unlocked session is still open to them. | Not defended | Not defended; passkeys help only against a locked device |
| Someone who copies the browser profile or the disk while Rootbook is closed or locked | Read IndexedDB offline, try passphrases at their own pace | With the vault lock on, they see ciphertext and the shape of the data, plus anything written before the lock that the browser has not yet compacted, and non-secret settings (the auto-lock time, the key derivation settings). With it off, everything. | Same | Same |
| The user forgetting their passphrase | | n/a | **Not defended, by design.** No recovery: the data in that file is gone. The app says this before the first backup. | Needs a recovery design (recovery key or second device) before 3b ships |

## Notes kept on the home server (optional, 2026-12-26)

Off until the owner sets a password on the server, and then chosen per browser. Rootbook is served there over plain HTTP, so the promises above do not hold for these notes:

| Who | Can do |
|---|---|
| Someone who can capture traffic on the home network | **Not defended.** Reads the password, the session key and the notes, and can change the app on its way to a browser. |
| Anyone with access to the server or a copy of its `data` folder | **Not defended.** Notes, images, trash, history and 14 nightly copies are readable files. The password and session keys are stored only as hashes. |
| Someone else on the home network, without the password | Every request needs a session key. The password is at least 12 characters, stored with scrypt, checked one at a time, and wrong tries wait longer and longer. |
| Another website open in the same browser | The key is not a cookie, so the browser never adds it by itself; requests must be JSON, and no other origin is allowed. |
| Another service on the same server | Never receives the key: a cookie would be sent to every port of the address, this key is not. |
| Someone at the owner's unlocked browser | Not defended, as above. The session key is in `localStorage` until signing out, 30 days without use, or a new password. |

Deleted notes stay in the nightly copies for up to 14 more days. The copies are on the same disk as the notes.

## Decisions that follow

- **Encryption happens in the browser, with WebCrypto only.** No home-grown ciphers, and not `crypto-js` (already a dependency for the hash tools, but it is not a vetted AEAD and not constant-time). AES-256-GCM with a fresh random 96-bit IV for every encryption.
- **Passphrase to key: PBKDF2-SHA256, 600,000 iterations, 16-byte random salt.** ADR-0001 names Argon2id, which resists GPU guessing far better, but WebCrypto has no Argon2 and it would be the app's first crypto dependency (a WASM module). PBKDF2 at OWASP's 2023 figure is the native option; the iteration count is stored in the file so it can be raised, or Argon2id added as format version 2, without breaking old files.
- **Minimum passphrase length: 12 characters.** With PBKDF2, the passphrase carries most of the strength. The backup dialog advises four or more random words.
- **Only what decryption needs is in the clear:** the format name, the version, the KDF settings, the salt and the IV. The vault name, note paths, note count and timestamps are all inside the ciphertext. The clear header is bound to the ciphertext as AES-GCM additional data, so changing any field the format defines makes decryption fail; unknown extra fields are ignored. The default file name carries only the date, never the vault name.
- **A wrong passphrase and a damaged file give the same message.** AES-GCM cannot tell them apart, and we do not try.
- **Restoring never overwrites.** A backup always restores as a new vault with new ids, so a bad or hostile file cannot replace work the user already has.
- **The Markdown export is plain text, and says so.** Export as Markdown exists so leaving Rootbook is easy (ADR-0001). It downloads an unencrypted `.zip`, even with the lock on; the dialog says the file is not encrypted before anything is written. Its file name, like the backup's, carries only the date.
- **Keys are not stored.** (The home server's session key above is not an encryption key.) Neither the passphrase nor the derived key is written to IndexedDB, localStorage or the file; both are dropped when the dialog closes.

## Known gaps, accepted for now

- **Closed when the vault lock is on.** Without the lock, the vault in the browser is plain text at rest (IndexedDB), and anyone with a copy of the profile can read it. The lock is opt-in (`docs/superpowers/specs/2026-12-17-rootbook-vault-lock-design.md`): every vault, note, image, trash entry and older version is sealed with AES-256-GCM under a random secret, wrapped by keys from the passphrase and from a recovery key. With the lock on, these gaps remain:
  - Data written before the lock was turned on can survive on disk until the browser compacts its storage.
  - The lock does not protect an unlocked session. Anyone at the open app, malware running as the user, or an extension can read the notes.
  - Auto-lock depends on the tab running. A tab the browser has frozen or put to sleep locks only when it wakes.
  - Auto-lock saves pending edits first, but if that save fails it locks anyway, so an unsaved draft can be lost.
  - Record counts, sizes, ids and which vault a note or image belongs to stay visible. An image's stored name is random, but its extension shows the format.
  - A deleted note stays in the trash, with its images, and text removed from a note stays in its history, for up to 30 days (encrypted, if the lock is on). "Delete permanently", "Empty trash" and "Clear history" remove them at once. Entries past 30 days go the next time Rootbook opens, so not while it stays closed. Deleting a vault removes all of it at once, trash, history and images included, and a tab still open on it can no longer write to it.
  - Which note a trash or history entry belongs to, whether it was deleted, and when it was kept stay readable under the lock, as does the time of each vault's last backup. An entry's own fields are authenticated: changing them makes it unreadable.
  - Deleting a note permanently deletes the images only it used. An image whose link was removed from a note stays (encrypted, if the lock is on) until "Remove unused images" is run.
  - Covering or cropping an image replaces its pixels and deletes the original from the vault, unless another note uses it. A note in the trash does not hold it back; it then shows the image as missing. Backups and exports made earlier still hold the original, and deleted data may stay on the disk until the browser overwrites it.
  - Cases saved by the old Lab Notes screen (now removed) may still sit in plain text in `localStorage` in a browser that used it. Rootbook no longer reads them; turning the lock on deletes that copy.
  - Each note's revision number (how many times it was saved) is stored in plain text beside its sealed record, so a save can be checked against it without decrypting. It is not authenticated: changing it can only cause a needless conflict copy or let one stale save through, never reveal or alter note text.
  - If the passphrase and the recovery key are both lost, every note in this browser is gone. Rootbook cannot recover it, by design.
- PBKDF2 is weaker than Argon2id against an attacker with GPUs. A 12-character minimum and the advice to use several random words are the mitigation.
- The backup file reveals its approximate size, so roughly how much is in the vault.
- A browser extension with access to the page can read everything. Out of scope.

## Phase 3b, to settle before it is built

- Who runs the server, where, and who pays (a hosting decision for the owner, not a code decision).
- Account recovery when the only passkey is lost, without giving the server a way in.
- Rollback and deletion by the server: signed, versioned manifests so the client notices.
- Metadata the server sees (object sizes, timing, IP addresses) and whether to pad or batch.
- Shared team vaults are phase 4 and need their own ADR on key sharing.
