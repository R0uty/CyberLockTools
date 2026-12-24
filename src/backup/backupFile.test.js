import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  DEFAULT_ITERATIONS,
  MAX_BACKUP_BYTES,
  MIN_PASSPHRASE,
  encryptBackup,
  decryptBackup,
  passphraseProblem,
} from './backupFile.js'

const PW = 'correct horse battery'
const FAST = { iterations: 100000 }
const payload = {
  vault: { name: 'Secret Engagement Alpha', kind: 'engagement', createdAt: '2026-01-01T00:00:00.000Z' },
  notes: [
    { path: 'recon/hidden-host.md', body: 'nmap results', createdAt: 'a', updatedAt: 'b' },
    { path: 'loot/creds.md', body: 'ünïcode ✓', createdAt: 'a', updatedAt: 'b' },
  ],
  exportedAt: '2026-12-17T00:00:00.000Z',
}

const b64bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const bytesB64 = (u) => btoa(String.fromCharCode(...u))
const header = (over = {}) => ({
  format: 'rootbook-backup',
  version: 1,
  kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 100000, salt: bytesB64(new Uint8Array(16)) },
  cipher: { name: 'AES-GCM', iv: bytesB64(new Uint8Array(12)) },
  data: 'AAAA',
  ...over,
})
const rejects = async (p, code) => {
  const err = await p.then(() => null, (e) => e)
  expect(err).toBeInstanceOf(Error)
  expect(err.code).toBe(code)
  return err
}

afterEach(() => vi.restoreAllMocks())

describe('constants', () => {
  it('exports the spec values', () => {
    expect(BACKUP_FORMAT).toBe('rootbook-backup')
    expect(BACKUP_VERSION).toBe(2)
    expect(DEFAULT_ITERATIONS).toBe(600000)
    expect(MAX_BACKUP_BYTES).toBe(250 * 1024 * 1024)
    expect(MIN_PASSPHRASE).toBe(12)
  })
})

describe('encryptBackup / decryptBackup', () => {
  it('round trips a payload larger than one base64 chunk', async () => {
    const big = { ...payload, notes: [{ path: 'big.md', body: 'x'.repeat(100 * 1024), createdAt: '', updatedAt: '' }] }
    const text = await encryptBackup(big, PW, FAST)
    expect(JSON.parse(text).data.length).toBeGreaterThan(0x8000 * 2)
    expect(await decryptBackup(text, PW)).toEqual(big)
  })

  it('round trips', async () => {
    const text = await encryptBackup(payload, PW, FAST)
    expect(await decryptBackup(text, PW)).toEqual(payload)
  })

  it('writes a well-formed header and leaks no plaintext', async () => {
    const text = await encryptBackup(payload, PW, FAST)
    const f = JSON.parse(text)
    expect(Object.keys(f)).toEqual(['format', 'version', 'kdf', 'cipher', 'data'])
    expect(f.format).toBe('rootbook-backup')
    expect(f.version).toBe(1)
    expect(f.kdf).toMatchObject({ name: 'PBKDF2', hash: 'SHA-256', iterations: 100000 })
    expect(b64bytes(f.kdf.salt)).toHaveLength(16)
    expect(f.cipher.name).toBe('AES-GCM')
    expect(b64bytes(f.cipher.iv)).toHaveLength(12)
    expect(text).not.toContain('hidden-host')
    expect(text).not.toContain('Secret Engagement')
  })

  it('uses fresh salt and iv each time', async () => {
    const a = JSON.parse(await encryptBackup(payload, PW, FAST))
    const b = JSON.parse(await encryptBackup(payload, PW, FAST))
    expect(a.kdf.salt).not.toBe(b.kdf.salt)
    expect(a.cipher.iv).not.toBe(b.cipher.iv)
    expect(a.data).not.toBe(b.data)
  })

  it('uses 600000 iterations by default', async () => {
    const f = JSON.parse(await encryptBackup(payload, PW))
    expect(f.kdf.iterations).toBe(600000)
  })

  it('rejects iteration counts decryptBackup would refuse', async () => {
    await expect(encryptBackup(payload, PW, { iterations: 99999 })).rejects.toBeInstanceOf(RangeError)
    await expect(encryptBackup(payload, PW, { iterations: 10000001 })).rejects.toBeInstanceOf(RangeError)
    await expect(encryptBackup(payload, PW, { iterations: 1.5e5 + 0.5 })).rejects.toBeInstanceOf(RangeError)
  })

  it('wrong passphrase gives BAD_PASSPHRASE with the spec copy', async () => {
    const text = await encryptBackup(payload, PW, FAST)
    const err = await rejects(decryptBackup(text, 'another passphrase'), 'BAD_PASSPHRASE')
    expect(err.message).toBe('Wrong passphrase, or the file is damaged.')
  })

  it('detects tampering', async () => {
    const text = await encryptBackup(payload, PW, FAST)
    const f = JSON.parse(text)

    const iter = structuredClone(f)
    iter.kdf.iterations = 100001
    await rejects(decryptBackup(JSON.stringify(iter), PW), 'BAD_PASSPHRASE')

    const iv = structuredClone(f)
    iv.cipher.iv = iv.cipher.iv.slice(0, -1) + (iv.cipher.iv.endsWith('A') ? 'B' : 'A')
    await rejects(decryptBackup(JSON.stringify(iv), PW), 'BAD_PASSPHRASE')

    const data = structuredClone(f)
    const bytes = b64bytes(data.data)
    bytes[0] ^= 1
    data.data = bytesB64(bytes)
    await rejects(decryptBackup(JSON.stringify(data), PW), 'BAD_PASSPHRASE')
  })

  it('treats a decrypted non-object as BAD_PASSPHRASE', async () => {
    // Build a validly encrypted file whose plaintext is a JSON array.
    const text = await encryptBackup([1, 2], PW, FAST)
    await rejects(decryptBackup(text, PW), 'BAD_PASSPHRASE')
  })

  it('NFC-normalises the passphrase', async () => {
    const pw = 'pässwört-ünïcode'
    const text = await encryptBackup(payload, pw.normalize('NFC'), FAST)
    expect(await decryptBackup(text, pw.normalize('NFD'))).toEqual(payload)
  })

  it('encryptBackup rejects a weak passphrase', async () => {
    await rejects(encryptBackup(payload, 'short', FAST), 'WEAK_PASSPHRASE')
  })
})

describe('header validation', () => {
  const cases = {
    'not json': 'hello',
    'empty object': '{}',
    'json null': 'null',
    'json array': '[]',
    'other format': JSON.stringify({ format: 'other' }),
    'short salt': JSON.stringify(header({ kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 100000, salt: bytesB64(new Uint8Array(8)) } })),
    'bad iv length': JSON.stringify(header({ cipher: { name: 'AES-GCM', iv: bytesB64(new Uint8Array(8)) } })),
    'iterations too low': JSON.stringify(header({ kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 50, salt: bytesB64(new Uint8Array(16)) } })),
    'iterations too high': JSON.stringify(header({ kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 10000001, salt: bytesB64(new Uint8Array(16)) } })),
    'non-integer iterations': JSON.stringify(header({ kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 100000.5, salt: bytesB64(new Uint8Array(16)) } })),
    'kdf argon2': JSON.stringify(header({ kdf: { name: 'Argon2id', hash: 'SHA-256', iterations: 100000, salt: bytesB64(new Uint8Array(16)) } })),
    'kdf hash': JSON.stringify(header({ kdf: { name: 'PBKDF2', hash: 'SHA-1', iterations: 100000, salt: bytesB64(new Uint8Array(16)) } })),
    'cipher name': JSON.stringify(header({ cipher: { name: 'AES-CBC', iv: bytesB64(new Uint8Array(12)) } })),
    'salt not base64': JSON.stringify(header({ kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 100000, salt: '!!!!' } })),
    'data not a string': JSON.stringify(header({ data: 5 })),
    'data not base64': JSON.stringify(header({ data: '***' })),
    'missing kdf': JSON.stringify(header({ kdf: undefined })),
    'version 0': JSON.stringify(header({ version: 0 })),
  }

  for (const [name, text] of Object.entries(cases)) {
    it(`NOT_BACKUP and no key derivation: ${name}`, async () => {
      const dk = vi.spyOn(crypto.subtle, 'deriveKey')
      const db = vi.spyOn(crypto.subtle, 'deriveBits')
      const err = await rejects(decryptBackup(text, PW), 'NOT_BACKUP')
      expect(err.message).toBe('This is not a Rootbook backup.')
      expect(dk).not.toHaveBeenCalled()
      expect(db).not.toHaveBeenCalled()
    })
  }

  it('NEWER_VERSION for a later version, without deriving', async () => {
    const dk = vi.spyOn(crypto.subtle, 'deriveKey')
    const db = vi.spyOn(crypto.subtle, 'deriveBits')
    const err = await rejects(decryptBackup(JSON.stringify(header({ version: 3 })), PW), 'NEWER_VERSION')
    expect(err.message).toBe('This backup was made by a newer version of Rootbook.')
    expect(dk).not.toHaveBeenCalled()
    expect(db).not.toHaveBeenCalled()
  })

  it('NEWER_VERSION even when the rest of the header is unknown', async () => {
    await rejects(decryptBackup(JSON.stringify({ format: 'rootbook-backup', version: 3 }), PW), 'NEWER_VERSION')
  })
})

describe('backups with images', () => {
  const images = [
    { name: 'a.png', data: new Uint8Array([0, 255, 128]) },
    { name: 'b.png', data: new Uint8Array([9]) },
  ]
  const fast = { iterations: 100000 }

  it('stays version 1 without images, and is version 2 with them', async () => {
    expect(JSON.parse(await encryptBackup({ notes: [] }, PW, fast)).version).toBe(1)
    expect(JSON.parse(await encryptBackup({ notes: [], images }, PW, fast)).version).toBe(2)
  })
  it('round-trips the bytes', async () => {
    const payload = await decryptBackup(await encryptBackup({ notes: [{ path: 'é' }], images }, PW, fast), PW)
    expect(payload.notes).toEqual([{ path: 'é' }])
    expect(payload.images.map((i) => [i.name, [...i.data]])).toEqual([['a.png', [0, 255, 128]], ['b.png', [9]]])
  })
  it('refuses a version changed from 2 to 1', async () => {
    const file = JSON.parse(await encryptBackup({ notes: [], images }, PW, fast))
    await rejects(decryptBackup(JSON.stringify({ ...file, version: 1 }), PW), 'BAD_PASSPHRASE')
  })
  it('refuses a file whose image sizes do not fit', async () => {
    const good = await encryptBackup({ notes: [], images }, PW, fast)
    const parse = JSON.parse
    vi.spyOn(JSON, 'parse').mockImplementation((text) => {
      const value = parse(text)
      if (value.images) value.images[0].size = 999
      return value
    })
    await rejects(decryptBackup(good, PW), 'BAD_PASSPHRASE')
    vi.restoreAllMocks()
  })
})

describe('passphraseProblem', () => {
  it('flags short passphrases', () => {
    expect(passphraseProblem('short')).toBe('Use at least 12 characters.')
  })
  it('flags mismatched confirmation only when given', () => {
    expect(passphraseProblem('a'.repeat(12), 'b'.repeat(12))).toBe('Passphrases do not match.')
    expect(passphraseProblem('a'.repeat(12))).toBeNull()
    expect(passphraseProblem('a'.repeat(12), 'a'.repeat(12))).toBeNull()
  })
  it('counts code points, not UTF-16 units', () => {
    expect(passphraseProblem('😀'.repeat(12))).toBeNull()
    expect(passphraseProblem('😀'.repeat(11))).toBe('Use at least 12 characters.')
  })
  it('counts after NFC normalisation', () => {
    // 11 decomposed e-acute pairs = 22 code points, but 11 after NFC
    expect(passphraseProblem('é'.repeat(11))).toBe('Use at least 12 characters.')
  })
  it('treats non-strings as too short', () => {
    expect(passphraseProblem(undefined)).toBe('Use at least 12 characters.')
  })
})
