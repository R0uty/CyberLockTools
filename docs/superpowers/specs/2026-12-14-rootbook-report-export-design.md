# Rootbook report export

Status: draft for the user's review, 2026-12-14.
Builds on: ADR-0001 (`docs/adr/0001-workbook-redesign.md`, phase 2 "report export (Markdown, PDF)"), phase 2a links, phase 2b flow templates, the Vellum specs.

## Intent

Rootbook's promise is "recon → testing → reporting without tab-hopping", and "reports come out of notes". Today the notes stop at notes: a tester still copies findings by hand into a Word or PDF report for the client.

The user wants report export for **a client pentest report with all findings**: the deliverable a tester hands a client at the end of an engagement, built from the engagement's notes.

## Goals

1. A clear shape for an engagement and its findings in the vault, so a report can be built from them with no manual assembly.
2. One action that builds the full client report for an engagement: cover, executive summary, scope, findings summary, every finding in full with its evidence.
3. Two outputs from the same content: **PDF through the browser's Print → Save as PDF**, and a **Markdown file** download.
4. The report is always current: it is built from the notes as they are when it is opened, never a stale copy.

## Non-goals

- Word (.docx) export. A later step if clients ask for it.
- Report templates, logos, custom branding beyond the firm name in the engagement note.
- Editing or re-arranging the report itself (the notes are the source; edit them).
- A CVSS calculator, retest reports, multi-language reports.
- Sending the report anywhere. It is a local file the user saves.
- **Screenshots and other attachments** (decided by the user: text evidence only for now). Rootbook cannot hold images in notes yet; attachments are their own next piece, useful in every note.

## Anti-goals

- **Leaking anything:** the report is built and saved entirely in the browser; no request leaves it (the CSP already forbids it, and nothing is loosened).
- **Two outputs that disagree:** the PDF and the Markdown must say the same thing.
- **Grimoire costume on a client document:** the printed report is plain and professional, black on white, whatever the app's theme.
- **Silent gaps:** a finding with no severity, or an engagement with no engagement note, must not quietly produce a broken report; the Report tab says what is missing (on screen only, never printed).
- **Startup bloat:** startup JS stays ≤ 145 kB gzip; the report code loads only when a report is opened.

## Constraints

- Notes stay Markdown with YAML frontmatter, as today (`src/vault/note.js`: `parseFrontmatter`, `serializeFrontmatter`).
- Rendering reuses the note preview renderer (`src/shell/previewHtml.js` `renderPreview`, marked + sanitising); no new Markdown or PDF library.
- CSP unchanged. Downloads use a `blob:` object URL and an `<a download>`; no new origins.
- Folders are implicit in note paths (the tree is built from paths, `src/shell/tree.js`).

## How an engagement is shaped (decided with the user)

**One folder per engagement.** The user chose this over one vault per engagement, and over picking findings at export time.

- **Engagement note:** a note in the engagement folder with frontmatter `type: engagement`. Fields: `client`, `title` (e.g. "Web application penetration test"), `tester` (the firm or person), `start`, `end` (dates), `version` (e.g. "1.0"), `scope` (a list of hosts, URLs or apps). Body sections the report uses: `## Executive summary`, `## Scope and approach` (optional), `## Out of scope` (optional).
- **Finding notes:** notes anywhere under the engagement folder (subfolders included) with frontmatter `type: finding`. Fields: `severity` (`critical`, `high`, `medium`, `low`, `info`), `status` (`open`, `fixed`, `accepted`, `false-positive`), `affected` (a string or list), optional `cvss` (a score 0.0–10.0 or a CVSS vector string). Body sections: `## Description`, `## Impact`, `## Steps to reproduce`, `## Evidence`, `## Recommendation`, `## References` (optional).
- Evidence is whatever the tester already writes: text, code, live tool blocks and `[[links]]`.

## Commands (decided with the user: option B, folder per engagement)

- **New engagement:** asks for the client name, creates the folder `<Client> <YYYY-MM>/` with `Engagement.md` from the engagement template, and opens it.
- **New finding:** creates a finding from the finding template in the engagement folder of the note you are on (the nearest ancestor folder holding an engagement note). If you are not inside an engagement, it asks which engagement (a list of engagement folders); with none, it explains how to make one.
- **Open report:** opens the Report tab for the engagement you are in (same rule as New finding). Also a button on the engagement note.

All three are palette commands in a new "Engagement" group. New engagement and New finding are also reachable from the left column (exact placement left to the builder, close to "New note").

## The report (decided with the user: approach 1)

Rootbook gathers the engagement note and its findings into **one Markdown document**, in a fixed order. "Download Markdown" saves exactly that document. "Print / Save as PDF" shows the same document rendered with the note preview renderer in a Report tab, styled for print.

Order:

1. **Cover:** title, client, tester, dates, version, the line "Confidential", the report date.
2. **Contents:** the section and finding titles (in print, no page numbers in the contents; the browser can number pages).
3. **Executive summary:** the engagement note's `## Executive summary` section.
4. **Scope and approach:** the `scope` list, then the `## Scope and approach` and `## Out of scope` sections if present.
5. **Findings summary:** counts by severity, then a table: ID, title, severity, status, affected.
6. **Findings:** each finding in full, as `F-01 Title`, with severity, status, affected and CVSS shown as a small table, then its sections in the order above.

Findings are ordered by severity (critical first), then CVSS score (high first, none last), then title. IDs `F-01`, `F-02`… follow that order and are assigned at build time (they are not stored). Findings with `status: false-positive` are left out of the report.

Inside findings:

- **Tool blocks** become their saved input and output as plain fenced code, under a one-line label with the tool's name. No live tool runs in the report.
- **`[[links]]`** to another finding in the report become its report ID and title ("see F-03 SQL injection in login"); other links become their plain text.
- Frontmatter never appears in the body.

## How it behaves

- **Report tab:** a new tab kind, one per engagement folder, titled "Report: <client>". A toolbar with "Print / Save as PDF" and "Download Markdown", then the rendered report. It rebuilds when notes change.
- **Warnings panel** (screen only, hidden in print): no engagement note; missing client or dates; a finding with no or unknown severity (it is listed under "Unrated" at the end of the findings); a finding with no Description or Recommendation; no findings at all.
- **Print look:** in `@media print` the app's shell (columns, tabs, toolbar, warnings) is hidden and only the report prints. Plain black on white with `color-scheme: light`, whatever the app theme; serif body, mono code; page breaks before the executive summary, before the findings, and before each finding; tables and code blocks avoid splitting where the browser allows; severity is always written as a word (colour is only a second cue, and readable in greyscale).
- **Markdown file:** named `<Client> - <title> - <YYYY-MM-DD>.md` (sanitised with `sanitizeFileName`), plain CommonMark plus GitHub tables, with no Rootbook-only syntax left (no `tool:` fences, no `[[links]]`).
- **Theme:** the Report tab on screen follows the app theme like any page; only print is forced light.

## Calls made while writing this up (the user can overturn any)

1. Field names and severity scale as listed above (five levels, Info included).
2. False positives are left out of the report; fixed and accepted findings stay in with their status shown.
3. Finding IDs are assigned at build time, not stored in notes.
4. Links to other findings become report IDs; other links become plain text.
5. "Confidential" on the cover, always.
6. No page numbers in the contents (browser print can add page numbers in its footer).
7. The report code (builder and Report tab) is lazy-loaded, like the preview.
8. The engagement note's own other sections (beyond those named) are not in the report; the tester's working notes stay private.

## Builder questions, settled (calls the user can overturn)

9. **Tool blocks in the report:** label "Tool: <display name>" (from `TOOL_SLUGS`, falling back to the slug), then the input as a YAML code block and the output as a text code block, both in full, no truncation. Same rule in the PDF and the Markdown.
10. **Images and raw HTML:** the report Markdown is the note text as written; any image or raw HTML that the preview sanitiser would drop is dropped from the report Markdown too (the builder runs the same rule on both), so the two outputs agree. A warning lists findings that had content removed.
11. **Rootbook-only syntax:** `[[target]]`, `[[target|alias]]` and `[[target#heading]]` are links; a link resolving to a finding in this report becomes "F-03 Title" (the alias is dropped); every other link, including links to dropped false positives, other engagements or missing notes, becomes its alias or its plain target text. `![[embed]]` is not supported by the vault and is treated as plain text.
12. **Sections:** level-2 headings (`## `) split a note into sections. Names match case-insensitively after trimming, with these alternatives: Executive summary = "Summary"; Steps to reproduce = "Reproduction", "Steps"; Recommendation = "Remediation", "Recommendations"; References = "Reference". Text before the first `##` in a finding counts as its Description when it has no Description section. Only the named sections go into the report, in the spec's order; any other section (a tester's "## Notes") is left out, and the warnings panel names it so nothing is dropped silently. Headings inside a section are shifted down so they nest under the finding (finding title is level 3 in the Markdown, its sections level 4, deeper headings below, capped at 6).
13. **Engagements:** an engagement is a folder whose direct children include exactly one note with `type: engagement`; the engagement note must sit at the folder root. Findings belong to the nearest engagement folder above them, so a nested engagement takes its own findings and the outer one does not. Two engagement notes in one folder: the report uses the first by path and warns. A `type: finding` note outside any engagement is ignored by reports (New finding never creates one there). The Report tab is keyed by the engagement note's id, so renaming or moving the folder keeps the tab; if the note is deleted, the tab shows "This engagement no longer exists".
14. **Fields:** `severity` and `status` match case-insensitively; `informational` = `info`, `false positive` = `false-positive`, `accepted risk` = `accepted`. `cvss` that is a number 0.0–10.0 sorts by that number; a vector string is shown as written and sorts as no score; anything else is shown as written with a warning. Dates are YAML dates or `YYYY-MM-DD` strings, shown as "14 December 2026"; anything else is shown as written. The report date is the day the report is opened.
15. **Summary:** counts and table cover exactly the findings in the report (false positives left out, Unrated included as its own row and at the end of the findings). A line under the table says "N findings marked false positive are not included" when N > 0.
16. **Print isolation:** the Report tab renders inside the shell; `@media print` rules in the report's own stylesheet hide every shell element and the warnings, and set `color-scheme: light` plus plain black-on-white colours on the report subtree only, so Lamplight never prints. Page breaks are best effort (`break-before`, `break-inside: avoid`); no running headers.
17. **Same content, tested:** the Report tab's HTML is produced by `renderPreview` from the very Markdown string that "Download Markdown" saves (one function builds it), and a test asserts that. The Markdown contents list links to heading anchors; in print the same list is plain (no page numbers).
18. **Small things:** each finding is listed in the contents as "F-01 Title". New engagement with an empty or unusable client name falls back to "Engagement"; if the folder exists, it appends " 2", " 3"… The engagement and finding templates live next to the flow templates in `src/vault/` and follow how `flowTemplates.js` builds note text.

## Approaches considered

1. **Markdown first, print a rendered copy (chosen by the user).** Build one Markdown document; download it as is; render it with the existing preview renderer in a Report tab with a print stylesheet. One source for both outputs, reuses the renderer, no new library.
2. **A separate self-contained HTML document printed from a hidden frame.** Most control over print, keeps app styles out, but the Markdown is built separately (two outputs to keep in step) and frame printing varies by browser. Rejected.
3. **A report editor to arrange sections before printing.** Most flexible, much more to build, and it duplicates what the notes say. Rejected for now; possible later.

## Left to the builder

- Exact templates for the engagement and finding notes (within the fields and sections above).
- Exact placement of the New engagement / New finding buttons in the left column.
- How the Report tab rebuilds (on note change events the shell already has).
- Exact print typography and spacing, staying plain and professional.
