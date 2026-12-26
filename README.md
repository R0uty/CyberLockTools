# Rootbook

Rootbook (formerly R0uty's Cyber Lab) is a local-first workbook for developers, security practitioners, and students.

The look is light Vellum pages in a leather binding, set in IM Fell English, EB Garamond and IBM Plex Mono.

A "Reading light" switch (Light, System or Lamplight) sets the page tone. It follows the computer by default, and your choice is saved in this browser.

## What it is

Rootbook is a web app where notes are the main surface and the security tools sit beside them. Notes are Markdown files grouped into vaults, shown in a three-pane shell with a file tree, tabs, and a preview.

Status (phase 1): the shell has vaults, notes (autosave, preview, rename, delete), and the existing tools, flows, guides and skills reachable from the Library. Notes link to each other with `[[links]]`, and the side pane lists backlinks. Sync comes in a later phase. See `docs/adr/0001-workbook-redesign.md`.

### Search

Press **Ctrl/Cmd+Shift+F**, use the **Search notes** command in the palette (Ctrl/Cmd+K), or press **Search** in the left column. Search replaces the Notes tree until you press **Escape** or **Close search**. It looks only in the open vault, for exactly the text you type (not a pattern), and ignores case unless **Match case** is on. Inside tool blocks it finds the values you entered and the output, not the field names. The note's path (folders and file name) counts too. A hit opens the note in Edit mode with the match selected. If you had a single line selected in the editor, it becomes the starting query. Nothing is indexed or stored, and nothing leaves the browser.

### Graph

Open the **Graph** tab from the Library or with **Open graph** in the palette (Ctrl/Cmd+K). It starts around the current note, showing the notes within two links of it. Switch to **Whole vault** to see every note (up to the 1500 most-linked). Click a dot or an entry in the note list beside the drawing to open that note.

### Backup

**Back up vault** (under the vault picker, or in the palette) saves every note in the open vault, with its path, dates and images, to one `.rootbook` file. The file is encrypted in your browser with a passphrase you choose (at least 12 characters), and nothing leaves the browser. If you lose the passphrase, nobody can open the backup, and Rootbook cannot recover it. **Restore backup** reads such a file and always creates a new vault with its notes; it never changes the vaults you already have. Edits still being saved are saved first; if one will not save, the backup stops and says which note.

**Export as Markdown** (under the vault picker, or in the palette) downloads the open vault as a `.zip` of plain `.md` files in their folders, to open in Obsidian or any text editor. The export is **not encrypted**: anyone who gets the file can read every note in it. Notes that cannot be decrypted are left out, and the dialog says how many.

The lock and encrypted backups need HTTPS or localhost. Over plain HTTP, as on a [home server](deploy/README.md), they are hidden and **Export as Markdown** takes their place.

### Lock

**Lock notes…** (under the vault picker, or **Lock notes with a passphrase** in the palette) encrypts every vault, note and image in this browser, the trash and history included. You choose a passphrase (at least 12 characters) and save a recovery key, shown once. From then on Rootbook opens on an unlock screen; either one unlocks it. If you lose both your passphrase and your recovery key, every note in this browser is gone for good, and Rootbook cannot recover it, so make a backup first. **Lock now** locks at once, and Rootbook also locks itself after a time with no activity (15 minutes by default; 5, 60 or never in **Lock settings**). **Lock settings** also changes the passphrase, makes a new recovery key, or turns the lock off. The lock does not protect notes while Rootbook is unlocked.

### Importing notes and scans

**Import…** (by **Restore backup**, or **Import notes or a scan** in the palette) reads files in the browser and shows what it found before it saves anything.

- **A folder of Markdown notes**, such as an Obsidian vault or an unzipped Rootbook export, becomes a new vault with the same subfolders. Images the notes show come along; other files are left out and listed. `[text](note.md)` links are kept as written, not turned into `[[links]]`.
- **An Nmap XML file** (`nmap -oX scan.xml …`) becomes one note with a section per host.
- **A Burp issues report in XML** becomes one finding per type of issue, listing every address. The description, request and response come from the first address. Requests and responses can hold passwords or session cookies, so check them before you share a report.

### Renaming and deleting vaults

**Rename or delete vault** (under the vault picker, or in the palette) works on the open vault. Deleting asks you to type the vault's name, and removes its notes, images, trash and history for good. It does not go to the trash, so make a backup first if you might want it back.

### Trash and history

**Delete note** moves a note to the **Trash** (below the notes, or **Open trash** in the palette) for 30 days, with its images and history. Restore it, delete it permanently, or empty the trash. **History** above a note lists its older versions: up to 50, for 30 days, kept about every 10 minutes while you write and whenever a save removes a lot of text. To get rid of something secret, delete it from the note first, then use **Clear history**. Backups and exports hold current notes only.

Rootbook asks the browser not to clear its data when space runs low, and says below the Library when the browser refuses. A vault that changed and was not backed up for 14 days shows a reminder.

### Notes and tool blocks

- Notes are edited in a Markdown editor with live preview: headings, emphasis, code and links are styled in place, and their marks show only on the line with the cursor.
- A tool block is a fenced block whose info string is `tool:<slug>`, for example `tool:jwt`. It renders inside the note as a card for that tool. Move the cursor into the block, or press **Edit source**, to see its text.
- Every tool block saves its input and output in the block as YAML, so the result stays in the note. Secret fields, such as the JWT Encoder secret, are not saved in the note: you type them again each time the block is shown.
- **Open in tab** on a card opens the full tool in its own tab.
- Notes link to each other with `[[Note name]]`, `[[Note name|alias]]` or `[[Note name#heading]]`. Click a link to open its note; a link to a note that does not exist yet creates it. Typing `[[` offers note names. The side pane lists the notes that link to the open note under **Backlinks**, and renaming a note rewrites links to it in your other notes. Links inside code blocks, tool blocks and frontmatter are not links.
- A new note can start from any flow template, from the command palette (**New note from flow: ...**): it has a checklist of the flow's stages and a block for each tool it uses. In the editor, `- [ ]` task markers show as checkboxes you can click (or toggle with `Mod-Enter`); the preview shows their state but is read-only.

### Images

Paste or drop a screenshot into a note, or use **Add image** above it. PNG, JPEG, GIF and WebP work, up to 10 MB each. **Edit image** covers parts of a picture with solid boxes or crops it; saving deletes the original unless another note uses it. Images stay in this browser like your notes. The vault lock encrypts them, and backups, the Markdown export and the client report include the ones your notes use; a report with images downloads as a `.zip`. A deleted note keeps its images while it is in the trash; deleting it permanently deletes the images only it used, and **Remove unused images** in the palette clears any others.

### Engagements, findings and reports

**New engagement** (left column or palette) asks for a client name and creates `<Client> <YYYY-MM>/Engagement.md` with the report fields (client, title, tester, dates, scope) in its frontmatter. **New finding** adds a `New finding.md` note to the engagement of the open note, with severity, status, affected and CVSS fields and the standard sections. **Open report** (palette or the button on an engagement note) opens a Report tab that assembles the engagement and its findings, sorted by severity, into one document: **Print / Save as PDF** uses the browser's print dialog, and **Download Markdown** saves a `.md` file. Sections other than the report's own — like Notes — stay in the vault and never go into the report. Everything is built in the browser from your notes, and nothing is uploaded.

### Findings overview

**Findings** (left column, or **Open findings** in the palette) lists every finding in the open vault, worst first, with its severity, status, engagement, affected and CVSS. Click a severity count to see only those, or choose a status or an engagement; click a finding to open its note. Change a finding's status right in the list; only that line of the note is rewritten, and the row stays put until you change a filter or leave the list. False positives are hidden until you choose them. Findings outside any engagement, without a valid severity, or with fields that cannot be read are listed too, so nothing goes missing from a report unnoticed.

### Command palette

Press **Ctrl K** (**⌘ K** on macOS) anywhere, including inside the editor, to open the command palette. Type to filter, use the arrow keys to move, Enter to run, and Escape or Ctrl/⌘ K again to close it. From the palette you can:

- open a note, a tool or a Library view
- insert a tool block at the cursor in the open note (`Insert <tool> block`)
- create a new note, an engagement or a finding, or open an engagement's report
- open the findings overview or the graph

## What's inside

- **Flow templates** - 26 stage-by-stage testing workflows across recon, enumeration, entry points, testing, vulnerability validation, exploitation and reporting, analysis, and CTF work. Each flow links to the tools it uses, and the guidance for each stage shows in the side pane beside the note.
- **General Tools & Payloads** - 40 in-browser tools:
  - Encoding & Decoding (4)
  - Hashing & Tokens (3)
  - Formatters & Converters (10)
  - Generators (3)
  - Analyzers & Parsers (8)
  - Penetration Testing payload generators (12), including XSS, SQL injection, SSRF, SSTI, and XXE
- **Pentesting Tools** - 19 guides to common testing tools.
- **Agent Skills** - 51 searchable testing skills in 8 categories, each with a hint for AI agents. Results can be copied as JSON.

## What it is trying to do

- Provide fast, practical tools that run directly in the browser
- Keep sensitive input local so users can test and inspect data privately
- Help users move through common security and debugging workflows without switching between many websites

## Privacy model

All processing happens in the browser. No data is sent anywhere, and the app makes no network calls for your notes. The one exception is your own choice: at a [home server](deploy/README.md) with a password set, **Notes are kept in: Home server** stores notes there, unencrypted, for every device at home that signs in.

- Rootbook can be open in several tabs. A note saved in one tab shows up in the others. If you were typing in a note that another tab changed or deleted, your text is kept as a new note named `<title> (conflict <date> <time>)` next to it, and Rootbook says so.
- Notes and vaults are stored in IndexedDB on this device, as plain text unless the lock is on. If IndexedDB is unavailable, Rootbook falls back to memory and shows a "Not saved" banner, because notes are then lost when the tab closes.
- Older versions copied the retired Lab Notes screen's cases into a vault named "Lab Notes (imported)"; that vault stays where it is, but nothing is imported any more. Turning on the lock deletes any plain-text copy still under the old `lab-workspace-cases` key.
- Flow progress is the checkbox state inside the note, so a workflow resumes wherever the note is opened.
- Clearing site data removes your notes.

## Who it is for

- Developers who need quick format, parse, and conversion tools
- Security learners and professionals doing authorized testing and analysis
- Students learning security concepts and data handling workflows

Only use the payload generators and testing workflows on systems you own or have explicit permission to test.

## Run locally

Requirements:
- Node.js ^20.19.0 or >=22.12.0
- npm

Install and start:

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```

## Scripts

- `npm run dev` - start local development server
- `npm run build` - build production bundle
- `npm run preview` - preview production build locally
- `npm run lint` - run ESLint
- `npm run test` - run tests
- `npm run test:watch` - run tests in watch mode
- `npm run test:coverage` - run tests with coverage

## Continuous integration

GitHub Actions runs tests, lint, and a production build on Node.js 22 for every pull request and every push to `main`. See `.github/workflows/ci.yml`.

## Tech stack

- React 19
- Vite 8
- ESLint 9
- Vitest 3 with Testing Library

## Project structure

- `src/vault` - the vault storage interface, its IndexedDB and memory stores
- `src/shell` - the three-pane shell: file tree, tabs, note pane, and the legacy views
- `src/pages` - top-level pages such as Tools and Agent Skills
- `src/tools` - one component per tool, loaded lazily
- `src/data` - tool registry, flow definitions, tool guides, and tool context
- `src/utils` - tool logic and browser storage helpers, with tests alongside
- `src/components` - shared UI
- `src/hooks` - shared hooks such as `useSEO`
- `src/styles` - app and page styles

## Contributor notes: add a new tool

1. Create the tool component in `src/tools` using a default export. Example: `src/tools/MyNewTool.jsx`.
2. Add the catalog entry and user-facing metadata in `src/data/toolRegistry.js`.
3. Add the title-to-component mapping in `TOOL_COMPONENT_KEYS` in `src/data/toolRegistry.js`.
4. If needed, add page styles under `src/styles/pages` and wire `useSEO()` in the tool component.
5. Add or update tests (smoke test and any utility tests), then run `npm run test` and `npm run lint`.
