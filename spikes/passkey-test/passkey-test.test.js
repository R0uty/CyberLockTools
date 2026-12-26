/* @vitest-environment node */
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { createPasskeys } from './passkeys.js'

const ORIGIN = 'https://rootbook.home.arpa:8443'
const b64 = (data) => Buffer.from(data).toString('base64url')

// A stand-in for a phone or a security key.
function device({ type = 'ec' } = {}) {
  const { publicKey, privateKey } = type === 'ec' ? generateKeyPairSync('ec', { namedCurve: 'P-256' }) : generateKeyPairSync('rsa', { modulusLength: 2048 })
  const id = Buffer.from('0123456789abcdef')
  const client = (kind, challenge, origin = ORIGIN) => Buffer.from(JSON.stringify({ type: kind, challenge, origin, crossOrigin: false }))
  const authData = (flags, name = 'rootbook.home.arpa') => Buffer.concat([createHash('sha256').update(name).digest(), Buffer.from([flags]), Buffer.alloc(4)])
  return {
    create({ challenge }, { origin, flags = 0x5d, name } = {}) {
      const length = Buffer.alloc(2)
      length.writeUInt16BE(id.length)
      return {
        id: b64(id),
        clientData: b64(client('webauthn.create', challenge, origin)),
        authenticatorData: b64(Buffer.concat([authData(flags, name), Buffer.alloc(16), length, id])),
        publicKey: b64(publicKey.export({ format: 'der', type: 'spki' })),
        alg: type === 'ec' ? -7 : -257,
      }
    },
    signIn({ challenge }, { origin, flags = 0x05, name, spoil = false } = {}) {
      const data = client('webauthn.get', challenge, origin)
      const auth = authData(flags, name)
      const signature = sign('sha256', Buffer.concat([auth, createHash('sha256').update(data).digest()]), privateKey)
      if (spoil) auth[36] ^= 1
      return { id: b64(id), clientData: b64(data), authenticatorData: b64(auth), signature: b64(signature) }
    },
  }
}

describe('passkey checks', () => {
  it.each(['ec', 'rsa'])('creates and signs in with an %s key', (type) => {
    const server = createPasskeys({ origin: ORIGIN })
    const phone = device({ type })
    expect(server.create(phone.create(server.createOptions()))).toEqual({ syncable: true, synced: true })
    expect(server.signIn(phone.signIn(server.signInOptions()))).toEqual({ syncable: false, synced: false })
  })

  it.each([
    ['another port', { origin: 'https://rootbook.home.arpa' }, /wrong address/],
    ['another site name', { name: 'home.arpa' }, /another site name/],
    ['no fingerprint, face or PIN', { flags: 0x41 }, /did not check/],
  ])('refuses %s', (_what, change, why) => {
    const server = createPasskeys({ origin: ORIGIN })
    const phone = device()
    expect(() => server.create(phone.create(server.createOptions(), change))).toThrow(why)
    server.create(phone.create(server.createOptions()))
    expect(() => server.signIn(phone.signIn(server.signInOptions(), change))).toThrow(why)
  })

  it('refuses a changed answer, a repeated one, an old one and an unknown passkey', () => {
    let time = 0
    const server = createPasskeys({ origin: ORIGIN, now: () => time })
    const phone = device()
    expect(() => server.signIn(phone.signIn(server.signInOptions()))).toThrow(/does not know/)
    server.create(phone.create(server.createOptions()))
    expect(() => server.signIn(phone.signIn(server.signInOptions(), { spoil: true }))).toThrow(/signature/)
    const answer = phone.signIn(server.signInOptions())
    server.signIn(answer)
    expect(() => server.signIn(answer)).toThrow(/challenge/)
    const late = phone.signIn(server.signInOptions())
    time += 6 * 60 * 1000
    expect(() => server.signIn(late)).toThrow(/challenge/)
    // A challenge given out for signing in is no use for creating.
    expect(() => server.create(phone.create(server.signInOptions()))).toThrow(/challenge/)
    expect(() => server.create(undefined)).toThrow(/missing/)
  })
})

describe('the test server', () => {
  let http
  const logged = []
  beforeAll(async () => {
    http = createServer(createApp({ origin: ORIGIN, log: (text) => logged.push(text) }))
    await new Promise((resolve) => { http.listen(0, '127.0.0.1', resolve) })
  })
  afterAll(() => new Promise((resolve) => { http.close(resolve) }))

  const call = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const req = request({ port: http.address().port, host: '127.0.0.1', method, path, headers: { host: 'rootbook.home.arpa:8443', origin: ORIGIN, ...headers } }, (res) => {
      let text = ''
      res.on('data', (chunk) => { text += chunk })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }))
    })
    req.on('error', reject)
    req.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body))
  })

  it('serves the page with its protections, and only at its own address', async () => {
    const page = await call('GET', '/')
    expect(page.text).toContain('Rootbook passkey test')
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(page.headers['x-frame-options']).toBe('DENY')
    expect(page.headers['strict-transport-security']).toBeUndefined()
    expect((await call('GET', '/', undefined, { host: '192.0.2.1:8443' })).status).toBe(421)
    expect((await call('GET', '/../passkeys.js')).status).toBe(404)
    expect((await call('GET', '/constructor')).status).toBe(404)
  })

  it('runs the whole test and lists what happened', async () => {
    const phone = device()
    const who = { device: 'Phone\n<b>', noWarning: true }
    const created = await call('POST', '/passkey/create', { ...who, attachment: 'platform', ...phone.create((await call('POST', '/passkey/create/options', {})).json()) })
    expect(created.json()).toEqual({ ok: true, detail: 'synced passkey, on this device' })
    const options = async () => (await call('POST', '/passkey/sign-in/options', {})).json()
    expect((await call('POST', '/passkey/sign-in', { ...who, reopened: true, attachment: 'cross-platform', ...phone.signIn(await options()) })).json().ok).toBe(true)
    expect((await call('POST', '/passkey/sign-in', { ...who, ...phone.signIn(await options(), { spoil: true }) })).json().ok).toBe(false)
    await call('POST', '/failed', { ...who, action: 'create', error: 'NotAllowedError: no' })
    const results = (await call('GET', '/results')).json()
    expect(results.map((r) => [r.device, r.action, r.ok, r.detail])).toEqual([
      ['Phone <b>', 'create', true, 'synced passkey, on this device'],
      ['Phone <b>', 'sign in after reopening', true, 'not synced, needed a phone or security key'],
      ['Phone <b>', 'sign in', false, 'Server: the signature is wrong'],
      ['Phone <b>', 'create', false, 'Browser: NotAllowedError: no'],
    ])
    expect(logged).toHaveLength(4)
  })

  it('refuses other sites, oversized and unreadable requests', async () => {
    expect((await call('POST', '/passkey/create/options', {}, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await call('POST', '/failed', 'not json')).status).toBe(400)
    expect((await call('POST', '/failed', 'null')).status).toBe(400)
    expect((await call('POST', '/failed', JSON.stringify({ error: 'x'.repeat(40000) }))).status).toBe(400)
    expect((await call('POST', '/nothing', {})).status).toBe(404)
  })
})

describe('make-certs.sh', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rootbook-ca-'))
  const ca = join(dir, 'ca')
  const env = { ...process.env, RB_CA_PASS: 'only for this test' }
  const openssl = (...args) => execFileSync('openssl', args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const make = () => execFileSync(fileURLToPath(new URL('./make-certs.sh', import.meta.url)), [ca], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  afterAll(() => rmSync(dir, { recursive: true }))

  // A certificate for `san`, signed by the CA as a thief of its key would.
  const forge = (san) => {
    const at = (name) => join(dir, name)
    writeFileSync(at('ext'), `subjectAltName = ${san}\nextendedKeyUsage = serverAuth\n`)
    openssl('req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-subj', '/O=x', '-keyout', at('k'), '-out', at('csr'))
    openssl('x509', '-req', '-days', '1', '-in', at('csr'), '-extfile', at('ext'), '-set_serial', '7', '-CA', join(ca, 'rootbook-ca.crt'), '-CAkey', join(ca, 'ca.key'), '-passin', 'env:RB_CA_PASS', '-out', at('crt'))
    return () => openssl('verify', '-CAfile', join(ca, 'rootbook-ca.crt'), at('crt'))
  }

  it('makes a CA that can vouch for one name only, and keeps it when run again', () => {
    make()
    const root = readFileSync(join(ca, 'rootbook-ca.crt'), 'utf8')
    const leaf = readFileSync(join(ca, 'server/server.crt'), 'utf8')
    expect(readFileSync(join(ca, 'ca.key'), 'utf8')).toContain('ENCRYPTED')
    expect(statSync(join(ca, 'ca.key')).mode & 0o077).toBe(0)
    expect(existsSync(join(ca, 'server/ca.key'))).toBe(false)
    expect(forge('DNS:rootbook.home.arpa')()).toContain('OK')
    for (const san of ['DNS:example.com', 'DNS:home.arpa', 'IP:192.0.2.1', 'IP:2001:db8::1']) expect(forge(san), san).toThrow()

    make()
    expect(readFileSync(join(ca, 'rootbook-ca.crt'), 'utf8')).toBe(root)
    expect(readFileSync(join(ca, 'server/server.crt'), 'utf8')).not.toBe(leaf)
    rmSync(join(ca, 'ca.key'))
    expect(make).toThrow()
  }, 20000)
})
