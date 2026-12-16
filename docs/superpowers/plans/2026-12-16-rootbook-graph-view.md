# Graph View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Graph tab that draws the open vault's notes as dots and `[[links]]` as lines, opening around the note you were on, with a Whole vault switch.

**Architecture:** A pure graph model (`src/graph/graphModel.js`) builds nodes and edges from notes with the existing link resolver. A pure, seeded force layout (`src/graph/layout.js`) places them. A lazy `GraphView` draws SVG plus a keyboard list, and the Shell opens it as a new tab kind `graph`.

**Tech Stack:** React 19, Vite, Vitest + jsdom + Testing Library, plain SVG, Vellum tokens. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-16-rootbook-graph-view-design.md`

## Global Constraints

- No new dependency (no d3). The graph code loads only when the tab opens; startup JS stays ≤ 145 kB gzip (now about 126.6).
- Only `[[links]]` count, resolved exactly as Backlinks does (`parseLinks` + `resolveLink` from `src/vault/links.js`). Links inside code and frontmatter already do not count.
- "Around this note" = the focus note and every note within **two** links of it (either direction). Whole vault caps at **1500** notes.
- The layout settles and stops; nothing animates once drawn. Reduced motion needs nothing extra.
- Vellum and Lamplight tokens only; EB Garamond never below 15px (SVG labels in viewBox units are exempt, as for the Flow Map graph); visible in forced-colours mode; keyboard reachable.
- Copy: tab and Library entry "Graph"; palette command "Open graph"; switch labels "Around this note" and "Whole vault".

## Review Focus

1. Empty or link-free vault (0 notes, 1 note, many notes and no links): a message or a row of loose dots, never NaN positions or a crash. Tests in Tasks 1 and 2.
2. The focus note is deleted, renamed, or the vault switches while the Graph tab is open: it falls back to Whole vault and keeps working. Tests in Tasks 2 and 3.
3. The same link written twice, links both ways, a note linking to itself, links to missing notes: one line per pair, no self-loops, no dangling lines; the link count is distinct neighbours. Test in Task 1.
4. Typing in a note that does not change its links must not re-run the layout (dots must not jump while you write in another tab). Test in Task 2.
5. Large vault (3000 notes): Whole vault shows the 1500 most-linked and says so; layout of 1500 nodes finishes in under 1.5 s in the test environment. Tests in Tasks 1 and 2.

---

### Task 1: Graph model and layout

**Files:**
- Create: `src/graph/graphModel.js`, `src/graph/layout.js`
- Test: `src/graph/graphModel.test.js`, `src/graph/layout.test.js`

**Interfaces:**
- Consumes: `parseLinks(body)`, `resolveLink(target, notes)` from `src/vault/links.js`; `titleFromPath(path)` from `src/vault/note.js`.
- Produces:
  - `buildGraph(notes) -> { nodes: [{ id, title, path, degree }], edges: [{ source, target }] }`. Nodes are in `notes` order. Edges are undirected and deduplicated, with `source < target` by string compare. Self-links and unresolved links are dropped. `degree` is the number of distinct neighbours.
  - `neighborhood(graph, focusId, depth = 2) -> Set<string>` holds focusId plus the ids within `depth` hops. It is empty if focusId is not a node.
  - `graphSignature(graph) -> string`: a stable string of node ids plus edges, used to memoise the layout.
  - `capNodes(graph, max = 1500) -> { graph, total, capped: boolean }` keeps the `max` nodes with the highest degree (ties in `notes` order) and the edges between them.
  - `layoutGraph(graph, { width = 1000, height = 700, ticks = 300, seed = 1 }) -> Map<id, { x, y }>`. It is deterministic for the same input and seed. Nodes with degree 0 sit evenly in a row along the bottom edge (y = height − 20). Every position is finite and inside `[0, width] × [0, height]`.

- [ ] **Step 1: Failing tests.**
  - graphModel:
    - `[[B]]` twice in A, `[[A]]` in B, `[[A]]` in A and `[[Missing]]` give exactly one edge A–B. A and B each have degree 1, and an unlinked C has degree 0.
    - `neighborhood` on a chain A–B–C–D from A is {A,B,C}, and with depth 1 it is {A,B}. An unknown id gives an empty set.
    - `graphSignature` is unchanged when a body changes but its links don't, and changes when a link is added.
    - `capNodes` on 3000 nodes keeps 1500, sets `capped: true` and `total: 3000`, and drops edges to removed nodes.
  - layout:
    - Same input twice gives equal maps.
    - 0 nodes gives an empty map.
    - With 1 node, that node is inside the bounds.
    - Isolated nodes all have y = height − 20.
    - With 1500 nodes and 2000 edges, every value is finite and in bounds, and the run takes under 1500 ms.
    - Two linked nodes end closer together than two unlinked non-isolated nodes on average (a sanity check of the spring).
- [ ] **Step 2: Run** `npx vitest run src/graph` → fails (modules missing).
- [ ] **Step 3: Implement.**
  - The layout is a seeded PRNG (mulberry32) for start positions.
  - Each tick applies repulsion between all pairs (use a uniform grid to bucket neighbours when there are more than 300 nodes), a spring force along edges, and a pull towards the centre.
  - Velocity decays over the ticks. Positions are clamped to the bounds after each tick.
- [ ] **Step 4: Run** `npx vitest run src/graph` → pass. Then `npx eslint src/graph`.
- [ ] **Step 5: Commit** `feat(graph): graph model and seeded force layout`.

### Task 2: GraphView

**Files:**
- Create: `src/graph/GraphView.jsx`, `src/styles/shell/graph.css` (imported by GraphView)
- Test: `src/graph/GraphView.test.jsx`; add graph.css to the existing token and contrast checks in `src/styles/vellum.test.js` if those checks list files explicitly

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces: the default export `GraphView({ notes, focusId, onOpenNote })`. `focusId` is a note id or null, and `onOpenNote(noteId)` opens that note.

- [ ] **Step 1: Failing tests.**
  - Open state and mode switch:
    - With a valid focusId it opens on "Around this note" (a radio group named "Graph scope" with "Around this note" and "Whole vault"). The list shows only the neighbourhood's notes.
    - Choosing "Whole vault" lists all notes.
    - With focusId null, or one not among the notes, it starts on Whole vault and "Around this note" is disabled.
  - The list (named "Notes in graph") has one button per note, labelled "<title>, <degree> links". Clicking it, or pressing Enter on it, calls `onOpenNote(id)`. It is sorted by degree, highest first, then by title.
  - The SVG (role img, name "Link graph") has one circle per shown note and one line per shown edge. The focus note's circle has class `is-focus`, and edges touching it have class `is-near`. Clicking a circle calls `onOpenNote`.
  - Empty states:
    - 0 notes shows the text "No notes in this vault yet".
    - Notes with no links at all shows "No links yet. Link notes with [[Note name]] to see them here." and still draws the dots.
  - Over 1500 notes in Whole vault shows "Showing the 1500 most-linked of 3000 notes".
  - Layout memo: `layoutGraph` is spied with `vi.spyOn`. Rerendering with a new notes array where one body changed without changing links does not call it again. Adding a link does.
  - Zoom: the buttons "Zoom in", "Zoom out" and "Reset view" change the SVG `viewBox`, and Reset restores the first one.
- [ ] **Step 2: Run** `npx vitest run src/graph/GraphView.test.jsx` → fails.
- [ ] **Step 3: Implement.**
  - The layout is memoised on `graphSignature` and the scope.
  - Wheel zooms around the cursor and dragging the background pans. The view state is held in a viewBox.
  - Each dot's radius is 4 + 2·√degree, capped at 14. Its label is an SVG `<title>` element for hover, with the visible text drawn only on the focus node and its direct neighbours.
  - Styles:
    - Dots are `--ink-soft` on `--plate`, and lines are `--rule-strong`.
    - The focus dot is filled with `--rubric`, and near lines are `--ink`.
    - In forced colours, use `CanvasText` and `Highlight`.
  - The layout is a two-column grid: the drawing, then the list (stacked under 700px).
- [ ] **Step 4: Run** the GraphView test, `npx vitest run src/styles/vellum.test.js` and `npx eslint src/graph` → all pass.
- [ ] **Step 5: Commit** `feat(graph): GraphView with scope switch, note list, pan and zoom`.

### Task 3: Shell wiring

**Files:**
- Modify: `src/shell/workspace.js`, `src/shell/Shell.jsx`, `src/shell/palette.js`, `README.md` (one paragraph under the search paragraph)
- Test: `src/shell/workspace.test.js`, `src/shell/palette.test.js`, `src/shell/Shell.test.jsx`

**Interfaces:**
- Consumes: the default export `GraphView` from `src/graph/GraphView.jsx`, loaded lazily.
- Produces:
  - The tab kind `{ kind: 'graph', focusId: string | null }`, with `tabKey` = `'graph'` (a single Graph tab).
  - The palette run type `{ type: 'graph' }`.

- [ ] **Step 1: Failing tests.**
  - workspace:
    - A graph tab is valid with a string or null focusId, and invalid with a number.
    - `open` on an existing graph tab replaces its focusId and activates it.
    - `setVault` keeps the graph tab and sets its focusId to null.
    - `pruneNotes` sets focusId to null when that note is gone.
  - palette: "Open graph" (id `action:graph`, group `Navigate`) appears only when `hasVault`.
  - Shell:
    - The Library has a "Graph" button before "Tools", and clicking it with a note active opens a tab titled "Graph" that shows "Around this note".
    - Ctrl+K → "Open graph" does the same.
    - Clicking a note in the graph list opens that note's tab.
    - Without a vault, the Graph button is disabled.
- [ ] **Step 2: Run** those three test files → the new tests fail.
- [ ] **Step 3: Implement.**
  - Lazy `GraphView` with a Suspense fallback "Loading graph…", shown when `activeTab.kind === 'graph'`. Pass `notes`, `focusId`, and `onOpenNote = openNote`.
  - The `focusId` on open is the active tab's `noteId` when the active tab is a note, otherwise null.
  - The tab title is "Graph".
  - The Library button sits outside the `LIBRARY.map`, keeps the same classes, and gets `is-active` when the graph tab is active.
- [ ] **Step 4: Run** `npm test`, `npx eslint .` and `npm run build`. All must pass. Confirm in the build output that the graph code is its own chunk and the startup entry is ≤ 145 kB gzip.
- [ ] **Step 5: Commit** `feat(graph): Graph tab, Library entry and palette command`.
