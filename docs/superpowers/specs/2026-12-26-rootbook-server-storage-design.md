# Notes on the home server

**Date:** 2026-12-26
**Status:** draft, waiting for the owner's approval. Nothing is built.

## Why

Rootbook runs on the home server at `http://192.168.0.114:3002`, but each browser there keeps its own notes. Devices do not share them, the browser may clear them, and a changed address makes them seem gone. The owner wants an option to keep notes on the server instead, behind a password.

## Goals

- Choose where notes live: **This browser** (stays the default) or **Home server**.
- Every device at home that signs in sees the same vaults, notes, images, trash and history.
- Never lose typed text because the server, the network or the sign-in failed.
- A nightly copy of everything, and restore steps that have been tried.

## Not included

- Working without the server, or copies that sync later.
- More than one user. There is one password and one set of notes. *(My assumption.)*
- Encrypting notes so that the server cannot read them. That needs HTTPS; see "Limits".
- Access from outside the home.

## Approaches

1. **SQLite inside the Rootbook container (chosen).** One file in one folder. It comes with the Node version already in the container, so nothing is downloaded and no other container runs.
2. **Postgres, as Vasago uses.** Made for many users and heavy traffic. It means another container and more upkeep, for one person's text notes.
3. **Notes as Markdown files on the server.** Readable without Rootbook, but the checks that stop two devices overwriting each other, and the trash and history, would have to be rebuilt on top of files. Export as Markdown already covers getting notes out.

## What you see

- **At the server address, once storage is set up**, the left column has a **Notes are kept in** choice: *This browser* or *Home server*. Each browser remembers its own choice. At any other address, or before setup, nothing changes.
- **Home server asks for the password** and has **Sign out**. A browser stays signed in until it has not been used for 30 days.
- **The two places hold different notes.** Switching shows the other set, and the choice says so. Nothing moves by itself.
- **Copy this vault to the server** copies the open browser vault, images included, as a new vault. The original stays. Trash and history are not copied.
- **Changes from another device** appear within about 5 seconds while the page is visible.
- **The same note edited on two devices:** the second save keeps its text as a conflict copy, as two tabs do today.
- **Server unreachable, or signed out:** the note says "Not saved", the text stays, and saving is tried again. The password is asked for on top of the page, never by reloading it. Leaving with unsaved text shows the browser's warning.
- Text that says notes never leave the browser (Welcome note, sidebar, Import, README) is corrected for server storage. The backup reminder is off there, since the server makes the backups.

## How it works

**In the app.** A new store, `serverStore.js`, offers the same functions as the browser store, so the rest of the app hardly changes. The places that treat every store except the browser's as "lost on reload" learn the new kind.

**On the server.** The container that serves the app also answers requests under `/api`, on the same address and port. The database code stays in one file, because SQLite support in this Node version is still marked experimental. The Node version is pinned.

**Saving safely**

- The checks for a newer version, a taken name and a deleted vault run in one database transaction with the write. The app gets the same error codes as today.
- **A lost reply must not create a false conflict.** If a save got through but its reply did not, the retry finds the note one revision ahead with the same text, and counts as saved. The same goes for an image that is already there with the same bytes.
- Text still waiting when a tab closes is sent in a way that outlives the page. Browsers limit that to about 64 KB, so a larger note relies on the warning.
- Requests time out after 15 seconds and are limited to 15 MB. Images stay limited to 10 MB.

**Seeing other devices.** The server counts changes. A visible page asks for the count every 5 seconds and reloads the open vault only when another device changed it. Each save returns the new count, so a page does not reload for its own saves.

**The rules for revisions, trash and history** (50 versions, 30 days) are shared with the browser store rather than written twice, by bundling the server when the app is built.

**The first vault** is created by the server, so two new devices cannot each create one.

## Password

- **Set on the server**, by the owner, with one command that asks for it (`docker exec -it rootbook-web-1 …`). Until then, server storage is not offered. If the page itself could set it, any device on the network could get there first.
- The same command changes a forgotten password. That signs out every device and leaves the notes as they are.
- At least 12 characters. Only a slow, salted hash is stored (scrypt).
- Checked one at a time, with growing delays after wrong tries, so guessing is slow and cannot exhaust the container's memory.
- Signing in gives the browser a random key that it sends with each request; the server stores only its hash. It is not a cookie: browsers send cookies to every port of an address, so Vasago would receive it too.
- Every `/api` request needs that key, except signing in and asking whether storage is set up.

## Files and backups

- The database is in `~/rootbook/data` on the server, outside the container, so updates do not touch it. The rest of the container stays read-only.
- Each night the server process writes a complete copy to `~/rootbook/data/backups` and keeps 14. It uses SQLite's own backup function, so a copy made while you type is still whole. A missed night is made up at the next start, and a failed one shows in the log and in the app.
- The guide gets restore steps, tried for real before this counts as done.

## Limits

- **The password and the notes cross the home network unencrypted.** Someone able to capture that traffic can read both. Use a password you use nowhere else.
- **Anyone with access to the server can read the notes,** in the database and in its backups.
- **The backups are on the same disk.** They help against mistakes, not a dead disk. Copying them to another machine is a separate step.
- **Deleted notes stay in the backups** for up to 14 days after they leave Rootbook.
- **No server, no notes:** nothing opens while it is down.

For client work under confidentiality, HTTPS with encrypted sync (ADR-0002) remains the better answer. This does not get in its way: a server vault can be exported or copied back.

## Tests

- The shared storage tests that the browser store passes, run through a real HTTP server and a real SQLite file.
- A lost reply, for a note and an image; a retry after another device's save is still a conflict.
- Two devices editing one note; a change on one appearing on the other.
- Signed out while typing, and the server restarting while typing: the text survives and saves.
- Without a valid key, every `/api` request is refused. Wrong passwords slow down. No password or key appears in the log.
- A backup made during writes, then restored.
- In a real browser at a plain-HTTP address, with two separate profiles, and at phone width.
- On the server: a container restart and an update both keep the notes, and Vasago stays healthy.

## Documents to update with the build

- **ADR-0001 and ADR-0002:** this option is a deliberate departure from "the server never sees readable notes", for one owner at home.
- **Threat model:** the server and the home network, with the limits above.
- `README.md` and `deploy/README.md`.

## Build order

1. The server: database, password, `/api`, nightly backup, with tests.
2. The app: server store, sign-in, saving through failures.
3. The choice, copying a vault, seeing other devices, corrected texts.
4. Browser tests, documents, then the home server.

Putting it on the server needs the owner once, to set the password.
