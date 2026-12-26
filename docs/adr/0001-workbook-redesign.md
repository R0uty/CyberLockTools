# ADR-0001: Redesign as Rootbook, a local-first security workbook

**Status:** Accepted (direction A, built through phase 3a; see "As built" for where the stack differs)
**Date:** 2026-12-08
**Deciders:** r0uty

## Context

R0uty's Cyber Lab (repo: CyberLockTools) is a React 19 + Vite SPA with five loosely joined areas:

| Today | Count | Where |
|---|---|---|
| In-browser tools and payload generators | 40 | `src/tools`, logic in `src/utils` (pure, tested) |
| Flow Map testing workflows | 26 | `src/data/flowMapConfig.js` (FLOWS), `src/data/flowGuidance.js`, `src/shell/FlowGuidance.jsx` |
| Pentest tool guides | 19 | `src/data/toolGuides.js` |
| Agent skills | 51 | `src/pages/Skills.jsx` |
| Lab Notes case files | n/a | localStorage, `src/pages/LabNotes.jsx` |

The principles we keep:

1. **Your data stays yours.** Every tool runs in the browser. Input is never sent to a backend.
2. **Fast, practical tools** with no setup.
3. **Workflow over toolbox.** Help people move through recon → testing → reporting without tab-hopping.
4. **Authorized use only.**

The new goal is an online **workbook** for security people, in the spirit of a notebook or Obsidian: notes are the main surface, and the tools live *inside* the notes. Logins and a database come later.

The hard force: **logins and a database collide with principle 1.** Pentest notes hold client-confidential findings, credentials found in scope, and screenshots of other people's systems. If our server can read them, we become a high-value target, take on breach liability, and break the promise in the README.

## Decision

Rebuild the app shell as a **local-first vault**:

- Notes are Markdown with YAML frontmatter, stored in the browser (SQLite-WASM on OPFS, with FTS5 for search). They export to a plain folder of `.md` files that opens in Obsidian.
- Tools become **live blocks**: a fenced block such as ` ```tool:jwt ` renders the JWT debugger inline. Its input and output are saved in the note. Every tool is also reachable from a command palette (Ctrl/⌘ K).
- Accounts arrive in a later phase **only to sync and share**. Sync is end-to-end encrypted: the server stores ciphertext plus the minimum metadata needed to route it. Tools never call the server, logged in or not. *(Exception, 2026-12-26: the owner may keep notes readable on their own home server, behind a password. See [`deploy`](../../deploy/README.md) and `docs/superpowers/specs/2026-12-26-rootbook-server-storage-design.md`. It is off until set up there, and the browser stays the default.)*

**Update 2026-12-08:** phase 0 ships IndexedDB as the local store. SQLite-WASM on OPFS (and FTS5 search) moves to phase 2, behind the same `VaultStore` interface, so the shell and notes do not change when the store does.

## Options considered

### Option A: Local-first vault, optional E2EE sync (recommended)

| Dimension | Assessment |
|---|---|
| Complexity | Medium now (local DB, editor). High later (E2EE sync, key recovery). |
| Cost | Near zero until sync. Then blob storage plus a small API. |
| Scalability | Most work happens on the client. The server stores opaque blobs. |
| Team familiarity | React/Vite stays. SQLite-WASM and CodeMirror 6 are new. |

**Pros:** keeps the privacy promise, works offline, needs no account to start, exports to Obsidian, and makes a strong pitch ("we cannot read your engagement").
**Cons:** server-side search and server-side AI features are impossible on encrypted data. Key loss means data loss. Team sharing needs key exchange.

### Option B: Classic SaaS (Postgres or Supabase, server-side notes)

| Dimension | Assessment |
|---|---|
| Complexity | Low to medium. A well-trodden path. |
| Cost | Hosting from day one. Grows with users. |
| Scalability | Standard. |
| Team familiarity | High. |

**Pros:** fastest route to multi-device and teams. Server-side search, AI and analytics are easy.
**Cons:** breaks principle 1. Client findings sit on our server, which brings breach liability and puts a compliance burden on users' NDAs. It also makes the product just another notes SaaS.

### Option C: Local-only, never any accounts

| Dimension | Assessment |
|---|---|
| Complexity | Lowest. |
| Cost | Static hosting only. |
| Scalability | Unlimited, because there is no server. |
| Team familiarity | High. |

**Pros:** simplest and maximally private.
**Cons:** no multi-device use, no sharing, and no path to the "future logins" goal. Users rely on manual export and import.

## Trade-off analysis

B is easiest to build, but it trades away the one property that sets the product apart, and it does so on the most sensitive data a security person writes down. C keeps the property but caps the product. A costs more engineering up front for the editor and local database. Its hard part, E2EE sync, can be deferred behind a clean storage interface, so phases 0 to 2 ship with C's simplicity while keeping A's path open.

## Proposed stack

| Concern | Choice | Why |
|---|---|---|
| Shell | React 19 + Vite (keep) | Already in place and tested |
| Editor | CodeMirror 6 with live-preview decorations | Markdown stays the source of truth (Obsidian-like). Fenced `tool:*` blocks render as widgets. |
| Local store | SQLite-WASM on OPFS (fallback: IndexedDB through Dexie) | Real queries, FTS5 search, backlinks as a table |
| State | Zustand | Small, works outside React for workers |
| Search | SQLite FTS5 in a Web Worker | Instant search over the vault |
| Graph view | d3-force on canvas | Backlink graph per vault |
| Sync (phase 3) | WebCrypto AES-GCM per note. Vault key wrapped by a key derived with Argon2id. Server: Postgres for routing metadata plus object storage for ciphertext. | The server never sees plaintext |
| Auth (phase 3) | Passkeys (WebAuthn) first, email magic link as fallback | No passwords to leak |

## As built (2026-12-20)

Phases 0 to 3a shipped with option A, but several stack choices above changed on the way. The table records what the code uses and why, so the proposed stack is not read as current.

| Concern | Proposed | Built | Why it changed |
|---|---|---|---|
| Local store | SQLite-WASM on OPFS | IndexedDB directly, behind the `VaultStore` interface (`src/vault/store.js`), with shared contract tests for the memory and IndexedDB stores | Enough for vaults of hundreds of notes, and no WASM download. SQLite stays possible behind the same interface. |
| State | Zustand | React state and hooks (`useVault`, a workspace reducer) | No state needed to live outside React, since nothing runs in a worker. |
| Search | SQLite FTS5 in a Web Worker | Exact, in-memory search over the open vault (`src/search/searchNotes.js`) | Fast enough at the sizes in use, and needs no index to keep in step. |
| Graph view | d3-force on canvas | Own seeded force layout drawn as SVG, in a lazy Graph tab, capped at 1500 notes | No dependency, and dots are real elements for focus and keyboard use. |
| Key derivation | Argon2id | PBKDF2-SHA256, 600,000 iterations (WebCrypto) for the encrypted backup and the vault lock | Built into every browser; Argon2id needs a WASM dependency. Revisit for sync. |
| Encryption at rest | Only for sync | Opt-in vault lock: every vault and note sealed with AES-256-GCM in IndexedDB | Pentest notes are sensitive on disk too, not only on a server. |
| Folder export | A plain folder of `.md` files | A dated `.zip` of the vault's Markdown in its folders, from an own stored-only zip writer | Browsers download files, not folders. |
| Classic Lab Notes screen | Retired once migrated | Removed, and so is its import (2026-12-22). Cases imported earlier stay in "Lab Notes (imported)"; turning the lock on deletes any plain-text copy left in `localStorage` | It was the last place notes were written as plain text in `localStorage`. |
| Classic Flow Map screen | Retired once flow templates cover it | Removed. Each stage's guidance shows in the side pane beside a flow note (`src/data/flowGuidance.js`). | The classic screen's guidance now lives beside the notes that use it. |
| Edits in two tabs | Not planned | Each note has a revision; a stale save becomes a "(conflict …)" copy, and tabs announce changes on a `BroadcastChannel` | Needed before sync; also fixed silent overwrites between tabs. |

Sync and accounts (phase 3b) are still open; the hosting comparison is ADR-0002.

## Consequences

- **Easier:** one place for notes, tools, flows and evidence. Findings link to the tool runs that proved them. Reports come out of notes.
- **Kept as is:** the 81 files in `src/utils` (pure, tested functions) become the engine behind tool blocks. The redesign replaces the shell, editor and storage, not the tools.
- **Harder:** editor UX, migrating existing Lab Notes from localStorage, and later key management and recovery for sync.
- **To revisit:** whether team vaults need a server-side role model; whether any opt-in, non-E2EE features (such as hosted AI) are worth offering per vault.

## Feature mapping

| Today | Becomes |
|---|---|
| Lab Notes case files | Vaults (one per engagement or CTF) |
| 40 tools | Live blocks plus command palette entries |
| 26 Flow Map flows | Template notes with checklists that insert tool blocks |
| 19 tool guides, 51 agent skills | A read-only reference vault you can `[[link]]` into |
| Flow progress in sessionStorage | Checkbox state inside the note |

## Action items

1. [x] Pick the name: **Rootbook** (chosen 2026-12-08).
2. [ ] Check domain and trademark availability for Rootbook (still unverified).
3. [x] Phase 0: new shell (three panes, file tree, tabs), the vault storage interface, and migration of existing Lab Notes.
4. [x] Phase 1: CodeMirror editor, `tool:*` blocks for the 40 tools, command palette. Phase 1b gave all 40 tools saved adapters (done 2026-12-12).
5. [x] Phase 2: backlinks, graph view, flow templates, report export (Markdown, PDF), search. All done by 2026-12-17.
6. [ ] Phase 3: accounts (passkeys) and E2EE sync. The threat model is in `docs/security/threat-model.md`. Phase 3a, an encrypted vault backup file, comes first (`docs/superpowers/specs/2026-12-17-rootbook-encrypted-backup-design.md`), then an opt-in lock that encrypts the vault at rest (`docs/superpowers/specs/2026-12-17-rootbook-vault-lock-design.md`); phase 3b, accounts and the sync server, waits on a hosting decision, compared in `docs/adr/0002-sync-hosting.md`.
7. [ ] Phase 4: shared team vaults, which need an ADR on key sharing.

## Note: Vellum replaces the graph-paper look

The graph-paper look described in this ADR is replaced by the Vellum look (light pages in a leather binding). See `docs/superpowers/specs/2026-12-13-rootbook-vellum-redesign-design.md`.
