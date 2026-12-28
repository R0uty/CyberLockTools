# Rootbook on the home server

The app in its own container, over plain HTTP on port 3002, for the home network only. Notes stay in each browser unless you set a password on the server; then each browser can choose to keep them there instead.

## Set it up

On the server, once. The folder holds the notes and must belong to user 1000:

```bash
mkdir -p -m 700 ~/rootbook/data
```

Copy `deploy/compose.yaml` to `~/rootbook/`, then follow "Update it".

## Update it

On the computer with this repository:

```bash
npm run build
npm run build:server
docker build --pull=false -f deploy/Dockerfile -t rootbook:latest .
docker save rootbook:latest | gzip -1 | ssh USER@SERVER 'gunzip | docker load'
ssh USER@SERVER 'cd ~/rootbook && docker compose up -d'
```

The build needs the `node:22` image and downloads nothing else. Notes are not touched by an update.

## Keep notes on the server

Set the password, on the server. It is asked for twice and not shown:

```bash
docker exec -it rootbook-web-1 node /app/server.js set-password
```

Then reload Rootbook in the browser and choose **Notes are kept in: Home server** in the left column. **Copy this vault to the server** copies a browser vault there; the original stays.

- Use at least 12 characters, and a password you use nowhere else: it crosses the home network unencrypted, and so do the notes.
- The same command changes a forgotten password. Every browser then has to sign in again; the notes stay.
- Anyone with access to the server can read the notes, in the database and in its copies.

## Backups

Every night after 03:00 UTC the server writes a complete copy to `~/rootbook/data/backups/notes-DATE.db` and keeps the newest 14. A missed night is made up at the next start. A failure shows in `docker logs rootbook-web-1` and in the app's left column. The copies are on the same disk as the notes, so keep a second set on another computer:

```bash
node deploy/copyBackups.js install USER@SERVER
```

Run this on that computer (Linux with systemd and Node 22, and an SSH key that needs no typed passphrase). Every four hours, and after a start, it fetches the backups it does not have yet into `~/Backups/rootbook`, checks each one, and keeps the newest 60. When the newest copy is more than three days old it shows a desktop warning once a day.

- These files are not encrypted: whoever can read them can read the notes.
- See what it did: `journalctl --user -u rootbook-backup-copy`. Copy now: `systemctl --user start rootbook-backup-copy`.
- Run `install` again after changing the script or moving the server.
- Turn it off: `systemctl --user disable --now rootbook-backup-copy.timer`. The copies stay.

To use one of these copies, first send it back: `scp ~/Backups/rootbook/notes-DATE.db USER@SERVER:rootbook/data/backups/`

To put a copy back, on the server:

```bash
cd ~/rootbook
docker compose down
mkdir data/before-restore
mv data/notes.db* data/before-restore/
cp data/backups/notes-DATE.db data/notes.db
docker compose up -d
```

This moves `notes.db-wal` and `notes.db-shm` away too, if they are there. They belong to the old database and would damage the restored one. The password and signed-in browsers are part of the copy, so they go back to that day as well; a copy from before the password was set needs `set-password` again. Reload Rootbook in every browser afterwards, and delete `data/before-restore` once all is well.

## Good to know

- **Keep the address the same.** Browsers tie their own notes to the exact address, port included. Reserve the server's address in the router, or notes kept in a browser will seem to be gone when it changes.
- **Home only:** never forward port 3002 on the router. As a second guard, the server refuses visitors whose address is not a private one.
- **No HTTPS means no lock and no encrypted backups:** browsers offer encryption only over HTTPS or on localhost. The app hides both there; use **Export as Markdown** to keep a copy. That file is not encrypted.
- **The connection is not protected.** Someone on the home network able to tamper with traffic could change the app on its way to a browser, and so read even the notes kept in that browser.
- **Moving notes from another address:** use **Export as Markdown** there, unzip the file, then **Import…** the folder here. A `.rootbook` backup cannot be opened over plain HTTP. Trash and history do not come along.
- **Encrypted sync will need HTTPS** (passkeys do too), so it will come with a new address. See [ADR-0002](../docs/adr/0002-sync-hosting.md).

Stop it with `docker compose down` in `~/rootbook`. The notes stay in `data`.
