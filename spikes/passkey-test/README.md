# Passkey test for the home server

Answers one question before sync is built (ADR-0002, "Check before building"): will every device you want to sync create and use a passkey at `https://rootbook.home.arpa:8443`, with a certificate from your own CA?

It is a throwaway page. It holds no notes, keeps results in memory only, and is not part of the app. The real server will use a maintained passkey library; this one has no dependencies so there is nothing to install.

You need: the home server with Docker, a way to add a name to your home DNS, and each device in hand.

## 1. Make the certificates (on your own computer)

```bash
./make-certs.sh
```

It asks for a new passphrase and writes `~/rootbook-ca`:

| File | Goes to |
|---|---|
| `rootbook-ca.crt` | every device that will sync |
| `server/` (certificate and key) | the server |
| `ca.key` | nowhere: keep it off the server, with a backup |

Note the fingerprint it prints. The CA can only vouch for `rootbook.home.arpa`, so it cannot be used to fake any other site. If the test passes, the real Rootbook can use the same CA and your devices need no second round. The server's certificate lasts 397 days; run the script again to renew it.

## 2. Add the name to your home DNS

In your router or local DNS server (Pi-hole, AdGuard Home and similar), point `rootbook.home.arpa` at the server's LAN address, and give the server a fixed address. Phones have no hosts file, so this has to be real DNS. Check from another computer:

```bash
nslookup rootbook.home.arpa
```

Do not forward any port on the router.

## 3. Start the page (on the server)

Copy this folder to the server, and copy the contents of `~/rootbook-ca/server/` into a `certs` folder inside it. Then, in this folder, create a file named `.env` with the server's LAN address and your user and group ids there (`id -u` and `id -g`):

```
LAN_IP=192.168.1.10
RB_UID=1000
RB_GID=1000
```

```bash
docker compose up -d
```

The page is only reachable on that address. If the certificate files cannot be read, `RB_UID` is not the user who owns them.

## 4. Trust the CA on each device

Move `rootbook-ca.crt` over by USB, AirDrop or your password manager, and compare the fingerprint before trusting it. Menu names vary a little by version.

- **iPhone, iPad:** open the file, then install the profile in Settings. Then also turn it on under Settings → General → About → Certificate Trust Settings. Without that second step it is not trusted for websites.
- **Mac:** open the file in Keychain Access, add it, open its entry and set Trust to "Always Trust".
- **Windows:** open the file → Install Certificate → Current User → "Trusted Root Certification Authorities".
- **Android:** Settings → Security & privacy → More security settings → Encryption & credentials → Install a certificate → CA certificate. **This is the least certain device:** sources disagree on whether Chrome there accepts a CA you add yourself, so a failure is a useful answer.
- **Linux, Chrome:** the newer folder is `~/.local/share/pki/nssdb`; use `~/.pki/nssdb` instead if that one already exists. `certutil` is in the package `nss`, `nss-tools` or `libnss3-tools`.

  ```bash
  certutil -d sql:$HOME/.local/share/pki/nssdb -A -t "C,," -n "Rootbook home CA" -i rootbook-ca.crt
  ```

- **Firefox on a computer:** it can keep its own list. Settings → Privacy & Security → allow it to trust third-party root certificates you install, or import the file under Certificates → View Certificates → Authorities.

Restart the browser afterwards.

## 5. Run the test

On every device, in every browser you will use, open <https://rootbook.home.arpa:8443> and follow the four steps. **If you see a certificate warning, stop there**: go back to step 4 instead of clicking past it.

The page lists results from all devices. A device passes when Create, Sign in, and Sign in after reopening all say "Worked". Details says where the passkey was: "needed a phone or security key" means that device cannot do it alone, so you would need the other one for every sign-in.

**A Linux desktop usually has no built-in passkeys.** Chrome may offer Google Password Manager if you are signed in to it; otherwise use a phone through the QR code (both need Bluetooth) or a security key with a PIN.

Results are also in the log:

```bash
docker compose logs
```

Restarting the container forgets the results and the passkeys.

## If something fails

| What you see | Likely cause |
|---|---|
| The address cannot be found | The device is not using your home DNS. Try with VPN, iCloud Private Relay, Android's Private DNS and the browser's "secure DNS" off, and mobile data off. |
| Certificate warning | The CA is not trusted on that device, or in that browser (step 4). |
| "Open https://… instead" | The page was opened by IP address or another name. |
| `NotAllowedError` | Cancelled, timed out, or no passkey for this site on the device. Check that it has a screen lock and a password manager that is turned on. On Linux, see the note in step 5. |
| "does not know that passkey" | The container restarted. Create the passkey again. |

If one device cannot pass, the fallback in ADR-0002 is a name under a public domain you own, with a Let's Encrypt certificate, still only reachable at home.

## 6. Clean up

```bash
docker compose down
```

Delete the passkey named "Rootbook passkey test" on each device: it is stored under the same name the real Rootbook will use, and would be offered there. If you give up on this address, also remove the CA from each device.

## Sources

[Apple: trust manually installed certificates](https://support.apple.com/en-us/102390) and [certificate requirements](https://support.apple.com/en-us/103769) · [Pixel: certificates](https://support.google.com/pixelphone/answer/2844832) · [Chromium: certificates on Linux](https://chromium.googlesource.com/chromium/src/+/HEAD/docs/linux/cert_management.md) · [Firefox: certificate authorities](https://support.mozilla.org/en-US/kb/setting-certificate-authorities-firefox)
