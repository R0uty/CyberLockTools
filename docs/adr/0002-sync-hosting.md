# ADR-0002: Where accounts and encrypted sync run (phase 3b)

**Status:** Proposed. The owner has answered the four questions (see "Owner's answers") and chose `rootbook.home.arpa:8443`. It stays Proposed until the passkey spike ("Check before building") passes on every device.
**Date:** 2026-12-21 (first draft 2026-12-20)
**Deciders:** r0uty

## Context

ADR-0001 chose a local-first vault with optional end-to-end encrypted sync, and passkeys for sign-in. Phases 0 to 3a are built: the vault lives in the browser, can be locked at rest, backed up to an encrypted file and exported as Markdown. Phase 3b, accounts and sync, needs a server, and the threat model (`docs/security/threat-model.md`, "Phase 3b") names "who runs the server, where, and who pays" as an owner decision, not a code decision.

Today the app is not deployed anywhere: the repo has CI (test, lint, build) and no hosting config. So this choice also decides where the static app is served from.

What end-to-end encryption means for the server, and why it narrows the choice:

- **The server is a dumb store.** It keeps opaque encrypted objects per account, plus a small signed, versioned manifest per vault so a client notices rollback or deletion (threat model). It never decrypts, searches or indexes notes.
- **It needs four things:** passkey (WebAuthn) registration and sign-in, a session token, put/get/list of encrypted objects, and a compare-and-swap write of the manifest so two devices cannot silently overwrite each other.
- **It stays small.** A pentester's vault is mostly text: tens of megabytes, not gigabytes. Traffic is bursty autosaves.

## Owner's answers (2026-12-21)

1. **Who is sync for?** Just the owner, across their own devices. No public sign-up, no team, no billing.
2. **Is a US host acceptable?** Yes, since only ciphertext would reach it. Now moot: the owner chose no third-party host at all (answer 3).
3. **Budget and host:** not Cloudflare. Rootbook runs on the owner's own home server, the machine that already runs vasago, in its own Docker container on its own port. No monthly bill beyond that machine.
4. **Reach and domain:** home LAN only, nothing exposed to the internet. A local name with the owner's own certificate authority (CA) installed on each device. The owner chose **`https://rootbook.home.arpa:8443`** (`home.arpa` is reserved for home networks by RFC 8375; unlike `.local`, it does not clash with mDNS).

**Confirmed by the owner on 2026-12-26:** one container serves both the static app and the sync API, from **one origin** (one scheme, name and port). One origin keeps the existing CSP (`connect-src 'self'`) working and avoids CORS.

**Update, 2026-12-26: the app alone already runs there, over plain HTTP.** The owner asked for it on the home network without HTTPS. It is one container on port 3002 (see [`deploy`](../../deploy/README.md)). The owner then chose an option to keep notes there too, in SQLite behind a password, **readable by the server and not encrypted on the way**. That is a deliberate departure from "the server never decrypts notes", for one owner at home; encrypted sync stays the better answer for confidential client work. It does not replace the decision below: passkeys and browser encryption need HTTPS, so sync as planned cannot run at that address. Whether to move to HTTPS for sync is the owner's call.

## Decision

**Run Rootbook, app and sync API, in one Docker container on the home server next to vasago, reachable on the home LAN only, over HTTPS on a local name signed by the owner's own CA. Registration closes after the owner's account exists.**

- **Inside the container:** a small Node server (the API in "Shape of the server"), SQLite for the account, passkeys and manifests, encrypted objects as files on a mounted volume, and a reverse proxy (Caddy) that terminates TLS, serves the built static app and sets the security headers (see "HTTP security headers").
- **Network:** the container publishes one port, bound explicitly to the server's LAN address (for example `192.168.1.10:8443:8443` with the server's real LAN address, not `8443:8443`). Docker writes its own iptables rules, so a published port skips ufw-style host firewall rules; binding to the LAN address is what keeps it off any other interface. The router forwards nothing to it.
- **Name:** the LAN's DNS (router or local resolver) points the chosen name at the server. The name and port together are the origin, and the origin must not change (see "Consequences").
- **Certificates:** a private root CA, **name-constrained** to the chosen name (or to `home.arpa`) so a leaked key cannot impersonate other sites, with its private key kept off the server (only the leaf certificate and its key go into the container). The root is installed on each device that syncs.
- **Accounts:** one owner account. The first registration needs a one-time setup token printed in the container's log at first start; after that, `/passkey/register/*` accepts new passkeys only from a signed-in session (to add a second device). A LAN is not a trust boundary: guests and IoT devices share it.
- **Passkeys:** our own WebAuthn server side with a standard library (SimpleWebAuthn), relying-party id = the chosen name.
- **Backups:** the data volume is ciphertext plus SQLite, so copying it to the owner's usual backup target leaks nothing readable. The server is still a single copy until that is set up.

### Check before building

Passkeys with a private CA on a LAN name are expected to work (a WebAuthn relying party needs a secure context and a domain name, not a public CA), but this is **not yet verified on the owner's devices**. Before phase 3b is built, spike it: serve a test page from the container under the chosen name, and register and use a passkey from every browser and phone that will sync. Known friction: iOS needs the user-installed root to be switched on under Settings → General → About → Certificate Trust Settings; Android apps and some browsers ignore user-installed CAs. If a device fails, the fallback is a subdomain of a public domain the owner owns, resolving only on the LAN, with a Let's Encrypt certificate from a DNS-01 challenge (nothing exposed).

The test page, certificate script and steps are in [`spikes/passkey-test`](../../spikes/passkey-test/README.md) (2026-12-26). They work in Chrome 159 on Linux with a virtual passkey; **no real device has been tested yet**. The page is served by Node alone, without the Caddy proxy planned for the real container.

## Options considered

Prices are from third-party summaries checked on 2026-12-20 against the vendors' own pages where possible.

### Chosen: own home server, Docker, LAN only

| Dimension | Assessment |
|---|---|
| Cost | Nothing new: the machine already runs vasago. |
| Upkeep | Ours, but small: image updates, the volume's backup, renewing the leaf certificate. No internet exposure, so no DDoS or abuse handling. |
| Passkeys | Our own WebAuthn code. Depends on each device trusting the private CA (see "Check before building"). |
| Privacy | Best possible: no third party holds anything, not even ciphertext or connection metadata. |
| Reach | Home LAN only. No sync while away; devices sync when they are back home. |
| Lock-in | None. Plain Node, SQLite and files. |

### A. Cloudflare: Pages, Workers, R2 and Durable Objects (rejected)

The first draft's recommendation: $0 on the Free plan, no machine to patch, a Durable Object per account for compare-and-swap. **Rejected by the owner**, who wants Rootbook on their own hardware. It would also have shown Cloudflare the owner's IP addresses and sync timing. It stays the obvious choice if sync ever has to be public; the portable API keeps that move cheap.

### B. Supabase: Postgres, Storage and Auth (rejected)

Free plan pauses after a week idle and has no backups; Pro is $25 a month. Its strengths (server-side queries, auth, a database) are what end-to-end encryption forbids us to use, its passkeys are still beta, and it pulls toward ADR-0001's rejected option B (server-side notes).

### C. Rented VPS, public (rejected)

A Hetzner CX22-class VPS for about €4 to €5 a month, running the same server as the chosen option, open to the internet. Rejected: it costs money for reach the owner does not need, and being public brings OS patching, abuse and DDoS work. It is the natural next step if sync must work away from home and a VPN is not wanted.

### D. No server: sync to storage the user already has (rejected)

The app writes encrypted objects straight to the user's own WebDAV, Nextcloud or S3 bucket. Rejected: browsers block cross-origin requests unless the storage sends CORS headers, which Nextcloud's WebDAV does not by default, and it drops the passkey accounts ADR-0001 asked for.

## Shape of the server (whichever host)

Kept identical across hosts so moving is cheap. This is why switching from the first draft's Cloudflare recommendation to a home server changes no client code:

- `POST /passkey/register/*`, `POST /passkey/login/*`: WebAuthn ceremonies; a session token on success.
- `PUT /objects/:id`, `GET /objects/:id`, `GET /objects?since=`: opaque encrypted objects, ids random, never derived from paths.
- `PUT /manifest/:vault` with `If-Match: <version>`: the signed, versioned manifest; a stale version is refused (409), so two devices never overwrite each other unnoticed.
- No endpoint reads, searches or decrypts content. The server stores what it is given and the account it belongs to.

On this host, compare-and-swap of the manifest is a single SQLite transaction (`UPDATE … WHERE version = ?`), so it needs no Durable Object.

## HTTP security headers

The app sets `frame-ancestors 'none'` (in its Content-Security-Policy) and `X-Frame-Options: DENY` through `<meta>` tags in `index.html`. **Browsers ignore both in a meta tag**: they are only honoured as real HTTP response headers. `X-Content-Type-Options` is also ignored in meta. The `headers` block in `vite.config.js` sets some of them, but only for `vite preview`, not for a deployed build. So today, nothing stops another site from framing Rootbook (clickjacking).

The reverse proxy in the container sends these on every response:

```
Content-Security-Policy: <the policy from index.html>, including frame-ancestors 'none'
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=()
Strict-Transport-Security: max-age=31536000
```

For example, in a Caddyfile:

```
rootbook.home.arpa:8443 {
	tls /certs/rootbook.crt /certs/rootbook.key
	header {
		Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; worker-src 'self' blob:"
		X-Frame-Options "DENY"
		X-Content-Type-Options "nosniff"
		Referrer-Policy "strict-origin-when-cross-origin"
		Permissions-Policy "camera=(), microphone=(), geolocation=()"
		Strict-Transport-Security "max-age=31536000"
	}
	@api path /passkey/* /objects /objects/* /manifest/*
	handle @api {
		reverse_proxy 127.0.0.1:3000
	}
	handle {
		root * /srv/rootbook
		try_files {path} /index.html
		file_server
	}
}
```

Notes:

- `X-Frame-Options` is the fallback for old browsers; `frame-ancestors` is the one modern browsers follow.
- If the CSP is sent both as a header and in the meta tag, the browser enforces both, and a request must pass both policies. Keep the two the same: either generate the header from `index.html` at build time, or drop the meta CSP once the header is in place. Leave the meta tag for `npm run dev`, which has no proxy.
- `connect-src 'self'` works only because the app and API share one origin. If they are ever split, the CSP must name the API origin.
- Check after deploying: `curl -sI https://rootbook.home.arpa:8443/` (with the CA trusted) must show the headers, and a test page on another origin must fail to frame the app.

## Consequences

- **The origin is permanent, and it is more than the name.** The browser keys passkeys to the name, and keys the local vault (IndexedDB) to the whole origin: scheme, name and **port**. Changing either the name or the port later locks out every passkey and makes every browser's local vault look empty at the new address. The same applies now: notes kept in Rootbook at `localhost` or any other address will not appear at the new origin. The path across is the existing encrypted backup (phase 3a): back up at the old origin, restore at the new one. Choose the name and port once.
- **No sync away from home.** Devices sync when they are on the home LAN. If that becomes a problem, add a VPN (for example WireGuard or Tailscale) to the home network rather than exposing the server.
- **The private CA is a powerful key.** Any device that trusts it will believe any certificate it signs, within its name constraint. Keep its key offline, not on the server.
- **One owner, one copy.** Account recovery (losing the only passkey) is still the next design question, and does not depend on the host. Until the data volume is backed up somewhere else, a dead disk loses the server copy (each device still has its own local vault).
- **Easier:** no bills, no third party, no internet-facing service to defend.
- **Revisit when:** sync must work away from home (VPN first, then option C or A); phase 4 team vaults arrive (LAN-only and a single owner account no longer fit).

## Still open

1. The passkey spike on every device that will sync ("Check before building").
2. Whether the owner still wants sync over HTTPS, now that the app runs over plain HTTP.
3. Accept this ADR, once both are settled.

## Sources

- [RFC 8375: Special-use domain `home.arpa.`](https://www.rfc-editor.org/rfc/rfc8375)
- [Web Authentication Level 3, relying party identifier](https://www.w3.org/TR/webauthn-3/#relying-party-identifier)
- [MDN: CSP `frame-ancestors`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/frame-ancestors) (not supported in `<meta>`) and [`X-Frame-Options`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Frame-Options) (no effect in `<meta>`)
- [Docker: packet filtering and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/) (published ports and ufw)
- [Apple: trust manually installed certificate profiles in iOS](https://support.apple.com/en-us/102390)
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/) and [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Supabase pricing 2026, nocode.mba](https://www.nocode.mba/articles/supabase-pricing) and [Passkeys for Supabase Auth (Beta)](https://supabase.com/changelog/46458-passkeys-for-supabase-auth-beta)
- [Hetzner CX22 in 2026, deployhandbook.com](https://deployhandbook.com/pricing/hetzner)
- [Nextcloud WebDAV and CORS, nextcloud/server#3131](https://github.com/nextcloud/server/issues/3131)
