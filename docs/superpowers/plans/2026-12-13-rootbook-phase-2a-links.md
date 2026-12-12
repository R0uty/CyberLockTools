# Rootbook phase 2a: links and backlinks

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Typing `[[Note name]]` in a note links to that note, and the side pane lists the notes that link to the open note.

**Architecture:** A pure module, `src/vault/links.js`, parses `[[...]]` links, resolves them to notes, builds a backlink index and rewrites links on rename. The preview, the editor, the side pane and the shell all use it. Task 1 first moves `marked` out of the startup bundle, so the new code fits the budget.

**Tech Stack:** React 19, Vite 8, Vitest 3 (jsdom), CodeMirror 6, `@codemirror/autocomplete` (already installed as a dependency of `@codemirror/lang-markdown`).

**Spec:** None. The user skipped the design questions ("just dive in"), so the controller's calls below are the spec.

- **Syntax:** `[[target]]`, `[[target|alias]]`, `[[target#heading]]` and `[[target#heading|alias]]`. The heading is kept in the text but ignored when resolving. `![[x]]` (an embed) is not a link. Links inside fenced code (tool blocks included), inline code and frontmatter are not links.
- **Resolution:** case-insensitive. A target containing `/` must match a note's path without `.md`. A bare name matches a note's file name. If several notes share that name, the shortest path wins, with ties broken by `localeCompare`.
- **Opening:** clicking a link opens its note in a tab. Clicking a link with no matching note creates that note, then opens it.
- **Editor:** a link shows as link text with its brackets hidden unless the cursor is on that line. A plain click opens it. Typing `[[` offers note names to complete.
- **Preview:** links render as clickable links. Links with no matching note get a "missing" style.
- **Backlinks:** a "Backlinks" section in the side pane, below the Outline. It lists each note that links to the open note, with the line that holds the link. Clicking an entry opens that note. Backlinks come from saved note bodies, so they can lag behind typing by one autosave.
- **Rename:** renaming a note rewrites links to it in every other note. The open note's own links to itself are left unchanged.
- **Non-goals:** the graph view, embeds, scrolling to a heading, links to tools, and an "unlinked mentions" list.

## Global Constraints

- **Dependencies:** add only `"@codemirror/autocomplete": "^6.20.4"` to `package.json` `dependencies`. It is already in `node_modules`, so this is not a new download. Add nothing else.
- **Bundle budgets** (sizes as `npm run build` reports them, gzip):
  - **Startup:** the entry chunk `index-*.js` plus `rolldown-runtime-*.js` stays at or below 145 kB.
  - **Editor:** the `NoteEditor-*.js` chunk stays at or below 110 kB.
  - **Placement:** `marked` must not be in the entry chunk after Task 1. `@codemirror/autocomplete` must not be in the editor chunk; it is loaded with a dynamic import.
- **No HTML injection:** link text from a note never reaches `innerHTML` as markup. Build preview link elements with `document.createElement` and `textContent`.
- **Copy:** use these exact strings:
  - the section heading `Backlinks`;
  - the empty state `No backlinks`;
  - the rename-failure alert `Renamed, but links in {n} notes could not be updated` (`{n}` is a number);
  - the create-failure alert `Could not create note: {message}`.
- **Checks:** `npm test`, `npm run lint` and `npm run build` pass at the end of every task.

## Review Focus

1. **A link inside a code block or a tool block's YAML** is not a link anywhere: not in the preview, the editor, backlinks or rename (Tasks 2–4, 7).
2. **Two notes with the same name in different folders** resolve to the same note every time, and a rename writes the folder form of the link when the bare name would be ambiguous (Tasks 2 and 7).
3. **Link text with HTML or script in it**, such as `[[<img src=x onerror=alert(1)>]]`, renders as plain text in the preview (Task 3).
4. **A link to a deleted note** shows as missing. Clicking it creates a new, empty note and does not crash (Tasks 3 and 6).
5. **A rename where saving another note fails** still completes. The other notes keep their old links, and the alert names how many failed (Task 7).

---

### Task 1: Move the preview renderer out of the startup bundle

**Files:**
- Modify: `src/shell/NotePane.jsx`
- Test: `src/shell/NotePane.test.jsx`

**Interfaces:**
- Produces: `NotePane` loads `./previewHtml.js` with `import()` the first time Preview mode is shown, and caches the module.

- [ ] **Step 1:** Change the existing preview tests in `NotePane.test.jsx` to wait for the rendered HTML (`findBy…`). Add `it('shows Loading preview… until the renderer loads')`, which asserts the text `Loading preview…` right after you click Preview.
- [ ] **Step 2:** Run `npx vitest run src/shell/NotePane.test.jsx`. The new test should fail.
- [ ] **Step 3:** In `NotePane`, replace the static import with a module-level `loadPreview = () => import('./previewHtml.js')`. Keep the loaded `renderPreview` in state. Until it arrives, show `<p className="rb-note__loading">Loading preview…</p>`. If the load fails, show `Preview could not be loaded`.
- [ ] **Step 4:** `npm test`, `npm run lint` and `npm run build` should all pass. Record the new entry-chunk size in your report, and confirm that `grep -l marked dist/assets/index-*.js` finds nothing.
- [ ] **Step 5:** Commit: `perf(shell): load the Markdown preview on demand`.

### Task 2: The links module

**Files:**
- Create: `src/vault/links.js`
- Test: `src/vault/links.test.js`

**Interfaces:**
- Consumes: `titleFromPath` and `parseFrontmatter` from `src/vault/note.js`.
- Produces:
  - `WIKILINK: RegExp`: global, matching `[[target#heading|alias]]`. Group 1 is the target, group 2 the heading (without `#`), group 3 the alias (without `|`). Pattern: `/(?<!!)\[\[([^\[\]\n|#]+)(?:#([^\[\]\n|]*))?(?:\|([^\[\]\n]*))?\]\]/g`.
  - `parseLinks(body: string) → Array<{ target, heading, alias, from, to, line }>`:
    - `from` and `to` are offsets into `body`;
    - `line` is the trimmed source line, cut to 120 characters with a trailing `…`;
    - frontmatter, fenced blocks (``` and ~~~) and inline code spans are skipped.
  - `resolveLink(target: string, notes: Note[]) → Note | null`, following the spec's resolution rules:
    - trim the target;
    - turn `\` into `/`;
    - strip a leading `/` and a trailing `.md` (case-insensitive);
    - an empty target gives `null`.
  - `linkNameFor(note: Note, notes: Note[]) → string`: the note's file name if no other note in `notes` has the same name (case-insensitive), otherwise its path without `.md`.
  - `buildBacklinks(notes: Note[]) → Map<noteId, Array<{ sourceId, line }>>`:
    - a note's links to itself are excluded;
    - entries are in `notes` order;
    - a source with several links to the same target gives one entry per link.
  - `renameLinks(body: string, renamed: Note, before: Note[], after: Note[]) → string`:
    - it rewrites each link that resolves to `renamed` among `before`;
    - the new target is `linkNameFor(renamedAfter, after)`;
    - any `#heading` and `|alias` are kept;
    - text outside links is untouched, and the body is returned unchanged if no link matches.

- [ ] **Step 1:** Write `links.test.js` with these cases, using `createNote` from `note.js` for fixtures:
  - `parseLinks('see [[Recon]] and [[web/Login#Auth|login]]')` returns targets `['Recon', 'web/Login']`, the heading `Auth` and the alias `login`.
  - `parseLinks` ignores links in a ```` ```tool:base64 ```` fence, in a `~~~` fence, in `` `[[x]]` `` and in frontmatter.
  - `parseLinks('![[img]]')` returns `[]`.
  - `parseLinks` returns `[]` for `[[]]`, `[[ ]]` and `[[a\nb]]`.
  - The `line` of a 300-character line is 121 characters long and ends with `…`.
  - `resolveLink('recon', notes)` finds `Recon.md`. `resolveLink('Recon.md')` and `resolveLink('/Recon')` find it too.
  - With `a/Login.md` and `b/c/Login.md`, `resolveLink('Login')` returns `a/Login.md`, and `resolveLink('b/c/login')` returns the other note.
  - `resolveLink('nope', notes)` returns `null`.
  - `linkNameFor` returns `'Login'` when the name is unique, and `'b/c/Login'` when another `Login.md` exists.
  - `buildBacklinks`: if A links to B twice and to itself once, B gets two entries, A gets none, and each entry's `line` is the source line.
  - `renameLinks`:
    - after renaming `Recon.md` to `Scope.md`, `[[Recon#Ports|p]] [[Other]]` becomes `[[Scope#Ports|p]] [[Other]]`;
    - a `[[Recon]]` inside a code fence is unchanged;
    - renaming to a name another note already has writes the folder form.
- [ ] **Step 2:** Run `npx vitest run src/vault/links.test.js`. The tests should fail because the module is missing.
- [ ] **Step 3:** Implement `links.js`. Find the code ranges with one line scan, tracking the fence marker the same way `outlineOf` in `SidePane.jsx` does, plus a backtick-run scan for inline code. Then drop `WIKILINK` matches that overlap a code range. Offsets must account for stripped frontmatter.
- [ ] **Step 4:** Run the file again; it should pass. Then run `npm test` and `npm run lint`.
- [ ] **Step 5:** Commit: `feat(vault): parse, resolve and rename [[links]]`.

### Task 3: Links in the preview, opening and creating notes

**Files:**
- Modify:
  - `src/shell/previewHtml.js`
  - `src/shell/NotePane.jsx`
  - `src/shell/useVault.js`
  - `src/shell/Shell.jsx`
  - `src/styles/shell/shell.css`
- Test:
  - `src/shell/previewHtml.test.js`
  - `src/shell/NotePane.test.jsx`
  - `src/shell/Shell.test.jsx`
  - `src/shell/useVault.test.jsx`

**Interfaces:**
- Consumes: `WIKILINK` and `resolveLink` (Task 2).
- Produces:
  - `renderPreview(body, { resolve } = {})`: `resolve(target) → boolean` reports whether a target exists. Without `resolve`, every link is treated as existing.
  - The output contains `<a class="rb-wikilink" data-link="{target}" role="link" tabindex="0">`, plus `rb-wikilink--missing` when `resolve` returns false. The element has no `href`.
  - The text shown is the alias, or else the raw text between the brackets.
  - `NotePane` props: `onOpenLink(target: string)` and `linkExists(target) → boolean`.
  - `useVault()` returns `createNoteAt(path: string) → Promise<Note>`. It throws `PATH_TAKEN` the way `putNote` does.
  - `Shell` has `openLink(target)`, which it passes to `NotePane` and later to `SidePane` and the editor.

- [ ] **Step 1:** Write the failing tests.
  - `previewHtml.test.js`:
    - `[[Recon|r]]` renders `a.rb-wikilink[data-link="Recon"]` with text `r` and no `href`;
    - `resolve: () => false` adds `rb-wikilink--missing`;
    - a link inside a code block stays literal text;
    - `[[<img src=x onerror=alert(1)>]]` produces no `img` element.
  - `NotePane.test.jsx`: clicking a preview link, or pressing Enter on it, calls `onOpenLink('Recon')`.
  - `useVault.test.jsx`: `createNoteAt('web/Login.md')` stores a note at that path and refreshes the list.
  - `Shell.test.jsx`:
    - clicking a preview link to an existing note opens its tab;
    - clicking one to a missing note `Ghost` creates `Ghost.md` and opens it;
    - a store that rejects shows the `Could not create note: {message}` alert.
- [ ] **Step 2:** Run those files; the new tests should fail.
- [ ] **Step 3:** Implement each piece.
  - **`renderPreview`:**
    - after `lockDown`, walk the text nodes of the body with a `TreeWalker`, skipping any inside `code`, `pre` or `a`;
    - split each node on `WIKILINK`, using a fresh regex per node;
    - build the anchors with `createElement` and `textContent`.
  - **`NotePane`:** use one delegated `onClick` and `onKeyDown` (Enter) handler on the preview `div`. It finds `closest('.rb-wikilink')` and calls `onOpenLink(dataset.link)`.
  - **`Shell.openLink(target)`:**
    - resolve the target against `notes`;
    - if a note matches, open it;
    - otherwise call `createNoteAt(path)`, where `path` is the target split on `/` with each segment passed through `sanitizeFileName` and joined back with `.md` added, then open the new note;
    - on `PATH_TAKEN`, refresh, resolve again and open the match;
    - show any other error as the alert.
  - **CSS:** `.rb-wikilink` uses `var(--blue)` with an underline and a pointer cursor. `.rb-wikilink--missing` is dashed-underlined at 70% opacity.
- [ ] **Step 4:** `npm test`, `npm run lint` and `npm run build` should pass.
- [ ] **Step 5:** Commit: `feat(shell): clickable [[links]] in the preview; missing links create the note`.

### Task 4: Links in the editor

**Files:**
- Create: `src/editor/wikiLinks.js`
- Modify:
  - `src/editor/NoteEditor.jsx`
  - `src/shell/NotePane.jsx`
- Test:
  - `src/editor/wikiLinks.test.js`
  - `src/editor/NoteEditor.test.jsx`

**Interfaces:**
- Consumes: `WIKILINK` (Task 2), and `NotePane`'s `onOpenLink` (Task 3).
- Produces:
  - `wikiLinkRanges(state, ranges?) → Array<{ from, to, kind: 'hide' | 'wikilink', target? }>`. It skips `FencedCode`, `InlineCode` and `CodeBlock` nodes in the syntax tree. On lines without the cursor it hides `[[`, `]]`, and the `target#heading|` part when an alias is present.
  - `wikiLinks(onOpen: (target) => void) → Extension`: a ViewPlugin with the decorations, plus a `mousedown` handler. A primary-button click with no modifier on a `.rb-md-wikilink` element calls `onOpen(target)` and returns `true`.
  - `NoteEditor` prop `onOpenLink`, read through a ref like `onOpenTool`.

- [ ] **Step 1:** Write `wikiLinks.test.js` in the style of `livePreview.test.js`, using `editorTestUtils.js`:
  - on an inactive line, `[[Recon]]` gives two hide ranges and one `wikilink` range over `Recon`, with `target: 'Recon'`;
  - with the cursor on that line, there are no hide ranges;
  - `[[Recon|r]]` hides everything except `r`;
  - a link inside a fenced block or inline code gives no ranges.
  
  In `NoteEditor.test.jsx`, a mousedown on the rendered link calls `onOpenLink('Recon')`.
- [ ] **Step 2:** Run them; they should fail.
- [ ] **Step 3:** Implement `wikiLinks.js`, rebuilding on the same triggers as `needsRebuild` in `livePreview.js`. Add `.rb-md-wikilink` to the editor theme (same blue and underline as the preview), and add `wikiLinks(...)` to the editor's extensions. Pass `onOpenLink` from `NotePane` to `NoteEditor`.
- [ ] **Step 4:** `npm test`, `npm run lint` and `npm run build` should pass. Record the editor chunk size; it must stay at or below 110 kB.
- [ ] **Step 5:** Commit: `feat(editor): render and open [[links]] in the editor`.

### Task 5: Complete note names after `[[`

**Files:**
- Create: `src/editor/linkCompletion.js`
- Modify:
  - `src/editor/NoteEditor.jsx`
  - `src/shell/NotePane.jsx`
  - `src/shell/Shell.jsx`
  - `package.json`
- Test:
  - `src/editor/linkCompletion.test.js`
  - `src/editor/NoteEditor.test.jsx`

**Interfaces:**
- Consumes: `linkNameFor` (Task 2).
- Produces:
  - `linkCompletionSource(getNotes: () => Note[]) → CompletionSource`. It is active only when the text before the cursor on that line matches `/\[\[([^\[\]\n|#]*)$/`. It offers each note's `linkNameFor` name as the label, with `detail` set to the folder when the note is in one. `from` is right after `[[`. Applying an option inserts the label plus `]]`, unless `]]` already follows the cursor.
  - `NoteEditor` prop `linkNotes: Note[]`, read through a ref.
  - `@codemirror/autocomplete` is loaded with `import()` after the editor mounts, and installed through a `Compartment` as `autocompletion({ override: [linkCompletionSource(...)] })`.

- [ ] **Step 1:** Write `linkCompletion.test.js`, calling the source with a `CompletionContext` from `@codemirror/autocomplete`:
  - after `see [[Re`, it returns `from` equal to the offset after `[[`, with options that include `Recon`;
  - with no `[[` before the cursor, it returns `null`;
  - after `[[a]] b`, it returns `null`;
  - two `Login.md` notes give the labels `a/Login` and `b/c/Login`.
  
  In `NoteEditor.test.jsx`, the completion compartment is filled once the dynamic import resolves.
- [ ] **Step 2:** Run them; they should fail.
- [ ] **Step 3:** Implement the source. Add the dependency line to `package.json` and run `npm install` so the lockfile records it. Pass `notes` from `Shell` through `NotePane` (prop `linkNotes`) to `NoteEditor`.
- [ ] **Step 4:** `npm test`, `npm run lint` and `npm run build` should pass. Confirm that `cm-tooltip-autocomplete` does not appear in `NoteEditor-*.js`, and that the editor chunk is at or below 110 kB.
- [ ] **Step 5:** Commit: `feat(editor): complete note names after [[`.

### Task 6: Backlinks in the side pane

**Files:**
- Modify:
  - `src/shell/SidePane.jsx`
  - `src/shell/Shell.jsx`
  - `src/styles/shell/shell.css`
- Test:
  - `src/shell/SidePane.test.jsx` (create it if it doesn't exist)
  - `src/shell/Shell.test.jsx`

**Interfaces:**
- Consumes: `buildBacklinks` (Task 2), and `openLink` or `openNote` in `Shell`.
- Produces: `SidePane({ note, notes, onOpenNote(noteId) })`. The index is memoized on `notes`.

- [ ] **Step 1:** Write the failing tests.
  - A `Backlinks` heading appears.
  - With no links, the section shows `No backlinks`.
  - Two notes linking to the open note give two buttons, each labelled with the source note's title (`titleFromPath`) and showing its `line`. Clicking one calls `onOpenNote(sourceId)`.
  - A link inside a code block in another note is not listed.
  - In `Shell.test.jsx`, clicking a backlink opens the source note's tab.
- [ ] **Step 2:** Run them; they should fail.
- [ ] **Step 3:** Implement the section below the Outline. Each entry is a `<button>` containing the title in bold, with the line below it in a muted, smaller style.
- [ ] **Step 4:** `npm test`, `npm run lint` and `npm run build` should pass, with the startup chunk at or below 145 kB.
- [ ] **Step 5:** Commit: `feat(shell): backlinks in the side pane`.

### Task 7: Renaming a note updates links to it

**Files:**
- Modify:
  - `src/shell/Shell.jsx`
  - `src/shell/useVault.js`
- Test:
  - `src/shell/useVault.test.jsx`
  - `src/shell/Shell.test.jsx`

**Interfaces:**
- Consumes: `renameLinks` (Task 2).
- Produces:
  - `useVault().renameNote(note, path)` resolves to `{ saved, failed }`, where `failed` is the number of other notes whose link update was rejected. Update `NotePane`'s caller in `Shell`, which today uses `vault.renameNote` directly, so that `NotePane` still receives the renamed note.
  - Steps inside `renameNote`:
    - take `before` from `store.listNotes`;
    - `putNote` the renamed note, and stop here if that fails;
    - build `after` by replacing the renamed note in `before`;
    - for every other note whose `renameLinks` result differs, `putNote` the new body with `Promise.allSettled`;
    - refresh once.
- [ ] **Step 1:** Write the failing tests.
  - `useVault.test.jsx`:
    - renaming `Recon.md` to `Scope.md` rewrites `[[Recon]]` in two other notes and leaves a fenced `[[Recon]]` alone;
    - the renamed note's own body is not changed by link rewriting;
    - if one note's `putNote` rejects, the rename still resolves, with `failed: 1`;
    - a rejected rename (`PATH_TAKEN`) changes no other note.
  - `Shell.test.jsx`: a partial failure shows `Renamed, but links in 1 notes could not be updated`.
- [ ] **Step 2:** Run them; they should fail.
- [ ] **Step 3:** Implement the change. Skip a note whose id is in Shell's `drafts` map: its saved body is about to be replaced by the draft, so rewriting it would be lost. Pass the skip set into `renameNote` as an optional third argument, `skipIds: Set<string>`.
- [ ] **Step 4:** `npm test`, `npm run lint` and `npm run build` should pass.
- [ ] **Step 5:** Update the docs, then commit: `feat(vault): renaming a note updates links to it`.
  - In `README.md`, add one paragraph under the tool-blocks paragraph about `[[links]]` and backlinks.
  - In `docs/adr/0001-workbook-redesign.md`, change action item 5 to say that phase 2a (links and backlinks) is done.
