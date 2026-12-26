# Rootbook on the home server

The app in its own container, over plain HTTP on port 3002, for the home network only. The server stores nothing: **notes stay in each browser**, and there is no sync.

## Update it

On the computer with this repository:

```bash
npm run build
docker build --pull=false -f deploy/Dockerfile -t rootbook:latest .
docker save rootbook:latest | gzip -1 | ssh USER@SERVER 'gunzip | docker load'
ssh USER@SERVER 'cd ~/rootbook && docker compose up -d'
```

The first time, also copy `deploy/compose.yaml` to `~/rootbook/` on the server. The build needs the `node:22` image and downloads nothing else.

## Good to know

- **Keep the address the same.** Browsers tie notes to the exact address, port included. Reserve the server's address in the router, or notes will seem to be gone when it changes.
- **Home only:** never forward port 3002 on the router. As a second guard, the server refuses visitors whose address is not a private one.
- **No HTTPS means no lock and no encrypted backups:** browsers offer encryption only over HTTPS or on localhost. The app hides both there; use **Export as Markdown** to keep a copy. That file is not encrypted.
- **The connection is not protected either.** Notes are never sent over it, but someone on the home network able to tamper with traffic could change the app on its way to a browser, and so read the notes there.
- **Moving notes from another address:** use **Export as Markdown** there, unzip the file, then **Import…** the folder here. A `.rootbook` backup cannot be opened over plain HTTP. Trash and history do not come along.
- **Sync will need HTTPS** (passkeys do too), so it will come with a new address. See [ADR-0002](../docs/adr/0002-sync-hosting.md).

Stop it with `docker compose down` in `~/rootbook`.
