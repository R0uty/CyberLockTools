import { afterEach, describe, expect, it } from 'vitest'
import { fromBase64, toBase64 } from '../utils/bytes.js'
import {
  allowWeakIterationsForTests,
  createLock,
  formatRecoveryKey,
  openNote,
  openVault,
  parseRecoveryKey,
  pathMac,
  rewrapPassphrase,
  rewrapRecovery,
  sealNote,
  sealVault,
  sessionMatches,
  unlock,
} from './lockCrypto.js'

const PW = 'correct horse battery staple'
const OPTS = { iterations: 1000 }
const note = {
  id: 'n1',
  vaultId: 'v1',
  path: 'Secrets/Plan.md',
  body: 'launch codes: hunter2',
  createdAt: 1,
  updatedAt: 2,
  pinned: true,
}

async function fresh() {
  return createLock(PW, OPTS)
}

async function code(promise) {
  try {
    await promise
  } catch (err) {
    return err.code
  }
  return null
}

describe('base64 helpers', () => {
  it('round-trips and rejects bad input', () => {
    const bytes = new Uint8Array([0, 1, 250, 255])
    expect([...fromBase64(toBase64(bytes))]).toEqual([...bytes])
    expect(fromBase64('***!')).toBeNull()
  })
})

describe('createLock and unlock', () => {
  it('unlocks by passphrase and by recovery key, and both open sealed notes', async () => {
    const { record, session, recoveryKey } = await fresh()
    expect(session.unlockedBy).toBe('passphrase')
    expect(record.version).toBe(1)
    expect(record.autoLockMinutes).toBe(15)
    const sealed = await sealNote(session, note)
    for (const [text, method] of [[PW, 'passphrase'], [recoveryKey, 'recovery']]) {
      const s = await unlock(record, text, method)
      expect(s.unlockedBy).toBe(method)
      expect(await openNote(s, sealed)).toEqual(note)
    }
  })

  it('makes non-extractable keys', async () => {
    const { session } = await fresh()
    expect(session.dataKey.extractable).toBe(false)
    expect(session.pathKey.extractable).toBe(false)
    expect(session.secret).toHaveLength(64)
  })

  it('rejects a wrong passphrase and a wrong recovery key', async () => {
    const { record } = await fresh()
    const e1 = await unlock(record, 'not the passphrase', 'passphrase').catch((e) => e)
    expect(e1.code).toBe('WRONG_PASSPHRASE')
    expect(e1.message).toBe('Wrong passphrase.')
    const other = formatRecoveryKey(crypto.getRandomValues(new Uint8Array(20)))
    const e2 = await unlock(record, other, 'recovery').catch((e) => e)
    expect(e2.code).toBe('WRONG_RECOVERY')
    expect(e2.message).toBe('Wrong recovery key.')
    expect(await code(unlock(record, 'nonsense', 'recovery'))).toBe('WRONG_RECOVERY')
  })

  it('reports damage when the check value was altered', async () => {
    const { record } = await fresh()
    const data = fromBase64(record.check.data)
    data[0] ^= 1
    const bad = { ...record, check: { ...record.check, data: toBase64(data) } }
    const err = await unlock(bad, PW, 'passphrase').catch((e) => e)
    expect(err.code).toBe('LOCK_DAMAGED')
    expect(err.message).toBe('The lock data is damaged.')
  })

  it('reports damage for malformed records', async () => {
    const { record } = await fresh()
    for (const bad of [
      null,
      { ...record, version: 2 },
      { ...record, passphrase: undefined },
      { ...record, passphrase: { ...record.passphrase, salt: '***' } },
      { ...record, iterations: 'x' },
    ]) {
      expect(await code(unlock(bad, PW, 'passphrase'))).toBe('LOCK_DAMAGED')
    }
  })

  it('never puts the passphrase or recovery key in the record', async () => {
    const { record, recoveryKey } = await fresh()
    const json = JSON.stringify(record)
    expect(json).not.toContain(PW)
    expect(json).not.toContain(recoveryKey)
    expect(json).not.toContain(recoveryKey.replace(/-/g, ''))
  })

  it('refuses a weak passphrase', async () => {
    expect(await code(createLock('short', OPTS))).toBe('WEAK_PASSPHRASE')
  })
})

describe('iteration floor', () => {
  // The test setup allows weak counts; these tests switch that off, as in production.
  afterEach(() => {
    allowWeakIterationsForTests(true)
  })

  it('reads a record below 100,000 iterations as damaged', async () => {
    const { record } = await fresh()
    allowWeakIterationsForTests(false)
    for (const iterations of [1, 1000, 99999]) {
      expect(await code(unlock({ ...record, iterations }, PW, 'passphrase'))).toBe('LOCK_DAMAGED')
    }
  })

  it('creates no lock below 100,000 iterations', async () => {
    allowWeakIterationsForTests(false)
    await expect(createLock(PW, { iterations: 99999 })).rejects.toBeInstanceOf(RangeError)
    await expect(createLock(PW, OPTS)).rejects.toBeInstanceOf(RangeError)
  })

  it('accepts 100,000 iterations', async () => {
    allowWeakIterationsForTests(false)
    const { record } = await createLock(PW, { iterations: 100000 })
    expect(record.iterations).toBe(100000)
    expect((await unlock(record, PW, 'passphrase')).unlockedBy).toBe('passphrase')
  })
})

describe('recovery key text', () => {
  it('formats 8 groups of 4 Crockford characters', () => {
    const key = formatRecoveryKey(new Uint8Array(20))
    expect(key).toBe('0000-0000-0000-0000-0000-0000-0000-0000')
    expect(formatRecoveryKey(new Uint8Array(20).fill(255))).toMatch(/^(Z{4}-){7}Z{4}$/)
  })

  it('parses lowercase, spaces, O as 0, I and L as 1', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(20))
    const key = formatRecoveryKey(bytes)
    expect([...parseRecoveryKey(key.toLowerCase().replace(/-/g, ' '))]).toEqual([...bytes])
    expect([...parseRecoveryKey('OOOO-OOOO-OOOO-OOOO-OOOO-OOOO-OOOO-OOOO')]).toEqual(new Array(20).fill(0))
    const ones = parseRecoveryKey('1111-1111-1111-1111-1111-1111-1111-1111')
    expect([...parseRecoveryKey('IlIl-IIII-LLLL-1111-1111-1111-1111-1111')]).toEqual([...ones])
  })

  it('returns null for wrong length or invalid characters', () => {
    expect(parseRecoveryKey('0'.repeat(31))).toBeNull()
    expect(parseRecoveryKey('0'.repeat(33))).toBeNull()
    expect(parseRecoveryKey('U'.repeat(32))).toBeNull()
    expect(parseRecoveryKey('!'.repeat(32))).toBeNull()
    expect(parseRecoveryKey(null)).toBeNull()
  })

  it('unlocks with a mistyped-case recovery key', async () => {
    const { record, recoveryKey } = await fresh()
    const typed = recoveryKey.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o')
    const s = await unlock(record, typed, 'recovery')
    expect(s.unlockedBy).toBe('recovery')
  })
})

describe('sealing', () => {
  it('round-trips a vault', async () => {
    const { session } = await fresh()
    const v = { id: 'v1', name: 'Field Notes', kind: 'lab', createdAt: 5 }
    const sealed = await sealVault(session, v)
    expect(Object.keys(sealed).sort()).toEqual(['blob', 'id', 'iv'])
    expect(await openVault(session, sealed)).toEqual(v)
  })

  it('refuses blobs moved to another record', async () => {
    const { session } = await fresh()
    const sealedNote = await sealNote(session, note)
    await expect(openNote(session, { ...sealedNote, id: 'b' })).rejects.toThrow()
    await expect(openNote(session, { ...sealedNote, vaultId: 'v2' })).rejects.toThrow()
    const sealedVault = await sealVault(session, { id: 'v1', name: 'N', kind: 'k', createdAt: 1 })
    await expect(openVault(session, { ...sealedVault, id: 'b' })).rejects.toThrow()
  })

  it('uses a fresh iv for each seal', async () => {
    const { session } = await fresh()
    const a = await sealNote(session, note)
    const b = await sealNote(session, note)
    expect(a.iv).not.toBe(b.iv)
    expect(a.blob).not.toBe(b.blob)
  })

  it('leaks no plaintext in sealed records', async () => {
    const { session } = await fresh()
    const sn = JSON.stringify(await sealNote(session, note))
    const sv = JSON.stringify(await sealVault(session, { id: 'v1', name: 'Hidden Name', kind: 'k', createdAt: 1 }))
    for (const text of ['Secrets', 'Plan.md', 'hunter2', 'launch codes']) expect(sn).not.toContain(text)
    expect(sv).not.toContain('Hidden Name')
  })

  it('pathMac is stable for the same vault and path, and differs across vaults and paths', async () => {
    const { session } = await fresh()
    const a = await pathMac(session, 'v1', 'A.md')
    expect(await pathMac(session, 'v1', 'A.md')).toBe(a)
    expect(await pathMac(session, 'v2', 'A.md')).not.toBe(a)
    expect(await pathMac(session, 'v1', 'B.md')).not.toBe(a)
    expect((await sealNote(session, note)).pathMac).toBe(await pathMac(session, 'v1', note.path))
  })
})

describe('damage and bad input', () => {
  it('openVault and openNote reject altered or malformed records with LOCK_DAMAGED', async () => {
    const { session } = await fresh()
    const sn = await sealNote(session, note)
    const sv = await sealVault(session, { id: 'v1', name: 'N', kind: 'k', createdAt: 1 })
    const flip = (b64) => {
      const bytes = fromBase64(b64)
      bytes[0] ^= 1
      return toBase64(bytes)
    }
    expect(await code(openNote(session, { ...sn, blob: flip(sn.blob) }))).toBe('LOCK_DAMAGED')
    expect(await code(openNote(session, { ...sn, id: 'other' }))).toBe('LOCK_DAMAGED')
    expect(await code(openNote(session, { id: 'n1', vaultId: 'v1' }))).toBe('LOCK_DAMAGED')
    expect(await code(openNote(session, null))).toBe('LOCK_DAMAGED')
    expect(await code(openVault(session, { ...sv, iv: flip(sv.iv) }))).toBe('LOCK_DAMAGED')
    expect(await code(openVault(session, { ...sv, blob: 'not base64!' }))).toBe('LOCK_DAMAGED')
    await expect(openVault(session, { ...sv, id: 'x' })).rejects.toThrow('The lock data is damaged.')
  })

  it('unlock throws a TypeError for an unknown method', async () => {
    const { record } = await fresh()
    await expect(unlock(record, PW, 'pin')).rejects.toBeInstanceOf(TypeError)
    await expect(unlock(record, PW)).rejects.toBeInstanceOf(TypeError)
  })
})

describe('rewrap', () => {
  it('rewrapPassphrase swaps the passphrase and keeps the recovery wrap', async () => {
    const { record, session, recoveryKey } = await fresh()
    const sealed = await sealNote(session, note)
    const next = await rewrapPassphrase(record, session, 'a brand new passphrase')
    expect(next.recovery).toEqual(record.recovery)
    expect(next.check).toEqual(record.check)
    expect(next.autoLockMinutes).toBe(record.autoLockMinutes)
    expect(next.passphrase).not.toEqual(record.passphrase)
    expect(await code(unlock(next, PW, 'passphrase'))).toBe('WRONG_PASSPHRASE')
    const s = await unlock(next, 'a brand new passphrase', 'passphrase')
    expect(await openNote(s, sealed)).toEqual(note)
    expect(await openNote(await unlock(next, recoveryKey, 'recovery'), sealed)).toEqual(note)
  })

  it('rewrapPassphrase refuses a weak passphrase', async () => {
    const { record, session } = await fresh()
    expect(await code(rewrapPassphrase(record, session, 'short'))).toBe('WEAK_PASSPHRASE')
  })

  it('rewrapRecovery issues a new key, keeps the passphrase wrap, and retires the old key', async () => {
    const { record, session, recoveryKey } = await fresh()
    const sealed = await sealNote(session, note)
    const out = await rewrapRecovery(record, session)
    expect(out.recoveryKey).not.toBe(recoveryKey)
    expect(out.record.passphrase).toEqual(record.passphrase)
    expect(out.record.check).toEqual(record.check)
    expect(await code(unlock(out.record, recoveryKey, 'recovery'))).toBe('WRONG_RECOVERY')
    const s = await unlock(out.record, out.recoveryKey, 'recovery')
    expect(await openNote(s, sealed)).toEqual(note)
    expect(await openNote(await unlock(out.record, PW, 'passphrase'), sealed)).toEqual(note)
    expect(JSON.stringify(out.record)).not.toContain(out.recoveryKey)
  })
})

describe('sessionMatches', () => {
  it('is true only for the session of the same lock', async () => {
    const a = await fresh()
    const b = await fresh()
    expect(await sessionMatches(a.record, a.session)).toBe(true)
    expect(await sessionMatches(a.record, b.session)).toBe(false)
    expect(await sessionMatches({ version: 2 }, a.session)).toBe(false)
  })
})
