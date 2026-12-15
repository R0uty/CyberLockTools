# Rootbook search

Status: draft for the user's approval, 2026-12-15.
Builds on: ADR-0001 phase 2 ("search"), the Vellum and Lamplight specs, phase 2a links.

## Intent

During an engagement a tester looks things up all day: a host (`10.0.0.5`), a hash, a parameter, a payload (`admin'--`), a CVE, a client's username. Today Rootbook can only open notes by name (palette) or by browsing the tree. Search finds every place a string appears in the vault and opens the note at that spot.

## Goals

1. Find an exact string anywhere in the open vault: note text, header fields (`severity: high`), tool-block input and output, code blocks.
2. See each hit in context (its line, the match marked) and jump straight to it in the note.
3. Instant on a working vault (thousands of notes), with no loading step.

## Non-goals

- Searching all vaults at once. Search covers the open vault.
- Ranking, fuzzy matching, stemming, synonyms.
- Regular expressions (possible later; see calls).
- Search-and-replace.
- Moving storage to SQLite. That waits for phase 3 sync, which decides what storage must look like.

## Anti-goals

- **Leaking:** search runs in the browser on notes already in memory; nothing leaves it, no index is written anywhere.
- **Mangling exact strings:** dots, quotes, slashes, brackets, colons and Unicode are matched as typed. Searching `admin'--` finds `admin'--`, never `admin`, including inside tool blocks (see call 8).
- **Stale results:** results reflect notes as they are now, including unsaved edits once they reach the vault.
- **Startup bloat:** startup JS stays ≤ 145 kB gzip (now about 126); the search panel code may load on first use.

## Constraints

- Notes come from `useVault` (`notes: [{ id, path, body, … }]`, the open vault's notes with full bodies). No new store method.
- No new dependency.
- Vellum and Lamplight tokens, the 15px type floor for Garamond, keyboard reachable, works in the narrow (drawer) layout.
- CSP unchanged.

## Approaches

1. **Exact search over the open vault's notes in memory (chosen by the user).** No library, no migration, exact matching. Costs: one vault at a time; results in note order, not ranked.
2. **SQLite-WASM with FTS5 now.** Ranking and cross-vault search, but migrates every vault, adds a few hundred kB on first use, and its tokenizer splits IPs, hashes and payloads. Phase 3 may want storage shaped differently. Rejected for now.
3. **A small in-memory search library (MiniSearch).** Fuzzy and ranked, about 7 kB, but fuzzy matching fights exact payloads. Rejected.

## How it behaves

- **Opening search:** Ctrl+Shift+F (Cmd+Shift+F on Mac), a palette command "Search notes", and a Search button in the left column. Search replaces the Notes tree in the left column while it is open; Escape or a close button returns to the tree. In the narrow layout it opens in the drawer. Opening search puts focus in its field; if text is selected in the editor, that text is the starting query.
- **Matching:** plain substring match, case-insensitive by default, with a "Match case" toggle. Leading and trailing spaces in the query are ignored; inner spaces are matched as typed. The note path counts too (a query matching the file name lists the note even with no body hit). An empty query shows nothing.
- **Results:** grouped by note (title and folder, hit count), notes in tree order. Under each note, one row per matching line: the line's text, trimmed around the match, with every match on it marked. Header fields show as the line they are on. A summary line: "N matches in M notes". Results update as you type (debounced) and when notes change.
- **Limits:** at most 200 matching lines are shown in total and 20 per note, with "and N more in this note" / "Showing the first 200 matches"; the counts stay exact.
- **Opening a hit:** click or Enter on a row opens the note (in the editor, switching from Preview if needed), selects the match and scrolls it into view. Clicking a note heading opens the note at the top. Arrow keys move through rows.
- **Theme:** the match mark uses a theme token readable in Light and Lamplight, not colour alone (also bold/underline), and stays visible in forced-colours mode.

## Calls made while writing this up (the user can overturn any)

1. Case-insensitive by default, with a Match case toggle. No regex and no whole-word toggle in this step.
2. Search lives in the left column in place of the tree, not in a tab, so results stay next to the note you open.
3. Header fields (frontmatter) are searched as the raw text they are stored as (tool blocks: see call 8).
4. Path matches count as hits on the note.
5. 200 / 20 display limits; counts stay exact.
6. Ctrl/Cmd+Shift+F, palette "Search notes", and a left-column button are the entry points.
7. The query is kept while the session lasts (switching notes keeps the results) but not saved across reloads. It lives in Shell state; on a vault switch the query stays and the results are rerun on the new vault's notes, showing nothing while that vault's notes are loading.
8. **Tool blocks are searched by what they say, not how they are stored.** Tool blocks are stored as YAML (`src/blocks/blockFormat.js` `serializeBlock`), which quotes and escapes values (`admin'--` is stored as `'admin''--'`). Inside a `tool:` fence, search matches the decoded input and output values (`parseBlockBody`), so `admin'--` is found. A hit inside a tool block shows the decoded line and opens the note at that block (the editor shows the block as a card, so there is no single character range to select). A block whose YAML cannot be read is searched as raw text. Everywhere else, the note text is searched as stored.
9. **What is searched is the vault's saved notes** (`vault.notes`), which follow the editor within the autosave delay (about half a second). Unsaved drafts from a failed save are not searched. When a hit is opened and the note has changed since, the editor looks for the same text on or near that line; if it is gone, the note opens at the line (or the top).
10. **Matches stay on one line.** The query is one line (newlines are not accepted); `\r\n` line endings are treated as `\n` when counting lines and offsets.
11. **Hidden markup:** selecting a match reveals any live-preview markup around it, as moving the cursor there already does.
12. **Keys and focus:** Escape in the search field (or on a result) closes search, brings back the tree and returns focus to whatever opened search; it is handled by search alone and does not reach the palette or other forms. The left-column Search button toggles search. Ctrl/Cmd+Shift+F gets its own handler; Ctrl+Shift+K and other editor shortcuts are untouched. Opening search from the editor with text selected (on one line) uses that text as the query.
13. **"Tree order"** means the order the file tree shows (folders first, then names, as `src/shell/tree.js` sorts them).

## Left to the builder

- Debounce time, snippet length around the match, exact layout of rows.
- How the editor is told to select a range and to report its selected text. Today `NoteEditor`'s handle has only `insertText` and `focus`, and the editor is lazy and keyed by note, so the target has to be held until the editor mounts (and Preview switched to Edit when the note is already open in Preview). The editor chunk must stay ≤ 122 kB gzip.
- Whether the matcher lives in `src/vault/` or `src/search/` (pure function, tested on its own).
