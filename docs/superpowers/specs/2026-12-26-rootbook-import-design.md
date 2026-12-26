# Rootbook import: Markdown folders, Nmap and Burp

Status: approved 2026-12-26 ("Build it").

## Why

Rootbook can export, back up and report, but it could only read its own backups. Existing notes and scan results had to be copied in by hand.

## What the user gets

**Import…** by "Restore backup", and in the palette. Choose a folder or a scan file, see what was found, then import. Nothing is saved before that.

- **Folder of Markdown notes** → a new vault named after the folder. Subfolders and text stay. Images the notes use come along, `![[picture.png]]` included.
- **Nmap XML (`-oX`)** → one note in the open vault: a section per host with its open ports and script output.
- **Burp issues (XML report)** → one finding per type of issue, listing every address, with the first request and response as evidence.

Scan notes go into the open engagement's folder, or the vault's only one; the preview can change it.

## Approaches

1. **Folder into a new vault (chosen).** No name clashes, so links keep pointing at the right note.
2. **Merge into the open vault.** Clashing notes would be renamed and `[[links]]` could reach the wrong one.
3. **Read zip files.** Needs an unzipper for little gain; every system can unpack one first.

## Rules

- Files are read in the browser. Nothing is uploaded.
- Everything in a scan file is untrusted. Values become escaped text or fenced code; HTML from Burp is reduced to text. Files that declare XML entities are refused.
- Names Rootbook cannot use are cleaned, and names that then clash (ignoring case) get a number. The preview counts them, since links to them may break.
- Images are accepted by their bytes, as everywhere. Image links inside code are left alone. Hidden folders such as `.obsidian` are ignored.
- Issues marked as false positives in Burp are left out and counted. Severity is the group's highest.
- Requests and responses are cut at 4000 characters. The preview warns that they may hold passwords or session cookies.
- Imported notes count as written today, so an import does not set off the backup reminder at once.
- What cannot be stored is counted, never dropped silently.

## Not included

Zip files, importing notes into an existing vault, updating from a repeat scan, Nessus and other tools, `[text](note.md)` links turned into `[[links]]`.
