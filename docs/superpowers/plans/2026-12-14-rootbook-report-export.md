# Report Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a client pentest report (PDF through print, plus a Markdown download) from one engagement folder's engagement note and finding notes.

**Architecture:** A pure engagement model (`src/vault/engagement.js`) reads `type: engagement` / `type: finding` notes and their fields. A pure builder (`src/report/buildReport.js`) turns an engagement into one Markdown string plus warnings. A lazy-loaded Report tab renders that same string with `renderPreview`, offers "Print / Save as PDF" and "Download Markdown", and carries its own print stylesheet. Palette commands and left-column buttons create engagements and findings and open reports.

**Tech Stack:** React 19, Vite 8, Vitest 3 (jsdom), marked (already a dependency, via `src/shell/previewHtml.js`), js-yaml (already, via `src/vault/note.js`).

**Spec:** `docs/superpowers/specs/2026-12-14-rootbook-report-export-design.md` (approved). Its "Builder questions, settled" calls 9–18 are binding.

## Global Constraints

- No new dependencies; no CSP change; downloads via `URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }))` and an `<a download>`, URL revoked after click.
- Startup JS ≤ 145 kB gzip; NoteEditor ≤ 122 kB gzip. The builder and Report tab are reached only through `React.lazy` / dynamic `import()`.
- Colours only through tokens in `src/styles/shell/tokens.css` (vellum.test.js raw-colour guard), except inside `@media print` in `src/styles/pages/Report.css`, which may use `#000`/`#fff` only — add that file's print block to the guard's `ALLOW` with a reason.
- Severity values, in order: `critical`, `high`, `medium`, `low`, `info`; labels "Critical", "High", "Medium", "Low", "Info"; aliases `informational`→`info`. Status values: `open`, `fixed`, `accepted`, `false-positive`; aliases `false positive`→`false-positive`, `accepted risk`→`accepted`; labels "Open", "Fixed", "Accepted", "False positive". Matching is case-insensitive and trimmed.
- Engagement fields: `client`, `title`, `tester`, `start`, `end`, `version`, `scope` (list). Engagement sections used: "Executive summary" (alias "Summary"), "Scope and approach", "Out of scope".
- Finding fields: `severity`, `status`, `affected` (string or list), `cvss` (number 0.0–10.0, or a vector string). Finding sections, in report order: "Description", "Impact", "Steps to reproduce" (aliases "Reproduction", "Steps"), "Evidence", "Recommendation" (aliases "Remediation", "Recommendations"), "References" (alias "Reference").
- Copy: cover line "Confidential"; tab title `Report: <client>`; buttons "Print / Save as PDF", "Download Markdown"; palette group "Engagement" with commands "New engagement", "New finding", "Open report"; deleted engagement message "This engagement no longer exists"; omitted line "N findings marked false positive are not included" (singular "1 finding marked false positive is not included").
- Markdown filename: `sanitizeFileName(\`${client} - ${title} - ${YYYY-MM-DD}\`) + '.md'`.
- Dates shown as "14 December 2026" (en-GB long, UTC); report date = the day the report is built.
- The printed report is plain black on white with `color-scheme: light`, whatever the app theme.

## Review Focus

1. **A finding with broken frontmatter** (invalid YAML, or `severity: urgent`): expected it still appears, under "Unrated", with a warning naming the note; no crash. Pinned in Task 2.
2. **A tester's private `## Notes` section in a finding or extra sections in the engagement note:** expected never in the report Markdown, and named in the warnings. Pinned in Task 2.
3. **A link to a false-positive finding or to a note in another engagement:** expected plain text, never "F-?" or a dangling ID. Pinned in Task 2.
4. **No Rootbook-only syntax left in the download** (`tool:` fences, `[[`): expected none, for a vault with every link form and several tool blocks. Pinned in Task 2.
5. **Printing while in Lamplight:** expected black on white; the print stylesheet forces it. Pinned in Task 3 by a CSS test on `Report.css`.

---

### Task 1: Engagement model and templates

**Files:**
- Create: `src/vault/engagement.js`, `src/vault/engagement.test.js`

**Interfaces:**
- Consumes: `parseFrontmatter`, `serializeFrontmatter`, `sanitizeFileName` from `src/vault/note.js`. Notes are `{ id, path, body }`.
- Produces:
  - `SEVERITIES` (array of the five values in order), `SEVERITY_LABELS`, `STATUS_LABELS`
  - `normalizeSeverity(value) -> 'critical'|'high'|'medium'|'low'|'info'|null`
  - `normalizeStatus(value) -> 'open'|'fixed'|'accepted'|'false-positive'` (missing or unknown → `'open'`)
  - `parseCvss(value) -> { score: number|null, text: string|null, valid: boolean }` (number in range → score; vector string `/^CVSS:3\.[01]\//` or `/^AV:/` → text only, valid; anything else → text, not valid)
  - `formatDate(value) -> string` (Date or `YYYY-MM-DD` → "14 December 2026"; else `String(value)`)
  - `noteType(note) -> 'engagement'|'finding'|null` (from frontmatter `type`, case-insensitive)
  - `findEngagements(notes) -> Array<{ note, folder, data }>` where `folder` is the note's folder path (`''` for root is not allowed: an engagement note at the vault root is ignored); one per folder, the first by path when two (the other reported by `engagementProblems`)
  - `engagementProblems(notes) -> Array<{ folder, noteIds }>` (folders with more than one engagement note)
  - `engagementFor(noteId, notes) -> { note, folder, data } | null` (nearest engagement folder at or above the note's folder)
  - `findingsFor(engagement, notes) -> Array<{ note, data, error }>` (`type: finding` notes under `engagement.folder`, excluding those whose nearest engagement is a deeper one; `error` is the frontmatter parse error or null)
  - `engagementFolderName(client, date) -> string` (`sanitizeFileName(client)` falling back to "Engagement" when the sanitised name is `'Untitled'` or empty, then ` YYYY-MM`)
  - `engagementTemplate({ client, title = 'Penetration test', tester = '', date }) -> string` (frontmatter with all engagement fields, `start` = date, `end` empty, `version: '1.0'`, `scope: []`; body `## Executive summary`, `## Scope and approach`, `## Out of scope`, `## Notes` with a one-line hint that Notes never goes into the report)
  - `findingTemplate() -> string` (frontmatter `type: finding`, `severity: medium`, `status: open`, `affected: ''`, `cvss: ''`; body has the six finding sections, empty)

- [ ] **Step 1: Write the failing tests** in `engagement.test.js`:
  - `normalizeSeverity`: `'High'`→`'high'`, `' informational '`→`'info'`, `'urgent'`→`null`, `undefined`→`null`.
  - `normalizeStatus`: `'False Positive'`→`'false-positive'`, `'accepted risk'`→`'accepted'`, `'weird'`→`'open'`.
  - `parseCvss`: `9.8`→`{score:9.8,text:'9.8',valid:true}`; `'7.5'`→score 7.5; `11`→`{score:null,text:'11',valid:false}`; `'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H'`→score null, valid true; `''`/`undefined`→`{score:null,text:null,valid:true}`.
  - `formatDate('2026-12-14')` → `'14 December 2026'`; `formatDate('soon')` → `'soon'`.
  - Engagement discovery over a fixture vault: `Acme 2026-12/Engagement.md` (engagement), `Acme 2026-12/Findings/SQLi.md` (finding), `Acme 2026-12/Sub/Engagement.md` (engagement), `Acme 2026-12/Sub/XSS.md` (finding), `Loose.md` (finding at root), `Root.md` (engagement at root): `findEngagements` returns the two folders; `findingsFor(acme)` returns only SQLi; `findingsFor(sub)` returns only XSS; `engagementFor(XSS.id)` is Sub; `engagementFor(Loose.id)` is null.
  - Two engagement notes in one folder: `findEngagements` keeps the first by path; `engagementProblems` lists the folder with both ids.
  - A finding with invalid YAML frontmatter is returned by `findingsFor` with a non-null `error`.
  - `engagementFolderName('Acme/Corp', new Date('2026-12-14'))` → `'Acme-Corp 2026-12'`; `engagementFolderName('???', …)` falls back to `'Engagement 2026-12'`.
  - `engagementTemplate` round-trips through `parseFrontmatter` with `type: 'engagement'` and `client`; `findingTemplate` parses with `type: 'finding'` and contains `## Steps to reproduce`.
- [ ] **Step 2: Run** `npx vitest run src/vault/engagement.test.js`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `src/vault/engagement.js` with the exports above.
- [ ] **Step 4: Run** `npx vitest run src/vault/engagement.test.js` then `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(vault): engagement and finding notes`.

### Task 2: Report builder

**Files:**
- Create: `src/report/buildReport.js`, `src/report/buildReport.test.js`

**Interfaces:**
- Consumes: Task 1's exports; `parseBlockBody`, `parseInfo` from `src/blocks/blockFormat.js`; `titleForSlug` from `src/blocks/toolSlugs.js`; `WIKILINK`, `openFence`, `closesFence`, `resolveLink` from `src/vault/links.js`; `Marked` lexer from `marked` for HTML/image detection.
- Produces: `buildReport({ engagement, notes, today = new Date() }) -> { markdown: string, warnings: Array<{ noteId: string|null, text: string }>, findings: Array<{ id: 'F-01', noteId, title, severity: string|null, status }>, fileName: string }`.

Rules (from the spec; the implementer writes the code):
- **Sections:** split a note's body (frontmatter removed) on lines starting `## ` outside fenced code. Match names per Global Constraints. Unnamed text before the first `##` in a finding becomes its Description only when there is no Description section. Any other section is dropped and warned: `"<title>": section "<name>" is not included in the report`.
- **Headings inside a section** shift so the finding title is `###` (`### F-01 Title`), its sections `####`, deeper headings one level per step below, capped at `######`. Engagement sections render as `##` with their sub-headings shifted below them.
- **Tool blocks** (fences whose info parses as `tool:<slug>`): `**Tool: <titleForSlug(slug) ?? slug>**`, then a ```` ```yaml ```` block of the input (as stored) and a plain fenced block of the output, both in full; use a fence longer than any backtick run inside (reuse `fenceFor`).
- **Links** (outside code): resolve with `resolveLink` against the vault notes; a target that is a finding in this report → `F-03 Title`; otherwise the alias, else the target text (without `#heading`).
- **Raw HTML and images:** remove HTML tokens and images whose URL is not `data:`/`blob:` (the preview would drop them); warn once per note: `"<title>": some HTML or images were removed`.
- **Severity order:** critical, high, medium, low, info, then unrated; within a level by CVSS score descending (none last), then title (locale compare). Unrated findings get a warning `"<title>": no valid severity` (also for frontmatter errors: `"<title>": frontmatter could not be read`). False positives are left out.
- **Markdown layout:** `# <title> — <client>`, a cover block (Client, Prepared by, Dates `start – end`, Version, Report date, then a line `**Confidential**`), `## Contents` (linked list of the sections and `F-01 Title` entries, GitHub-style anchors), `## Executive summary`, `## Scope and approach` (the `scope` list, then the two sections if present), `## Findings summary` (count table: Severity | Count for the five levels plus Unrated when > 0; then ID | Title | Severity | Status | Affected; then the omitted-false-positive line when N > 0), `## Findings` (each finding: `### F-01 Title`, a two-column table of Severity, Status, Affected (list joined with ", "), CVSS (when present), then its sections).
- **Warnings** also for: no `client` (`Engagement: client is missing`), no `start` (`Engagement: dates are missing`), no findings (`No findings in this engagement`), a finding with no Description or Recommendation, and each `engagementProblems` folder matching this engagement.
- `fileName` per Global Constraints, date = `today`.

- [ ] **Step 1: Write the failing tests** in `buildReport.test.js` against a fixture vault built in the test (engagement note with all fields and an extra `## Notes` section; findings: Critical with CVSS 9.8 and a `tool:base64` block, High with CVSS vector, High with CVSS 7.1, Medium with a `## Notes` section and a `[[...]]` link to the Critical finding, Low with `<script>` HTML and a remote image, one false positive, one with `severity: urgent`, one with broken YAML; a link from Medium to the false positive and to a note outside the engagement):
  - order and IDs: Critical F-01, High 7.1 F-02, High-vector F-03, Medium F-04, Low F-05, then the two unrated as F-06/F-07; false positive absent.
  - `markdown` contains `### F-01`, `**Confidential**`, `14 December 2026` (today fixed to `2026-12-14`), the omitted line in singular form.
  - Review Focus 1: urgent and broken-YAML findings present under Unrated; warnings name both.
  - Review Focus 2: no text from either `## Notes` section appears; warnings name both sections.
  - Review Focus 3: link to the Critical finding renders as `F-01 <title>`; links to the false positive and to the outside note are plain text; `markdown` does not match `/F-\?/`.
  - Review Focus 4: `markdown` contains no `tool:` and no `[[`; contains `**Tool: Base64**` and the block's output text.
  - `<script` and the remote image URL are absent; a warning names the Low finding.
  - Severity counts table rows read `| Critical | 1 |`, `| High | 2 |`, `| Medium | 1 |`, `| Low | 1 |`, `| Info | 0 |`, `| Unrated | 2 |`.
  - Heading shift: a `### Sub` heading inside a finding's Description becomes `##### Sub`.
  - `fileName` is `'Acme - Web application penetration test - 2026-12-14.md'`.
  - Empty engagement (no findings, no client) → warnings include `No findings in this engagement` and `Engagement: client is missing`; no throw.
- [ ] **Step 2: Run** `npx vitest run src/report/buildReport.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `buildReport` per the rules above.
- [ ] **Step 4: Run** `npx vitest run src/report/buildReport.test.js` then `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(report): build the client report as Markdown`.

### Task 3: Report tab, downloads and print

**Files:**
- Create: `src/report/ReportView.jsx`, `src/report/ReportView.test.jsx`, `src/styles/pages/Report.css`
- Modify: `src/shell/workspace.js` (+ its test), `src/shell/Shell.jsx`, `src/shell/TabBar.jsx` (title for the new kind), `src/styles/vellum.test.js` (ALLOW entry for the print block)

**Interfaces:**
- Consumes: `buildReport` (Task 2), `engagementFor`/`findEngagements` (Task 1), `renderPreview` from `src/shell/previewHtml.js`.
- Produces:
  - Tab kind `{ kind: 'report', engagementId: string }`, key `report:<engagementId>`, valid when `engagementId` is a string; `setVault` drops report tabs like note tabs; `pruneNotes` drops report tabs whose engagement note is gone.
  - `ReportView({ engagementNote, notes })` default export, lazy-loaded by Shell. With `engagementNote` null it shows "This engagement no longer exists".
  - `downloadMarkdown(markdown, fileName)` exported from `ReportView.jsx` (Blob + object URL + `<a download>`, revoke after click).

- [ ] **Step 1: Write the failing tests:**
  - `workspace.test.js`: report tabs open, dedupe by `report:<id>`, are dropped by `setVault`, and by `pruneNotes` when the id is missing.
  - `ReportView.test.jsx`: renders a toolbar with buttons "Print / Save as PDF" and "Download Markdown"; the rendered report's `innerHTML` equals `renderPreview(buildReport(...).markdown)` (same Markdown for both outputs); clicking Print calls `window.print` (spied); clicking Download calls `URL.createObjectURL` with a Blob whose text equals the built markdown and sets `download` to the built `fileName`; warnings list renders each warning text inside an element with class `rb-report__warnings`; with `engagementNote={null}` it shows "This engagement no longer exists".
  - `vellum.test.js` (Review Focus 5): `src/styles/pages/Report.css` has an `@media print` block that sets `color-scheme: light`, a `#000` text colour and `#fff` background on the report, and hides `.rb-left`, `.rb-tabs`, `.rb-side`, `.rb-report__toolbar` and `.rb-report__warnings` (`display: none`); the raw-colour guard still passes with the new ALLOW entry.
- [ ] **Step 2: Run** `npx vitest run src/shell/workspace.test.js src/report/ReportView.test.jsx src/styles/vellum.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement:**
  - `ReportView` builds with `useMemo(() => buildReport({ engagement, notes }), [engagementNote, notes])`, renders the toolbar, warnings (screen only), and `<article className="rb-report">` with `dangerouslySetInnerHTML` from `renderPreview` (same sanitising as notes).
  - Shell: render `report` tabs through `React.lazy(() => import('../report/ReportView.jsx'))` inside `Suspense`; tab title `Report: <client>` (fallback the folder name).
  - `Report.css`: on screen, the report reads like a Vellum page; in `@media print` hide the shell and report chrome, force `color-scheme: light`, black on white, serif body, mono code, `break-before: page` on the Executive summary, Findings and each `h3`, `break-inside: avoid` on tables and `pre`; links print as plain text (inherit colour, no underline), so the contents list reads as a plain list.
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build`. Expected: PASS; startup ≤ 145 kB gzip, NoteEditor ≤ 122 kB, and the report code in its own chunk.
- [ ] **Step 5: Commit** `feat(report): Report tab with print and Markdown download`.

### Task 4: Engagement commands and docs

**Files:**
- Modify: `src/shell/palette.js` (+ test), `src/shell/Shell.jsx` (+ `Shell.test.jsx`), `src/shell/NotePane.jsx` (an "Open report" button on engagement notes), `src/styles/shell/shell.css`
- Modify: `README.md`, `docs/adr/0001-workbook-redesign.md` (phase 2 line), `docs/superpowers/plans/2026-12-08-rootbook-phase-0-followups.md` (add "Screenshot attachments in notes: next step after report export")

**Interfaces:**
- Consumes: Task 1 templates and lookups, Task 3 tab kind.
- Produces: palette commands in group "Engagement", only when a vault is open: `{ id: 'engagement:new', label: 'New engagement', run: { type: 'newEngagement' } }`, `{ id: 'engagement:finding', label: 'New finding', run: { type: 'newFinding' } }`, `{ id: 'engagement:report', label: 'Open report', run: { type: 'openReport' } }`. `buildCommands` gains no new parameter.

Behaviour:
- **New engagement:** an inline name field in the left column (like the existing new-vault name field), label "Client name", Enter creates `<engagementFolderName(name, today)>/Engagement.md` from `engagementTemplate`, appending ` 2`, ` 3`… to the folder when that path is taken, then opens it. Escape cancels.
- **New finding:** target engagement = `engagementFor(active note)`; else, if exactly one engagement exists, that one; else a small chooser (a `<select>` of engagement folders in the same inline area) — with none, show the shell message "Create an engagement first: New engagement". Creates `<folder>/New finding.md` (then ` 2`… if taken) from `findingTemplate` and opens it.
- **Open report:** same target rule; opens `{ kind: 'report', engagementId }`. The engagement note's toolbar shows an "Open report" button when `noteType(note) === 'engagement'`.
- Left column: "New engagement" and "New finding" buttons next to "New note".

- [ ] **Step 1: Write the failing tests:**
  - `palette.test.js`: with `hasVault: true` the Engagement group has exactly the three labels in order; with no vault, none.
  - `Shell.test.jsx`: typing "Acme" in the Client name field and pressing Enter creates `Acme 2026-12/Engagement.md` (fake timers at 2026-12-14) and opens it; a second "Acme" creates `Acme 2026-12 2/Engagement.md`; "New finding" while that note is open creates `Acme 2026-12/New finding.md` with `type: finding`; "Open report" opens a tab titled `Report: Acme`; "New finding" with no engagements shows "Create an engagement first: New engagement".
  - `NotePane.test.jsx`: the "Open report" button shows on an engagement note and not on a plain note.
- [ ] **Step 2: Run** `npx vitest run src/shell/palette.test.js src/shell/Shell.test.jsx src/shell/NotePane.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the commands, the inline field and chooser, the button, styles (tokens only), and the docs: README one paragraph on engagements, findings and report export; ADR phase 2 line adds "Report export is done"; follow-ups line for screenshot attachments.
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build`; record sizes.
- [ ] **Step 5: Commit** `feat(shell): engagement commands and report entry points`.
