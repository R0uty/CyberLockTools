# Rootbook Phase 0: Shell and Vault Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the page-based app with the Rootbook three-pane shell (file tree, tabbed notes, side pane). Notes are stored in a local vault behind a storage interface, existing Lab Notes case files migrate into it, and every existing tool and page stays reachable as a tab.

**Architecture:** There are two new areas.
- `src/vault/` is pure storage and model code: a `VaultStore` interface with a memory implementation and an IndexedDB implementation, plus the note model and the Lab Notes migration.
- `src/shell/` is the React UI: the layout, a tab reducer, the file tree, the note pane, and an adapter that hosts the legacy pages as tabs.

`App.jsx` boots the store, runs the migration once, and renders the shell. The legacy pages and all 40 tools are not rewritten; they are mounted inside tabs.

**Tech Stack:** React 19, Vite 8, Vitest 3 with jsdom and Testing Library, IndexedDB, js-yaml (already a dependency), marked plus the existing `sanitizeHtml`, self-hosted IBM Plex through `@fontsource`.

**Spec:** `docs/adr/0001-workbook-redesign.md` (phase 0 action item) and `docs/redesign/rootbook-brainstorm.html` (look and feel tokens).

## Global Constraints

- Product name in the UI and `<title>`: `Rootbook`.
- Nothing leaves the browser. Do not add network calls. The CSP in `index.html` stays as it is (`font-src 'self' data:`, `connect-src 'self'`), so fonts must be self-hosted.
- Do not delete or modify the `lab-workspace-cases` localStorage key. Migration copies from it; it never moves data out of it.
- Rendered note Markdown always passes through `sanitizeHtml` from `src/utils/htmlSanitizer.js`.
- Do not change files in `src/utils/*` except where a task names them. The tools in `src/tools/*` are mounted, not edited.
- Colour tokens (light / dark):
  - `--paper #ffffff / #0e1519`
  - `--ink #0c1b24 / #e4ecef`
  - `--grid #dbe7f3 / #18242b`
  - `--rule #d3dde4 / #24333b`
  - `--panel #f5f8fb / #131d22`
  - `--red #d62f26 / #ff5f52` (findings, severity, destructive)
  - `--blue #2453d1 / #7ea2ff` (links, tool blocks, focus)
- Type: IBM Plex Sans (400, 500, 600, 700) for the UI and IBM Plex Mono (400, 500) for code and output. Sizes: 14px chrome, 16px note text, 30px note title, 13px mono output.
- Radius: 6px for controls, 8px for blocks, 10px for windows. Use 1px rules, not shadows.
- Phase 0 storage is IndexedDB. SQLite-WASM arrives with search in phase 2 behind the same `VaultStore` interface. This deliberately narrows the ADR, so record it in the ADR in Task 9.
- Out of scope for phase 0: CodeMirror, `tool:*` blocks, the command palette, backlinks, graph view, export, accounts.

## Review Focus

1. **Script in a note.** A note body such as `<img src=x onerror=alert(1)>` or `[x](javascript:alert(1))` must render inert in preview. Test: Task 7, `preview strips script vectors`.
2. **Case title with path characters.** A Lab Notes case titled `Recon / api.acme.test: day 2` must become one note, not nested folders, and two cases with the same title must not collide. Tests: Task 1 `sanitizeFileName`, and Task 4 `duplicate titles get numbered paths`.
3. **Migration runs twice.** A reload during migration, or a second boot, must not duplicate notes. Test: Task 4, `migration is idempotent`.
4. **IndexedDB unavailable.** In private windows or blocked storage, the app must still open on the memory store and show a "Not saved: storage unavailable" banner. Test: Task 3 `openVaultStore falls back to memory`, and Task 9 `shows not-saved banner on memory store`.
5. **Broken frontmatter.** A note whose YAML does not parse must still open and edit, with properties shown as empty and the raw text kept. Test: Task 1, `parseFrontmatter tolerates invalid YAML`.

---

## Before you start

The working tree on `main` has the user's uncommitted changes, including deleted `Contact` files and new tests. Do not stash, commit or discard them for the user. Ask them to commit first, then create a worktree on branch `rootbook/phase-0` from that commit (see `superpowers:using-git-worktrees`). Run `npm install` and `npm run test` in the worktree, and record the baseline pass count.

## File Structure

```
src/vault/
  note.js               note model: paths, file names, frontmatter
  note.test.js
  store.js              VaultStore contract (JSDoc typedefs) + createMemoryStore()
  storeContract.js      shared test suite run against every store
  memoryStore.test.js
  indexedDbStore.js     createIndexedDbStore(), openVaultStore()
  indexedDbStore.test.js
  migrateLabNotes.js    Lab Notes case files → vault notes
  migrateLabNotes.test.js
src/shell/
  workspace.js          tab reducer + persistence (pure)
  workspace.test.js
  tree.js               buildTree(notes) (pure)
  tree.test.js
  FileTree.jsx
  NotePane.jsx
  NotePane.test.jsx
  SidePane.jsx
  TabBar.jsx
  LegacyView.jsx        hosts old pages/tools inside a tab
  Shell.jsx
  Shell.test.jsx
  useVault.js           React hook over a VaultStore
src/styles/shell/
  tokens.css            colour, type, radius tokens (light + dark)
  shell.css
src/App.jsx             rewritten: boot store → migrate → <Shell>
src/main.jsx            imports @fontsource CSS
index.html              title/meta renamed to Rootbook
```

---

### Task 1: Note model

**Files:**
- Create: `src/vault/note.js`
- Test: `src/vault/note.test.js`

**Interfaces:**
- Produces:
  - `type Note = { id: string, vaultId: string, path: string, body: string, createdAt: string, updatedAt: string }`. `path` is relative, uses `/` separators and ends in `.md`. `body` is the full Markdown text, frontmatter included.
  - `sanitizeFileName(name: string): string`
  - `normalizePath(path: string): string`
  - `titleFromPath(path: string): string`
  - `parseFrontmatter(body: string): { data: object, content: string, error: string | null }`
  - `serializeFrontmatter(data: object, content: string): string`
  - `createNote({ vaultId, path, body = '', id? }): Note`. It uses `crypto.randomUUID()` when `id` is omitted and stamps both times with `new Date().toISOString()`.

- [ ] **Step 1: Write the failing tests**

```js
it('sanitizeFileName replaces path and reserved characters', () => {
  expect(sanitizeFileName('Recon / api.acme.test: day 2')).toBe('Recon - api.acme.test - day 2')
  expect(sanitizeFileName('  ')).toBe('Untitled')
  expect(sanitizeFileName('a\\b*c?d"e<f>g|h')).toBe('a-b-c-d-e-f-g-h')
})
it('normalizePath trims slashes, collapses repeats, adds .md', () => {
  expect(normalizePath('/Findings//F-03 ')).toBe('Findings/F-03.md')
  expect(normalizePath('Notes/a.md')).toBe('Notes/a.md')
})
it('normalizePath rejects traversal segments', () => {
  expect(() => normalizePath('../etc/passwd')).toThrow('Invalid path')
})
it('titleFromPath returns the last segment without .md', () => {
  expect(titleFromPath('Findings/F-03 JWT.md')).toBe('F-03 JWT')
})
it('parseFrontmatter reads YAML between --- fences', () => {
  const r = parseFrontmatter('---\nseverity: High\ntags: [jwt]\n---\n# F-03\n')
  expect(r).toEqual({ data: { severity: 'High', tags: ['jwt'] }, content: '# F-03\n', error: null })
})
it('parseFrontmatter returns empty data with no fence', () => {
  expect(parseFrontmatter('hello')).toEqual({ data: {}, content: 'hello', error: null })
})
it('parseFrontmatter tolerates invalid YAML', () => {
  const r = parseFrontmatter('---\nseverity: [High\n---\nbody')
  expect(r.data).toEqual({})
  expect(r.content).toBe('body')
  expect(r.error).toMatch(/./)
})
it('serializeFrontmatter round-trips', () => {
  const body = serializeFrontmatter({ severity: 'High' }, '# F-03\n')
  expect(parseFrontmatter(body).data).toEqual({ severity: 'High' })
  expect(serializeFrontmatter({}, 'x')).toBe('x')
})
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/vault/note.test.js`
Expected: FAIL, because the module `./note` is not found.

- [ ] **Step 3: Implement `src/vault/note.js`**

- `sanitizeFileName`:
  - Replace runs of `/ \ : * ? " < > |`, each with its surrounding spaces, by a single `-`. If the run had a space on either side, write ` - ` instead.
  - Collapse whitespace and trim.
  - Cap the result at 120 characters.
  - Return `'Untitled'` when the result is empty.
- `parseFrontmatter`: use `js-yaml`'s `load`. Treat a non-object result as `{}`.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run src/vault/note.test.js`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add src/vault/note.js src/vault/note.test.js
git commit -m "feat(vault): add note model with path and frontmatter helpers"
```

---

### Task 2: VaultStore contract and memory store

**Files:**
- Create: `src/vault/store.js`, `src/vault/storeContract.js`
- Test: `src/vault/memoryStore.test.js`

**Interfaces:**
- Consumes: `Note`, `createNote` and `normalizePath` from Task 1.
- Produces:
  - `type Vault = { id: string, name: string, kind: 'engagement' | 'ctf' | 'personal', createdAt: string }`
  - `type VaultStore = { kind: 'memory' | 'indexeddb', listVaults(): Promise<Vault[]>, createVault({ name, kind, id? }): Promise<Vault>, listNotes(vaultId): Promise<Note[]>, getNote(id): Promise<Note | null>, putNote(note): Promise<Note>, deleteNote(id): Promise<void>, getMeta(key): Promise<any>, setMeta(key, value): Promise<void> }`
  - `putNote` upserts. It normalizes `path`, sets `updatedAt` to now, and keeps `createdAt` from the existing record. It throws `Error` with `code === 'PATH_TAKEN'` when another note in the same vault already has that path.
  - `listNotes` sorts by `path` (locale compare). `listVaults` sorts by `createdAt`.
  - `createMemoryStore(): VaultStore` with `kind: 'memory'`.
  - `runStoreContract(name: string, makeStore: () => Promise<VaultStore>)`, a function in `storeContract.js` that declares the `describe` block below.

- [ ] **Step 1: Write the contract suite in `storeContract.js` and call it from `memoryStore.test.js`**

```js
export function runStoreContract(name, makeStore) {
  describe(`${name} VaultStore contract`, () => {
    let store, vault
    beforeEach(async () => { store = await makeStore(); vault = await store.createVault({ name: 'acme', kind: 'engagement' }) })
    it('creates and lists vaults', async () => {
      expect((await store.listVaults()).map(v => v.name)).toEqual(['acme'])
    })
    it('puts, gets and lists notes sorted by path', async () => {
      await store.putNote(createNote({ vaultId: vault.id, path: 'b.md' }))
      const a = await store.putNote(createNote({ vaultId: vault.id, path: 'Findings/a' }))
      expect(a.path).toBe('Findings/a.md')
      expect((await store.getNote(a.id)).path).toBe('Findings/a.md')
      expect((await store.listNotes(vault.id)).map(n => n.path)).toEqual(['b.md', 'Findings/a.md'])
    })
    it('keeps createdAt and bumps updatedAt on update', async () => {
      const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md', body: '1' }))
      await new Promise(r => setTimeout(r, 5))
      const u = await store.putNote({ ...n, body: '2' })
      expect(u.createdAt).toBe(n.createdAt)
      expect(u.updatedAt > n.updatedAt).toBe(true)
    })
    it('rejects a duplicate path in the same vault', async () => {
      await store.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))
      await expect(store.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))).rejects.toMatchObject({ code: 'PATH_TAKEN' })
    })
    it('allows the same path in another vault', async () => {
      const other = await store.createVault({ name: 'ctf', kind: 'ctf' })
      await store.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))
      await expect(store.putNote(createNote({ vaultId: other.id, path: 'x.md' }))).resolves.toBeTruthy()
    })
    it('deletes notes', async () => {
      const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))
      await store.deleteNote(n.id)
      expect(await store.getNote(n.id)).toBeNull()
    })
    it('stores meta values', async () => {
      await store.setMeta('migration', { v: 1 })
      expect(await store.getMeta('migration')).toEqual({ v: 1 })
      expect(await store.getMeta('missing')).toBeUndefined()
    })
  })
}
```

`memoryStore.test.js` calls `runStoreContract('memory', async () => createMemoryStore())`.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/vault/memoryStore.test.js`
Expected: FAIL, because `createMemoryStore` is not exported.

- [ ] **Step 3: Implement `createMemoryStore()` in `src/vault/store.js`**

Back it with Maps. Return copies (`structuredClone`) so callers cannot mutate the stored records. Put the JSDoc typedefs for `Vault` and `VaultStore` at the top of the file.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run src/vault/memoryStore.test.js`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add src/vault/store.js src/vault/storeContract.js src/vault/memoryStore.test.js
git commit -m "feat(vault): define VaultStore contract and memory store"
```

---

### Task 3: IndexedDB store with fallback

**Files:**
- Create: `src/vault/indexedDbStore.js`
- Test: `src/vault/indexedDbStore.test.js`
- Modify: `package.json`, adding the dev dependency `fake-indexeddb`

**Interfaces:**
- Consumes: `runStoreContract` and `createMemoryStore` from Task 2.
- Produces:
  - `createIndexedDbStore({ dbName = 'rootbook', indexedDB = globalThis.indexedDB } = {}): Promise<VaultStore>` with `kind: 'indexeddb'`.
  - `openVaultStore(options?): Promise<VaultStore>`. It returns the IndexedDB store, or `createMemoryStore()` if opening throws or `indexedDB` is undefined. It never rejects.
- DB version 1 has three object stores:
  - `vaults` (keyPath `id`)
  - `notes` (keyPath `id`, with a unique compound index `vault_path` on `['vaultId', 'path']` and an index `vaultId`)
  - `meta` (out-of-line keys)
- `PATH_TAKEN` comes from the unique index's `ConstraintError`, mapped to `Error` with `code: 'PATH_TAKEN'`.

- [ ] **Step 1: Install the test dependency**

Run: `npm i -D fake-indexeddb`
Expected: it appears in `devDependencies`.

- [ ] **Step 2: Write the failing tests**

```js
import { IDBFactory } from 'fake-indexeddb'
runStoreContract('indexeddb', () => createIndexedDbStore({ dbName: `t-${crypto.randomUUID()}`, indexedDB: new IDBFactory() }))

it('persists across reopen', async () => {
  const factory = new IDBFactory()
  const s1 = await createIndexedDbStore({ dbName: 'p', indexedDB: factory })
  const v = await s1.createVault({ name: 'a', kind: 'personal' })
  const s2 = await createIndexedDbStore({ dbName: 'p', indexedDB: factory })
  expect((await s2.listVaults())[0].id).toBe(v.id)
})
it('openVaultStore falls back to memory', async () => {
  const broken = { open() { throw new DOMException('denied', 'SecurityError') } }
  expect((await openVaultStore({ indexedDB: broken })).kind).toBe('memory')
  expect((await openVaultStore({ indexedDB: undefined })).kind).toBe('memory')
})
```

- [ ] **Step 3: Run the tests and confirm they fail**

Run: `npx vitest run src/vault/indexedDbStore.test.js`
Expected: FAIL, because the module is not found.

- [ ] **Step 4: Implement `src/vault/indexedDbStore.js`**

Use raw IndexedDB wrapped in small promise helpers; do not add a library. Do the `putNote` read-merge-write inside a single `readwrite` transaction on `notes`.

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `npx vitest run src/vault/indexedDbStore.test.js`
Expected: PASS (9 tests).

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/vault/indexedDbStore.js src/vault/indexedDbStore.test.js
git commit -m "feat(vault): add IndexedDB store with memory fallback"
```

---

### Task 4: Lab Notes migration

**Files:**
- Create: `src/vault/migrateLabNotes.js`
- Test: `src/vault/migrateLabNotes.test.js`

**Interfaces:**
- Consumes:
  - `readWorkspaceCases()` from `src/utils/labWorkspace.js`. It is unchanged and already tolerates corrupt JSON by returning `[]`.
  - `VaultStore` from Task 2.
  - `createNote`, `sanitizeFileName` and `serializeFrontmatter` from Task 1.
- Produces:
  - `MIGRATION_KEY = 'migration:lab-notes:v1'`
  - `LAB_NOTES_VAULT_ID = 'vault:lab-notes'`
  - `caseToNote(caseFile, vaultId, path): Note`. Its `id` is `` `case:${caseFile.id}` ``.
  - `migrateLabNotes(store, readCases = readWorkspaceCases): Promise<{ migrated: number, skipped: number, vaultId: string | null }>`
- Behaviour:
  - If `getMeta(MIGRATION_KEY)` is set, it returns `{ migrated: 0, skipped: 0, vaultId: null }` straight away.
  - If there are no cases, it sets the meta and returns `vaultId: null`. It does not create an empty vault.
  - Otherwise it creates the vault `{ id: LAB_NOTES_VAULT_ID, name: 'Lab Notes (imported)', kind: 'personal' }` if that vault is missing.
  - Each case becomes `Cases/<sanitizeFileName(title || 'Untitled case')>.md`. A path already taken by another case's note gets ` (2)`, ` (3)` and so on appended.
  - It skips a case whose note id already exists, which counts as `skipped`, and skips cases with no `id`.
  - It sets the meta last, to `{ at: ISO time, migrated }`.
- Note body: frontmatter, then content.
  - Frontmatter: `source: lab-notes`, `flow: flowLabel`, `stage: currentStageLabel`, `tags`, `created: createdAt`, `evidence: evidenceCount`, `decisions: decisionCount`, and `snapshot` (the whole `caseFile.snapshot`, kept so a later phase can resume it in Flow Map).
  - Content: `# <title>`, a blank line, then `caseFile.notes`, or `_No notes were saved with this case._` when empty, followed by one trailing `\n`.

- [ ] **Step 1: Write the failing tests**

```js
const cases = [
  { id: 'c1', title: 'Recon / api.acme.test: day 2', tags: ['recon'], createdAt: '2026-11-01T10:00:00.000Z', flowLabel: 'Recon', currentStageLabel: 'Subdomains', notes: 'found 14 hosts', evidenceCount: 2, decisionCount: 1, snapshot: { selectedFlow: 'recon' } },
  { id: 'c2', title: 'Same', tags: [], notes: '', snapshot: {} },
  { id: 'c3', title: 'Same', tags: [], notes: '', snapshot: {} },
  { title: 'no id', snapshot: {} },
]
it('migrates cases into one vault with flat sanitized paths', async () => {
  const store = createMemoryStore()
  const r = await migrateLabNotes(store, () => cases)
  expect(r).toEqual({ migrated: 3, skipped: 1, vaultId: LAB_NOTES_VAULT_ID })
  const paths = (await store.listNotes(LAB_NOTES_VAULT_ID)).map(n => n.path)
  expect(paths).toContain('Cases/Recon - api.acme.test - day 2.md')
})
it('duplicate titles get numbered paths', async () => {
  const store = createMemoryStore()
  await migrateLabNotes(store, () => cases)
  const paths = (await store.listNotes(LAB_NOTES_VAULT_ID)).map(n => n.path)
  expect(paths).toEqual(expect.arrayContaining(['Cases/Same.md', 'Cases/Same (2).md']))
})
it('writes frontmatter, title and notes, keeping the snapshot', async () => {
  const store = createMemoryStore()
  await migrateLabNotes(store, () => cases)
  const note = await store.getNote('case:c1')
  const { data, content } = parseFrontmatter(note.body)
  expect(data).toMatchObject({ source: 'lab-notes', flow: 'Recon', stage: 'Subdomains', tags: ['recon'], evidence: 2, snapshot: { selectedFlow: 'recon' } })
  expect(content).toBe('# Recon / api.acme.test: day 2\n\nfound 14 hosts\n')
})
it('migration is idempotent', async () => {
  const store = createMemoryStore()
  await migrateLabNotes(store, () => cases)
  const again = await migrateLabNotes(store, () => cases)
  expect(again.migrated).toBe(0)
  expect(await store.listNotes(LAB_NOTES_VAULT_ID)).toHaveLength(3)
})
it('resumes after a partial run without duplicates', async () => {
  const store = createMemoryStore()
  await store.createVault({ id: LAB_NOTES_VAULT_ID, name: 'Lab Notes (imported)', kind: 'personal' })
  await store.putNote(caseToNote(cases[0], LAB_NOTES_VAULT_ID, 'Cases/x.md'))
  const r = await migrateLabNotes(store, () => cases)
  expect(r).toMatchObject({ migrated: 2, skipped: 2 })
})
it('does nothing visible when there are no cases', async () => {
  const store = createMemoryStore()
  expect(await migrateLabNotes(store, () => [])).toEqual({ migrated: 0, skipped: 0, vaultId: null })
  expect(await store.listVaults()).toEqual([])
  expect(await store.getMeta(MIGRATION_KEY)).toBeTruthy()
})
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/vault/migrateLabNotes.test.js`
Expected: FAIL, because the module is not found.

- [ ] **Step 3: Implement `src/vault/migrateLabNotes.js`** as described in the Interfaces block.

- [ ] **Step 4: Run the tests, plus the existing Lab Notes tests, and confirm they pass**

Run: `npx vitest run src/vault/migrateLabNotes.test.js src/utils/labWorkspace.test.js src/pages/LabNotes.test.jsx`
Expected: PASS. The existing tests are unchanged.

- [ ] **Step 5: Commit**

```bash
git add src/vault/migrateLabNotes.js src/vault/migrateLabNotes.test.js
git commit -m "feat(vault): migrate Lab Notes case files into a vault"
```

---

### Task 5: Workspace tabs

**Files:**
- Create: `src/shell/workspace.js`
- Test: `src/shell/workspace.test.js`

**Interfaces:**
- Produces:
  - `type Tab = { kind: 'note', noteId: string } | { kind: 'view', view: 'tools' | 'flow-map' | 'skills' | 'tool-guides' | 'lab-notes' | 'about', category?: string | null } | { kind: 'tool', title: string }`
  - `tabKey(tab: Tab): string` returns `note:<id>`, `view:<view>` or `tool:<title>`.
  - `type WorkspaceState = { vaultId: string | null, tabs: Tab[], activeKey: string | null }`
  - `initialWorkspace: WorkspaceState`, which is `{ vaultId: null, tabs: [], activeKey: null }`.
  - `workspaceReducer(state, action): WorkspaceState`. Actions:
    - `{ type: 'open', tab }` focuses the tab if it is already open. Otherwise it inserts the tab right after the active one and activates it. For a `view` tab that is already open, `category` is replaced.
    - `{ type: 'close', key }` activates the right neighbour, else the left one, else `null`.
    - `{ type: 'activate', key }`
    - `{ type: 'setVault', vaultId }` drops all note tabs and keeps view and tool tabs.
    - `{ type: 'pruneNotes', existingIds: string[] }` drops note tabs whose ids are missing and fixes `activeKey`.
  - `WORKSPACE_STORAGE_KEY = 'rootbook-workspace-v1'`
  - `loadWorkspace(read = readLocalValue): WorkspaceState` returns `initialWorkspace` when the stored value is missing or malformed, and drops tabs with an unknown `kind`.
  - `saveWorkspace(state, write = writeLocalValue): void`

- [ ] **Step 1: Write the failing tests**

```js
const n = id => ({ kind: 'note', noteId: id })
const open = (s, tab) => workspaceReducer(s, { type: 'open', tab })
it('opens, focuses existing and inserts after active', () => {
  let s = open(open(initialWorkspace, n('a')), n('b'))
  s = workspaceReducer(s, { type: 'activate', key: 'note:a' })
  s = open(s, n('c'))
  expect(s.tabs.map(tabKey)).toEqual(['note:a', 'note:c', 'note:b'])
  expect(open(s, n('b')).tabs).toHaveLength(3)
  expect(open(s, n('b')).activeKey).toBe('note:b')
})
it('close activates right neighbour, then left, then null', () => {
  let s = [n('a'), n('b'), n('c')].reduce(open, initialWorkspace)
  s = workspaceReducer(workspaceReducer(s, { type: 'activate', key: 'note:b' }), { type: 'close', key: 'note:b' })
  expect(s.activeKey).toBe('note:c')
  s = workspaceReducer(s, { type: 'close', key: 'note:c' })
  expect(s.activeKey).toBe('note:a')
  expect(workspaceReducer(s, { type: 'close', key: 'note:a' }).activeKey).toBeNull()
})
it('setVault drops note tabs only', () => {
  const s = [n('a'), { kind: 'tool', title: 'Base64' }].reduce(open, initialWorkspace)
  expect(workspaceReducer(s, { type: 'setVault', vaultId: 'v2' }).tabs.map(tabKey)).toEqual(['tool:Base64'])
})
it('pruneNotes removes tabs for deleted notes', () => {
  const s = [n('a'), n('gone')].reduce(open, initialWorkspace)
  const p = workspaceReducer(s, { type: 'pruneNotes', existingIds: ['a'] })
  expect(p.tabs.map(tabKey)).toEqual(['note:a'])
  expect(p.activeKey).toBe('note:a')
})
it('loadWorkspace survives garbage', () => {
  expect(loadWorkspace(() => '{nope')).toEqual(initialWorkspace)
  expect(loadWorkspace(() => JSON.stringify({ vaultId: 'v', tabs: [{ kind: 'evil' }, n('a')], activeKey: 'note:a' })).tabs).toEqual([n('a')])
})
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/shell/workspace.test.js`
Expected: FAIL, because the module is not found.

- [ ] **Step 3: Implement `src/shell/workspace.js`**

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run src/shell/workspace.test.js`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/shell/workspace.js src/shell/workspace.test.js
git commit -m "feat(shell): add tab workspace reducer with persistence"
```

---

### Task 6: File tree

**Files:**
- Create: `src/shell/tree.js`, `src/shell/FileTree.jsx`
- Test: `src/shell/tree.test.js`

**Interfaces:**
- Consumes: `Note` and `titleFromPath` from Task 1.
- Produces:
  - `type TreeNode = { type: 'folder', name: string, path: string, children: TreeNode[] } | { type: 'note', name: string, path: string, noteId: string }`
  - `buildTree(notes: Note[]): TreeNode[]`. Folders come before notes at each level, and each group is sorted case-insensitively. A note's `name` is `titleFromPath(path)`.
  - The component `<FileTree notes activeNoteId onOpen(noteId) onCreate(folderPath) />` renders `role="tree"` with `treeitem`s. A folder is a `<button aria-expanded>` that toggles. Expanded state is kept in component state, and every folder is open by default. Each folder row has a button labelled `New note in <folder name>`, and there is a top-level "New note" button that calls `onCreate('')`.
  - When `notes` is empty, it shows the empty state "No notes yet" with the New note button.

- [ ] **Step 1: Write the failing tests**

```js
const note = (id, path) => ({ id, path, vaultId: 'v', body: '', createdAt: '', updatedAt: '' })
it('nests folders and sorts folders first', () => {
  const t = buildTree([note('1', 'b.md'), note('2', 'Findings/F-03.md'), note('3', 'a.md'), note('4', 'Findings/Sub/x.md')])
  expect(t.map(x => x.name)).toEqual(['Findings', 'a', 'b'])
  expect(t[0].children.map(x => x.name)).toEqual(['Sub', 'F-03'])
  expect(t[0].children[0].path).toBe('Findings/Sub')
})
it('returns [] for no notes', () => { expect(buildTree([])).toEqual([]) })
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/shell/tree.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement `buildTree` and `FileTree.jsx`**

Rows are 28px tall with 14px text. The active row uses `--blue` text on a blue tint. Indent 14px per level.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run src/shell/tree.test.js`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/shell/tree.js src/shell/tree.test.js src/shell/FileTree.jsx
git commit -m "feat(shell): add file tree"
```

---

### Task 7: Note pane

**Files:**
- Create: `src/shell/NotePane.jsx`, `src/shell/SidePane.jsx`
- Test: `src/shell/NotePane.test.jsx` (`/* @vitest-environment jsdom */`)

**Interfaces:**
- Consumes: `Note`, `parseFrontmatter` and `titleFromPath` from Task 1; `sanitizeHtml` from `src/utils/htmlSanitizer.js`; `marked`.
- Produces:
  - `<NotePane note onSave(note): Promise<Note> onRename(note, newPath): Promise<Note> onDelete(note): Promise<void> autosaveMs={400} />`. It has a title field (the editable file name), Edit and Preview toggle buttons (`aria-pressed`), a `<textarea aria-label="Note text">` in Edit mode, sanitized HTML in Preview mode, a save status ("Saved", "Saving…" or "Not saved: <message>"), and a Delete button that asks for confirmation inline with "Delete <title>? This cannot be undone." plus Cancel and Delete buttons. It must not use `window.confirm`.
  - A rename that is rejected with `PATH_TAKEN` shows "A note with that name already exists" and puts the old name back.
  - `<SidePane note />` shows "Properties" (frontmatter as a definition list, with values JSON-stringified when they are not strings, and `snapshot` hidden) and an "Outline" of the `#` and `##` headings. A frontmatter `error` shows "Properties could not be read: the YAML is invalid".

- [ ] **Step 1: Write the failing tests**

```js
const base = { id: 'n1', vaultId: 'v', path: 'Findings/F-03.md', body: '---\nseverity: High\n---\n# F-03\n', createdAt: '', updatedAt: '' }
it('autosaves edits after the debounce', async () => {
  vi.useFakeTimers()
  const onSave = vi.fn(async n => n)
  render(<NotePane note={base} onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} autosaveMs={400} />)
  fireEvent.change(screen.getByLabelText('Note text'), { target: { value: 'changed' } })
  expect(onSave).not.toHaveBeenCalled()
  await act(() => vi.advanceTimersByTimeAsync(400))
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ body: 'changed' }))
  vi.useRealTimers()
})
it('preview strips script vectors', () => {
  const evil = { ...base, body: '<img src=x onerror="alert(1)">\n\n[x](javascript:alert(1))\n\n<script>alert(1)</script>' }
  const { container } = render(<NotePane note={evil} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
  expect(container.innerHTML).not.toMatch(/onerror|javascript:|<script/i)
})
it('shows an error and restores the name on PATH_TAKEN', async () => {
  const onRename = vi.fn(async () => { throw Object.assign(new Error('taken'), { code: 'PATH_TAKEN' }) })
  render(<NotePane note={base} onSave={vi.fn()} onRename={onRename} onDelete={vi.fn()} />)
  const title = screen.getByLabelText('Note name')
  fireEvent.change(title, { target: { value: 'F-01' } })
  fireEvent.blur(title)
  expect(await screen.findByText('A note with that name already exists')).toBeTruthy()
  expect(title.value).toBe('F-03')
})
it('asks before deleting', async () => {
  const onDelete = vi.fn(async () => {})
  render(<NotePane note={base} onSave={vi.fn()} onRename={vi.fn()} onDelete={onDelete} />)
  fireEvent.click(screen.getByRole('button', { name: 'Delete note' }))
  expect(onDelete).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(onDelete).toHaveBeenCalledWith(base)
})
it('side pane lists properties and flags bad YAML', () => {
  const { rerender } = render(<SidePane note={base} />)
  expect(screen.getByText('severity')).toBeTruthy()
  rerender(<SidePane note={{ ...base, body: '---\na: [\n---\nx' }} />)
  expect(screen.getByText('Properties could not be read: the YAML is invalid')).toBeTruthy()
})
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/shell/NotePane.test.jsx`
Expected: FAIL.

- [ ] **Step 3: Implement `NotePane.jsx` and `SidePane.jsx`**

Renaming builds the new path from the current folder plus `sanitizeFileName(input)`. Flush any pending autosave when `note.id` changes or the component unmounts.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run src/shell/NotePane.test.jsx`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/shell/NotePane.jsx src/shell/SidePane.jsx src/shell/NotePane.test.jsx
git commit -m "feat(shell): add note pane with autosave, preview, rename and delete"
```

---

### Task 8: Shell layout, tabs, legacy views and theme

**Files:**
- Create:
  - `src/shell/Shell.jsx`, `src/shell/TabBar.jsx`, `src/shell/LegacyView.jsx`, `src/shell/useVault.js`
  - `src/styles/shell/tokens.css`, `src/styles/shell/shell.css`
- Test: `src/shell/Shell.test.jsx` (jsdom)
- Modify: `package.json`, adding the dependencies `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono`

**Interfaces:**
- Consumes: Tasks 2, 5, 6 and 7; `TOOL_CATALOG`, `buildToolComponentsFromModules` and the page components from today's `App.jsx`; `ToolContextPanel`; `restoreWorkspaceCaseSession`; `writeFlowMapRouteState`.
- Produces:
  - `useVault(store, vaultId): { notes: Note[], loading: boolean, error: string | null, createNote(folderPath): Promise<Note>, saveNote, renameNote(note, path), deleteNote(note), refresh() }`. `createNote` picks `Untitled.md`, then `Untitled 2.md` and so on, inside the folder.
  - `<LegacyView tab onOpenTab(tab) />` renders the old page for a `view` tab, or the tool component plus `ToolContextPanel` for a `tool` tab, inside `<Suspense>`. Its callbacks:
    - `onToolClick(title)` opens `{ kind: 'tool', title }`.
    - `onToolReferenceClick(name)` and `onOpenGuide(name)` open `{ kind: 'view', view: 'tool-guides', category: name }`.
    - `onOpenFlowStage(flowKey, stageId)` calls `writeFlowMapRouteState({ flowKey, stageId })`, then opens `{ kind: 'view', view: 'flow-map' }`.
    - `onOpenWorkspaceCase(caseFile)` calls `restoreWorkspaceCaseSession(caseFile)`, then opens flow-map.
  - `<TabBar tabs activeKey titles onActivate onClose />` renders `role="tablist"` with tabs that have `aria-selected`. Each close button has the label "Close <title>". A middle click closes the tab.
  - `<Shell store storageKind />` is laid out as a CSS grid with three columns: a 240px left pane, the main pane `minmax(0,1fr)`, and a 260px right pane.
    - The left pane has the vault picker (`<select aria-label="Vault">`, with a "New vault…" option that shows an inline name field), the FileTree, and a "Library" list (Tools, Flow Map, Pentesting tools, Agent skills, Lab Notes (classic), About) that opens view tabs.
    - The main pane has the TabBar and the active tab.
    - The right pane is the SidePane for an active note tab and is hidden otherwise.
    - The open vault is `workspace.vaultId` when that vault exists, otherwise the first vault by `createdAt`.
    - Workspace state is persisted with `saveWorkspace` on every change, and `pruneNotes` is dispatched after notes load.
    - Below 1000px the right pane is hidden. Below 700px the left pane becomes a drawer toggled by a "Files" button.
    - With no tabs open, the empty state reads "Open a note or a tool from the left" and offers New note and Open Tools buttons.
- Theme:
  - `tokens.css` defines the Global Constraints tokens under `:root` (light). It overrides them under both `@media (prefers-color-scheme: dark)` and `:root[data-theme="dark"]`.
  - The paper grid background (24px, `--grid` lines) appears only behind the empty state.
  - Import `@fontsource/ibm-plex-sans/{400,500,600,700}.css` and `@fontsource/ibm-plex-mono/{400,500}.css` in `src/main.jsx`.
  - The old `App.css` stays imported, because the legacy pages need it. Scope the new rules under `.rb-shell` so they do not collide.

- [ ] **Step 1: Install the fonts**

Run: `npm i @fontsource/ibm-plex-sans @fontsource/ibm-plex-mono`

- [ ] **Step 2: Write the failing tests**

```js
async function setup() {
  const store = createMemoryStore()
  const v = await store.createVault({ name: 'acme', kind: 'engagement' })
  await store.putNote(createNote({ vaultId: v.id, path: 'Findings/F-03.md', body: '# F-03' }))
  render(<Shell store={store} storageKind="indexeddb" />)
  return { store, v }
}
it('opens a note from the tree into a tab', async () => {
  await setup()
  fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
  expect(screen.getByRole('tab', { name: /F-03/, selected: true })).toBeTruthy()
  expect(screen.getByLabelText('Note text').value).toBe('# F-03')
})
it('opens a legacy tool as a tab from the library', async () => {
  await setup()
  fireEvent.click(await screen.findByRole('button', { name: 'Tools' }))
  expect(await screen.findByRole('tab', { name: /Tools/, selected: true })).toBeTruthy()
})
it('creates a new note in a folder', async () => {
  const { store, v } = await setup()
  fireEvent.click(await screen.findByRole('button', { name: 'New note in Findings' }))
  await waitFor(async () => expect((await store.listNotes(v.id)).map(n => n.path)).toContain('Findings/Untitled.md'))
})
it('closing a tab removes it', async () => {
  await setup()
  fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
  fireEvent.click(screen.getByRole('button', { name: 'Close F-03' }))
  expect(screen.queryByRole('tab', { name: /F-03/ })).toBeNull()
  expect(screen.getByText('Open a note or a tool from the left')).toBeTruthy()
})
```

Set up `localStorage` with the `createStorageMock` pattern from `src/pages/LabNotes.test.jsx`.

- [ ] **Step 3: Run the tests and confirm they fail**

Run: `npx vitest run src/shell/Shell.test.jsx`
Expected: FAIL.

- [ ] **Step 4: Implement `useVault`, `TabBar`, `LegacyView`, `Shell` and the two CSS files**

Move the tool-component construction (`import.meta.glob('../tools/*.jsx')` with `buildToolComponentsFromModules`) and the lazy page imports out of `App.jsx` into `LegacyView.jsx`.

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `npx vitest run src/shell`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/shell src/styles/shell src/main.jsx
git commit -m "feat(shell): add three-pane Rootbook shell with tabs and legacy views"
```

---

### Task 9: Boot, branding and docs

**Files:**
- Modify:
  - `src/App.jsx` (rewrite)
  - `index.html`, changing `<title>`, `og:title`, `description` and `author`, and leaving the CSP as it is
  - `README.md` (name, what it is, phase 0 status, storage and privacy section)
  - `docs/adr/0001-workbook-redesign.md`, adding a note that phase 0 ships IndexedDB and SQLite-WASM moves to phase 2
- Test: `src/App.test.jsx` (jsdom)

**Interfaces:**
- Consumes: `openVaultStore` (Task 3), `migrateLabNotes` (Task 4), `Shell` (Task 8).
- Produces: `App` with these props.
  - `openStore = openVaultStore`
  - `readCases = readWorkspaceCases`

  On mount, it opens the store and runs the migration. If `listVaults()` is empty afterwards, it creates the vault `{ name: 'My vault', kind: 'personal' }` with the note `Welcome.md`.

  The Welcome note's body explains three things in short Markdown: notes live in this browser only, the Library holds every tool, and Lab Notes cases were imported into "Lab Notes (imported)".

  While booting, it renders `role="status"` with the text "Opening your vault…". When `store.kind === 'memory'` it renders a red top banner: "Not saved: storage unavailable in this browser. Notes will be lost when you close the tab."

  When the migration result has `migrated > 0`, it calls `showFeedback('Imported <n> Lab Notes case files')`.

- [ ] **Step 1: Write the failing tests**

```js
it('boots into a welcome vault on first run', async () => {
  render(<App openStore={async () => createMemoryStoreAs('indexeddb')} readCases={() => []} />)
  expect(screen.getByRole('status').textContent).toMatch('Opening your vault')
  expect(await screen.findByRole('treeitem', { name: 'Welcome' })).toBeTruthy()
})
it('imports Lab Notes cases on boot', async () => {
  render(<App openStore={async () => createMemoryStoreAs('indexeddb')} readCases={() => [{ id: 'c1', title: 'Old case', tags: [], notes: '', snapshot: {} }]} />)
  expect(await screen.findByRole('option', { name: 'Lab Notes (imported)' })).toBeTruthy()
})
it('shows not-saved banner on memory store', async () => {
  render(<App openStore={async () => createMemoryStore()} readCases={() => []} />)
  expect(await screen.findByText(/Not saved: storage unavailable/)).toBeTruthy()
})
```

`createMemoryStoreAs(kind)` is a test helper: `({ ...createMemoryStore(), kind })`.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/App.test.jsx`
Expected: FAIL.

- [ ] **Step 3: Rewrite `App.jsx`; update `index.html`, `README.md` and the ADR**

In `README.md`, replace "R0uty's Cyber Lab" with "Rootbook". Rewrite the "Privacy model" section to say that notes are stored in IndexedDB on this device and that the old Lab Notes key is left untouched.

- [ ] **Step 4: Run the full checks**

Run: `npm run test && npm run lint && npm run build`
Expected: all pass. The test count is the baseline plus the new tests, and the build output contains no network URLs for fonts.

- [ ] **Step 5: Check in the browser**

Run: `npm run dev`. Open the app and confirm each of these:
- First load shows the Welcome note.
- A Lab Notes case saved on `main` appears under "Lab Notes (imported)".
- Edits survive a reload.
- The JWT Debugger opens as a tab and works.
- The dark theme follows the OS setting.
- At 375px width the Files drawer toggles.

- [ ] **Step 6: Commit**

```bash
git add src/App.jsx src/App.test.jsx index.html README.md docs/adr/0001-workbook-redesign.md
git commit -m "feat: boot Rootbook shell with vault, migration and new branding"
```
