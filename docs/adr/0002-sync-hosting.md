# ADR-0002: Where accounts and encrypted sync run (phase 3b)

**Status:** Proposed. Waiting on the owner's choice (see "Decisions for the owner").
**Date:** 2026-12-20
**Deciders:** r0uty

## Context

ADR-0001 chose a local-first vault with optional end-to-end encrypted sync, and passkeys for sign-in. Phases 0 to 3a are built: the vault lives in the browser, can be locked at rest, backed up to an encrypted file and exported as Markdown. Phase 3b, accounts and sync, needs a server, and the threat model (`docs/security/threat-model.md`, "Phase 3b") names "who runs the server, where, and who pays" as an owner decision, not a code decision.

Today the app is not deployed anywhere: the repo has CI (test, lint, build) and no hosting config. So this choice also decides where the static app is served from.

What end-to-end encryption means for the server, and why it narrows the choice:

- **The server is a dumb store.** It keeps opaque encrypted objects per account, plus a small signed, versioned manifest per vault so a client notices rollback or deletion (threat model). It never decrypts, searches or indexes notes.
- **It needs four things:** passkey (WebAuthn) registration and sign-in, a session token, put/get/list of encrypted objects, and a compare-and-swap write of the manifest so two devices cannot silently overwrite each other.
- **It stays small.** A pentester's vault is mostly text: tens of megabytes, not gigabytes. Traffic is bursty autosaves.

## Options

Prices are from third-party summaries checked on 2026-12-20 against the vendors' own pages where possible; check the vendor's page before paying anything.

### A. Cloudflare: Pages, Workers, R2 and Durable Objects (recommended)

The static app on Pages; one Worker for the API; one Durable Object per account to serialise manifest writes (it gives compare-and-swap for free); encrypted objects in R2.

| Dimension | Assessment |
|---|---|
| Cost | $0 on the Free plan while usage stays small (100,000 Worker requests a day; R2 includes 10 GB and 1 million writes a month). Past a Free limit, requests fail rather than bill. Workers Paid is a $5 a month minimum, which covers 10 million requests. R2 is $0.015 per GB-month, $4.50 per million writes, and no charge for downloads. |
| Rough scale | 100 active users, 500 autosaves a day each, 50 MB each: about 1.5 million writes and 5 GB a month. On Workers Paid that is the $5 minimum plus about $2.25 for writes past R2's included million: around $7 a month. |
| Upkeep | No server to patch or back up. Deploys from CI. |
| Passkeys | Not built in. We write the WebAuthn server side with a standard library (SimpleWebAuthn runs on Workers). About a few hundred lines, and it is ours to get right. |
| Privacy | Cloudflare holds only ciphertext, but sees account ids, object sizes, timing and IP addresses, like any host would. US company. An R2 bucket can be pinned to the EU jurisdiction; the Worker itself runs wherever the user connects. |
| Lock-in | The Workers and Durable Objects APIs are Cloudflare's own. Kept small (see "Shape of the server") the API can be ported to a plain Node server in days. |

### B. Supabase: Postgres, Storage and Auth

| Dimension | Assessment |
|---|---|
| Cost | Free plan pauses a project after a week without activity, which breaks sync for anyone who goes on holiday, and has no backups. Pro is $25 a month plus usage. |
| Upkeep | Managed. Row-level security rules are the main thing to get wrong. |
| Passkeys | Built in since May 2026, but marked beta and experimental: the API "may change without notice". |
| Privacy | Same as A: ciphertext only, metadata visible. |
| Lock-in | Low for data (it is Postgres); medium for auth. |

The strength of Supabase is server-side queries, auth and a database, and end-to-end encryption throws most of that away: the server cannot read what it stores. We would pay $25 a month for features we must not use, and its pull is towards ADR-0001's rejected option B (server-side notes).

### C. Self-hosted: a small VPS running our own server

A Hetzner CX22-class VPS (2 vCPU, 4 GB, 40 GB disk, 20 TB traffic) for roughly €4 to €5 a month, running a small Node server, SQLite for accounts and manifests, files on disk for objects, Caddy for HTTPS.

| Dimension | Assessment |
|---|---|
| Cost | Flat €4 to €5 a month, plus backups (about 20% more) and a domain. |
| Upkeep | Ours: OS updates, backups, disk alerts, restarts, abuse and DDoS. This is the real cost. |
| Passkeys | Same as A: our own WebAuthn code with a standard library. |
| Privacy | Best control: EU data centre, no third party but the VPS provider, and we choose what is logged. |
| Lock-in | None. Users who distrust any host could run the same server themselves, which suits a security audience. |

### D. No server: sync to storage the user already has

The app writes encrypted objects straight to the user's own WebDAV, Nextcloud or S3 bucket. No accounts, no passkeys, nothing to host.

| Dimension | Assessment |
|---|---|
| Cost | $0 for us. |
| Upkeep | None for us; setup for every user. |
| Blocker | Browsers block cross-origin requests unless the storage sends CORS headers, and Nextcloud's WebDAV does not by default. Most users would have to edit their server or proxy config, which rules it out as the main path. S3-compatible buckets can enable CORS, but asking users to make access keys is a steep start. |
| Fit | Drops the passkey accounts ADR-0001 asked for; conflicts on dumb storage are ours to handle. |

## Recommendation

**A, Cloudflare, behind a server API small enough to self-host later (C).** For a solo maintainer, A costs nothing until people use it, has no machine to patch, and never bills for downloads. End-to-end encryption already makes the host untrusted, so a big third party holding ciphertext is acceptable under the threat model. Keeping the API to a handful of calls keeps the door open to C, for the owner later or for users who want their own server.

B costs more for features end-to-end encryption forbids, and its passkeys are still beta. C is the right second step, not the first: the money saved is less than the upkeep. D fails on CORS for most people; it can return later as an extra target for advanced users.

## Shape of the server (whichever host)

Kept identical across hosts so moving is cheap:

- `POST /passkey/register/*`, `POST /passkey/login/*`: WebAuthn ceremonies; a session token on success.
- `PUT /objects/:id`, `GET /objects/:id`, `GET /objects?since=`: opaque encrypted objects, ids random, never derived from paths.
- `PUT /manifest/:vault` with `If-Match: <version>`: the signed, versioned manifest; a stale version is refused (409), so two devices never overwrite each other unnoticed.
- No endpoint reads, searches or decrypts content. The server stores what it is given and the account it belongs to.

## Decisions for the owner

These change what gets built, so they are yours:

1. **Who is it for at first?** Just you across your own devices, a few colleagues, or anyone who signs up. Public sign-up brings abuse limits, terms, a privacy policy and support.
2. **Is a US host acceptable for your clients?** Only ciphertext and connection metadata reach it, but some engagement NDAs or EU clients care where data sits at all. If that rules out US providers, choose C in an EU data centre.
3. **Budget:** is "$0 until it grows, then roughly $5 to $10 a month" (A) fine, or would you rather pay a flat €5 a month and run the machine yourself (C)?
4. **Domain:** sync and passkeys need a stable domain (passkeys are tied to it, and changing it later locks people out). Do you have one for Rootbook?

Account recovery without giving the server a way in (threat model) is the next design question once the host is chosen; it does not depend on which host.

## Sources

- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/) and [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Cloudflare Workers pricing 2026, devshot.co](https://devshot.co/blog/cloudflare-workers-pricing) and [startupcredits.fyi](https://startupcredits.fyi/blog/cloudflare-pricing/)
- [Supabase pricing 2026, nocode.mba](https://www.nocode.mba/articles/supabase-pricing) and [pogan-cristian.com](https://www.pogan-cristian.com/supabase-free-plan-limits)
- [Passkeys for Supabase Auth (Beta), Supabase changelog](https://supabase.com/changelog/46458-passkeys-for-supabase-auth-beta) and [passkeys guide](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/auth/passkeys.mdx)
- [Hetzner CX22 in 2026, bex.co](https://bex.co/blog/2026/08/23/hetzner-cx22-vs-ax41-cloud-vm-vs-bare-metal-paas) and [deployhandbook.com](https://deployhandbook.com/pricing/hetzner)
- [Nextcloud WebDAV and CORS, nextcloud/server#3131](https://github.com/nextcloud/server/issues/3131) and [Nextcloud forum](https://help.nextcloud.com/t/accessing-files-with-a-js-webapp-hosted-on-another-domain-by-webdav-or-any-other-mean-is-it-possible/181932)
