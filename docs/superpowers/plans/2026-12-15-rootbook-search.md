# Rootbook Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Exact, case-insensitive (optionally case-sensitive) search across the open vault's notes, shown in the left column, that opens a note with the match selected.

**Architecture:** A pure matcher (`src/search/searchNotes.js`) runs over `vault.notes` in memory and returns grouped, capped results; tool blocks are matched on their decoded YAML values. The editor gains `selectRange` / `selectedText` on its handle, and NotePane applies a pending "reveal" once its editor mounts, relocating the match if the note changed. A lazy `SearchPanel` replaces the file tree in the left column, opened by Ctrl/Cmd+Shift+F, a palette command and a left-column button.

**Tech Stack:** React 19, Vite 8, Vitest 3 + jsdom + Testing Library, CodeMirror 6, js-yaml (already a dependency).

**Spec:** `docs/superpowers/specs/2026-12-15-rootbook-search-design.md`

## Global Constraints

- Search covers the open vault only; source of truth is `vault.notes` (`{ id, path, body }`). No new store method, no index written anywhere, nothing leaves the browser.
- No new dependency. CSP unchanged.
- Plain substring match; case-insensitive by default; "Match case" toggle. Query is trimmed at both ends; inner spaces matched as typed; newlines not accepted; empty query shows nothing.
- Dots, quotes, slashes, brackets, colons and Unicode match as typed (`admin'--` finds `admin'--`, never `admin`), including inside tool blocks.
- Inside a `tool:<slug>` fence, match the decoded `input` values and `output` text (`parseBlockBody`); a hit there opens the note at that block; unreadable block YAML is searched as raw text. Everywhere else, the stored text.
- The note path counts as a hit on the note.
- Results grouped by note in file-tree order (folders first, then names, as `src/shell/tree.js` sorts), one row per matching line, every match on the line marked; summary "N matches in M notes".
- Display limits: 200 matching lines in total, 20 per note, with "and N more in this note" and "Showing the first 200 matches"; counts stay exact.
- `\r\n` is treated as `\n` for lines and offsets.
- Entry points: Ctrl/Cmd+Shift+F, palette command "Search notes", left-column Search button (toggles). Search replaces the Notes tree; in the narrow layout it opens the drawer. Escape closes search, brings back the tree, returns focus to the opener, and is handled by search alone. Ctrl+Shift+K and other editor shortcuts are untouched. One-line editor selection becomes the starting query.
- Opening a hit: Edit mode (from Preview if needed), match selected and scrolled into view; if the note changed, find the same text on or nearest that line, else the line start, else the top.
- Query lives in Shell state for the session (not across reloads); kept on vault switch and rerun on the new vault, showing nothing while its notes load.
- Match mark readable in Light and Lamplight, not colour alone, visible in forced-colours mode. Vellum tokens only; Garamond never below 15px.
- Budgets: startup JS ≤ 145 kB gzip (about 126 now); NoteEditor chunk ≤ 122 kB gzip (120.15 now). SearchPanel loads on first use.

## Review Focus

1. Regex-special text (`a.b`, `(x)`, `*`, `$1`, `\d`) must match literally — `a.b` never matches `axb`. Pinned in Task 1.
2. Case-folding that changes string length (`İ`, `ẞ`) must not shift offsets: a match after `İstanbul` on the same line gets the right range. Pinned in Task 1.
3. A huge single line (minified tool output, 200 000 chars) yields a bounded snippet and doesn't stall typing. Pinned in Task 1.
4. A result for a note that was deleted or renamed after the search ran: results update from `notes`; opening a stale hit never throws. Pinned in Task 3.
5. Opening a hit when the note is already open in Preview, or not yet open (editor still lazy-loading): the match is still selected. Pinned in Task 2.

---

### Task 1: The matcher

**Files:**
- Create: `src/search/searchNotes.js`
- Create: `src/search/searchNotes.test.js`
- Modify: `src/shell/tree.js` (export `treeOrder`)
- Test: `src/shell/tree.test.js`

**Interfaces:**
- Consumes: `buildTree(notes)` (`src/shell/tree.js`); `openFence(line)`, `closesFence(line, fence)` (`src/vault/links.js`); `parseInfo(info)`, `parseBlockBody(body)` (`src/blocks/blockFormat.js`); `titleFromPath` (as tree.js uses it).
- Produces:
  - `treeOrder(notes) -> string[]` — note ids in file-tree order.
  - `normalizeQuery(raw: string) -> string` — trims both ends, cuts at the first `\n`/`\r`.
  - `searchNotes(notes, query, { matchCase = false } = {}) -> SearchResult` where
    `SearchResult = { totalMatches, totalNotes, shownLines, truncated: boolean, groups: Group[] }`,
    `Group = { noteId, path, title, folder, pathMatch: boolean, matchCount, lineCount, hiddenLines, hits: Hit[] }`,
    `Hit = { line /* 1-based */, snippet, marks: [start, end][] /* in snippet */, from, to /* body offsets of the first match on the line, \n-normalised */, text /* the matched text as stored */, block: null | { from /* offset of the opening fence line */ } }`.
    Constants exported: `MAX_LINES = 200`, `MAX_PER_NOTE = 20`, `SNIPPET_RADIUS = 60`.
  - `relocate(body, { from, to, text, line }) -> { from, to }` — exact text at `from` → same; else the occurrence of `text` whose line is nearest `line` (ties: earlier); else start of `line` (clamped to the last line) as a zero-length range.

- [ ] **Step 1: Write the failing tests** (`src/search/searchNotes.test.js`, `tree.test.js`)

```js
const n = (id, path, body) => ({ id, path, body })
test('treeOrder puts folders first, then names', () => {
  expect(treeOrder([n('b','b.md',''), n('a','Z/a.md',''), n('c','A.md','')])).toEqual(['a','c','b'])
})
test('matches literally, case-insensitive by default', () => {
  const r = searchNotes([n('1','x.md','axb\na.b\nA.B')], 'a.b')
  expect(r.totalMatches).toBe(2); expect(r.groups[0].hits.map(h => h.line)).toEqual([2,3])
})
test('match case', () => { expect(searchNotes([n('1','x.md','A.B a.b')], 'a.b', { matchCase: true }).totalMatches).toBe(1) })
test('payloads match as typed', () => {
  expect(searchNotes([n('1','x.md',"user=admin'-- \nadmin")], "admin'--").totalMatches).toBe(1)
})
test('offsets survive length-changing case folding', () => {
  const body = 'İstanbul token'
  const h = searchNotes([n('1','x.md', body)], 'token').groups[0].hits[0]
  expect(body.slice(h.from, h.to)).toBe('token')
})
test('every match on a line is marked, non-overlapping', () => {
  const h = searchNotes([n('1','x.md','aaaa')], 'aa').groups[0].hits[0]
  expect(h.marks).toHaveLength(2)
})
test('CRLF bodies count lines and offsets as LF', () => {
  const h = searchNotes([n('1','x.md','one\r\ntwo hit')], 'hit').groups[0].hits[0]
  expect(h.line).toBe(2); expect(h.from).toBe(8)
})
test('tool blocks match decoded values and point at the block', () => {
  const body = "intro\n```tool:jwt-debugger\ninput:\n  token: 'admin''--'\noutput: \"line one\\nsecret two\"\n```\n"
  const r = searchNotes([n('1','x.md', body)], "admin'--")
  expect(r.totalMatches).toBe(1)
  expect(r.groups[0].hits[0].block).toEqual({ from: 6 })
  expect(r.groups[0].hits[0].snippet).toContain("admin'--")
  expect(searchNotes([n('1','x.md', body)], 'secret two').totalMatches).toBe(1)
  expect(searchNotes([n('1','x.md', body)], "''--").totalMatches).toBe(0)
})
test('unreadable tool YAML is searched raw', () => {
  expect(searchNotes([n('1','x.md','```tool:jwt-debugger\ninput: [oops\n```')], 'oops').totalMatches).toBe(1)
})
test('path matches list the note', () => {
  const g = searchNotes([n('1','Acme/SQLi.md','nothing')], 'sqli').groups[0]
  expect(g.pathMatch).toBe(true); expect(g.hits).toEqual([])
})
test('limits: 20 per note, 200 total, exact counts', () => {
  const big = Array.from({ length: 30 }, () => 'hit').join('\n')
  const notes = Array.from({ length: 12 }, (_, i) => n(String(i), `n${String(i).padStart(2,'0')}.md`, big))
  const r = searchNotes(notes, 'hit')
  expect(r.totalMatches).toBe(360); expect(r.totalNotes).toBe(12)
  expect(r.groups[0].hits).toHaveLength(20); expect(r.groups[0].hiddenLines).toBe(10)
  expect(r.shownLines).toBe(200); expect(r.truncated).toBe(true)
})
test('huge lines give a bounded snippet', () => {
  const body = 'x'.repeat(100000) + 'needle' + 'y'.repeat(100000)
  const h = searchNotes([n('1','x.md', body)], 'needle').groups[0].hits[0]
  expect(h.snippet.length).toBeLessThanOrEqual(2 * SNIPPET_RADIUS + 'needle'.length + 2)
})
test('empty or blank query finds nothing; newline cuts the query', () => {
  expect(searchNotes([n('1','x.md','a')], '   ').groups).toEqual([])
  expect(normalizeQuery('  ab\ncd ')).toBe('ab')
})
test('relocate', () => {
  expect(relocate('aa hit', { from: 3, to: 6, text: 'hit', line: 1 })).toEqual({ from: 3, to: 6 })
  expect(relocate('new\naa hit', { from: 3, to: 6, text: 'hit', line: 1 })).toEqual({ from: 7, to: 10 })
  expect(relocate('a\nb\nc', { from: 0, to: 3, text: 'gone', line: 2 })).toEqual({ from: 2, to: 2 })
  expect(relocate('a', { from: 0, to: 3, text: 'gone', line: 9 })).toEqual({ from: 0, to: 0 })
})
```

- [ ] **Step 2: Run, expect failures** — `npx vitest run src/search src/shell/tree.test.js` → fails (module not found).
- [ ] **Step 3: Implement** `treeOrder` (walk `buildTree`'s result depth-first) and `searchNotes` / `normalizeQuery` / `relocate`. Fold case per code point (compare `ch.toLowerCase()` per character, or build a lowered copy plus an index map) so offsets stay on the original string; never build a RegExp from the query. Walk lines once, tracking fences with `openFence`/`closesFence`; for a `tool:` fence whose body `parseBlockBody` reads, search each decoded line (`key: value` lines for `input`, then each `output` line) and report `block.from`, `from`/`to` = the block's opening line range; otherwise search the raw lines. Snippet: `SNIPPET_RADIUS` chars either side of the first match, with `…` where cut.
- [ ] **Step 4: Run, expect pass** — same command → all pass.
- [ ] **Step 5: Commit** — `git add src/search src/shell/tree.js src/shell/tree.test.js && git commit -m "feat(search): exact matcher over vault notes"`

### Task 2: Editor selection and reveal in NotePane

**Files:**
- Modify: `src/editor/NoteEditor.jsx` (apiRef ~138-146)
- Modify: `src/shell/NotePane.jsx`
- Test: `src/editor/NoteEditor.test.jsx`, `src/shell/NotePane.test.jsx`

**Interfaces:**
- Consumes: `relocate` (Task 1).
- Produces:
  - Editor handle gains `selectRange(from: number, to: number)` (clamped to the doc; sets selection, `scrollIntoView: true`, focuses) and `selectedText() -> string` (the main selection's text if it is on one line, else `''`).
  - `NotePane` props `reveal?: { noteId, from, to, text, line, nonce }` and `onRevealed?: (nonce) => void`. When `reveal.noteId === note.id` and its `nonce` has not been applied: switch to Edit mode, wait until `editorApiRef.current` exists, compute `relocate(body, reveal)` against the pane's current body, call `selectRange`, then `onRevealed(nonce)`. Applied once per nonce.

- [ ] **Step 1: Failing tests.** NoteEditor: `selectRange(4, 7)` on `'one two'` → `view.state.selection.main` is `{from:4,to:7}`; `selectRange(0, 999)` clamps; `selectedText()` returns `'two'` for a one-line selection and `''` across a line break. NotePane: (a) rendered in Preview, then `reveal` for this note → Edit button pressed and `selectRange` called with the relocated range (spy on the handle); (b) `reveal` given before the lazy editor resolves → applied after it mounts; (c) note body changed so the text moved to another line → range from `relocate`; (d) same nonce re-rendered → `selectRange` called once; `onRevealed` called with the nonce.
- [ ] **Step 2: Run, expect failures** — `npx vitest run src/editor/NoteEditor.test.jsx src/shell/NotePane.test.jsx`.
- [ ] **Step 3: Implement** the two handle methods and the reveal effect (keep the applied nonce in a ref; retry when the editor handle appears — e.g. an effect depending on an "editor ready" state the editor's `apiRef` assignment sets via a callback, or a short poll on `requestAnimationFrame` capped at a few frames; your choice, no timers left running).
- [ ] **Step 4: Run, expect pass**, then `npm run build` and confirm the NoteEditor chunk is ≤ 122 kB gzip.
- [ ] **Step 5: Commit** — `git commit -m "feat(editor): select a range from outside and reveal search hits"`

### Task 3: Search panel, entry points and docs

**Files:**
- Create: `src/shell/SearchPanel.jsx`, `src/shell/SearchPanel.test.jsx`
- Create: `src/styles/shell/search.css` (imported by SearchPanel)
- Modify: `src/shell/Shell.jsx` (state, key handler ~145-160, left column ~536-550, runCommand ~358, NotePane props), `src/shell/palette.js` (command), `src/styles/shell/tokens.css` (mark tokens), `src/styles/contrast.test.js` (pair), `README.md`
- Test: `src/shell/Shell.test.jsx`, `src/shell/palette.test.js`

**Interfaces:**
- Consumes: `searchNotes`, `normalizeQuery`, `MAX_LINES`, `MAX_PER_NOTE` (Task 1); NotePane `reveal` / `onRevealed`, editor `selectedText()` (Task 2).
- Produces:
  - `SearchPanel({ notes, loading, query, matchCase, onQueryChange, onMatchCaseChange, onOpenHit, onOpenNote, onClose })` (default export, lazy-loaded by Shell). `onOpenHit(noteId, hit)`; `onOpenNote(noteId)`.
  - Palette command `{ id: 'search', label: 'Search notes', group: 'Search', run: { type: 'search' } }`, present only when `hasVault`.
  - Tokens `--mark` and `--mark-ink` (Light and Lamplight values) in `tokens.css`.

Copy (exact): field label "Search notes"; toggle "Match case"; summary "N matches in M notes" (singular "1 match in 1 note"); per-note overflow "and N more in this note"; total cap "Showing the first 200 matches"; no results "No matches"; loading "Loading notes…"; left-column button "Search"; close button "Close search".

- [ ] **Step 1: Failing tests.**
  - SearchPanel: typing updates results after the debounce (fake timers); summary copy; marks rendered as `<mark>`; ArrowDown/ArrowUp move between result rows; Enter on a row calls `onOpenHit(noteId, hit)`; Escape calls `onClose`, and the keydown does not propagate (a window listener sees nothing); `loading` shows "Loading notes…" and no results; overflow and cap copy appear for the Task 1 limits fixture.
  - Shell: Ctrl+Shift+F and Meta+Shift+F open search with focus in the field and the tree hidden; Ctrl+Shift+K still does nothing in Shell (existing palette test stays green); palette "Search notes" opens it; the Search button toggles it; Escape returns focus to the opener and shows the tree; opening a hit opens the note tab and passes `reveal` with that hit; with a one-line editor selection, opening search seeds the query; switching vaults keeps the query and shows "Loading notes…" until the new notes arrive; a hit whose note was then deleted disappears from the results and opening a stale hit (noteId gone) does nothing; narrow layout (`matchMedia` max-width 699px mocked) opens the drawer.
  - palette: "Search notes" present with a vault, absent without.
  - contrast: `--mark-ink` on `--mark` ≥ 4.5:1 in both themes.
- [ ] **Step 2: Run, expect failures** — `npx vitest run src/shell src/styles`.
- [ ] **Step 3: Implement.** Shell holds `search = { open, query, matchCase }` and the reveal `{ …, nonce }`; Ctrl/Cmd+Shift+F gets its own branch in the capture handler before the Shift early return; results are computed in SearchPanel with `useMemo` over `notes` and the debounced query; `mark` uses `--mark` background, `--mark-ink` text and an underline, with `forced-colors: active` → `Mark`/`MarkText` system colours. README: one paragraph on search (entry points, exact matching, tool blocks by their values, open vault only).
- [ ] **Step 4: Run, expect pass** — `npm test`, `npx eslint .`, `npm run build`; record startup gzip (index + preloads + theme-init) ≤ 145 kB, NoteEditor ≤ 122 kB, SearchPanel in its own chunk.
- [ ] **Step 5: Commit** — `git commit -m "feat(shell): search panel, Ctrl+Shift+F and Search notes command"`
