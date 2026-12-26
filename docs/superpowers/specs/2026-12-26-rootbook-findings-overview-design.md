# Rootbook findings overview

Status: approved 2026-12-26 ("Yes, build the findings overview").

## Why

Findings are notes, one each. Seeing what a vault holds, or what is still open, meant opening every note or building a report per engagement.

## What the user gets

A **Findings** tab (Library, and "Open findings" in the palette): every finding in the open vault in one table, with severity, status, engagement, affected and CVSS. A count per severity narrows the list; status and engagement can be chosen too. Clicking a finding opens its note.

## Approaches

1. **A list built from the notes (chosen).** Nothing new is stored, so it cannot disagree with the notes.
2. **Change status in the list.** Left out at first, since it rewrites a note's fields while its text may be unsaved. Added on 2026-12-26 at the owner's request; see below.
3. **A stored index.** Faster for huge vaults, but one more thing to encrypt, back up and keep right.

## Rules

- The list and the client report share one set of rules (`src/vault/engagement.js`): what a finding is, its severity, status and engagement, and the order.
- False positives are hidden at first, as in the report, and the tab says how many.
- What a report would miss is shown: findings outside any engagement ("No engagement"), without a valid severity ("Unrated"), or whose fields cannot be read.
- No `F-01` numbers: they belong to one report and change.
- Filters last until the page reloads or another vault opens. They are never stored: an engagement's folder names the client, and the stored tab list is not encrypted.

## Changing status in the list

- Only the note's `status:` line changes, or is added. The result is read back, and refused if anything else differs; then the note has to be edited by hand.
- It waits for saves still running. A finding with unsaved text is refused rather than overwritten.
- If another tab saved the note first, the change is made again on the newer text. It never makes a conflict copy.
- A changed row stays listed until a filter changes or the list is left, so it does not vanish while a keyboard user steps through the choices.

## Not included

Changing other fields in the list, sorting by other columns, findings from several vaults at once, exporting the list.
