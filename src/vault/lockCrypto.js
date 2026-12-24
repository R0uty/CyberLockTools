// Key hierarchy for the vault lock. WebCrypto only.
// See docs/superpowers/specs/2026-12-17-rootbook-vault-lock-design.md.
//
// A random 64-byte vault secret is split into an AES-256-GCM data key (bytes 0-31) and an
// HMAC-SHA256 path key (bytes 32-63). The secret is stored only wrapped: once under a key
// derived from the passphrase and once under a key derived from the recovery key.

import { DEFAULT_ITERATIONS, normalisePassphrase, passphraseProblem } from '../utils/passphrase.js'
import { fromBase64, toBase64 } from '../utils/bytes.js'

const SALT_BYTES = 16
const IV_BYTES = 12
const SECRET_BYTES = 64
const RECOVERY_BYTES = 20
// The same floor as encrypted backups. A record below it is read as damaged, so a tampered or
// downgraded lock never makes the passphrase cheap to guess.
const MIN_ITERATIONS = 100000
const MAX_ITERATIONS = 10000000
// Test seam: tests create and read locks with 1,000 iterations to stay fast. Only the test
// setup (src/test/setup.js, via vite.config.js `test.setupFiles`) turns this on; the app never does.
let weakIterationsAllowed = false

/** Tests only: lets createLock and unlock use fewer than 100,000 iterations (down to 1). */
export function allowWeakIterationsForTests(allow) {
  weakIterationsAllowed = Boolean(allow)
}

const minIterations = () => (weakIterationsAllowed ? 1 : MIN_ITERATIONS)
const iterationsOk = (n) => Number.isInteger(n) && n >= minIterations() && n <= MAX_ITERATIONS

const AAD_PASSPHRASE = 'rootbook-lock:v1:passphrase'
const AAD_RECOVERY = 'rootbook-lock:v1:recovery'
const CHECK_TEXT = 'rootbook-lock-check'
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

const MSG = {
  WRONG_PASSPHRASE: 'Wrong passphrase.',
  WRONG_RECOVERY: 'Wrong recovery key.',
  LOCK_DAMAGED: 'The lock data is damaged.',
  WEAK_PASSPHRASE: 'Use at least 12 characters.',
}

function fail(code) {
  const err = new Error(MSG[code])
  err.code = code
  return err
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const random = (n) => crypto.getRandomValues(new Uint8Array(n))
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

// ---- Recovery key text -------------------------------------------------------------------

export function formatRecoveryKey(bytes) {
  let bits = 0
  let acc = 0
  let out = ''
  for (const byte of bytes) {
    acc = (acc << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += CROCKFORD[(acc >> (bits - 5)) & 31]
      bits -= 5
    }
    acc &= (1 << bits) - 1
  }
  if (bits > 0) out += CROCKFORD[(acc << (5 - bits)) & 31]
  return out.match(/.{4}/g).join('-')
}

// Case-insensitive; dashes and whitespace ignored; I/L read as 1 and O as 0.
// Returns the 20 bytes, or null when the text is not a recovery key.
export function parseRecoveryKey(text) {
  if (typeof text !== 'string') return null
  const clean = text.replace(/[-\s]/g, '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1')
  if (clean.length !== (RECOVERY_BYTES * 8) / 5) return null
  const bytes = new Uint8Array(RECOVERY_BYTES)
  let bits = 0
  let acc = 0
  let at = 0
  for (const ch of clean) {
    const v = CROCKFORD.indexOf(ch)
    if (v < 0) return null
    acc = (acc << 5) | v
    bits += 5
    if (bits >= 8) {
      bytes[at++] = (acc >> (bits - 8)) & 255
      bits -= 8
      acc &= (1 << bits) - 1
    }
  }
  return bytes
}

// ---- Primitives --------------------------------------------------------------------------

function checkIterations(iterations) {
  if (!iterationsOk(iterations)) {
    throw new RangeError(`iterations must be an integer from ${MIN_ITERATIONS} to ${MAX_ITERATIONS}`)
  }
}

async function deriveWrapKey(passwordBytes, salt, iterations, usage) {
  const material = await crypto.subtle.importKey('raw', passwordBytes, 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  )
}

const passphraseBytes = (passphrase) => encoder.encode(normalisePassphrase(passphrase))

async function aesEncrypt(key, plain, aad) {
  const iv = random(IV_BYTES)
  const params = { name: 'AES-GCM', iv }
  if (aad) params.additionalData = encoder.encode(aad)
  const data = new Uint8Array(await crypto.subtle.encrypt(params, key, plain))
  return { iv, data }
}

function aesDecrypt(key, iv, data, aad) {
  const params = { name: 'AES-GCM', iv }
  if (aad) params.additionalData = encoder.encode(aad)
  return crypto.subtle.decrypt(params, key, data)
}

async function wrapSecret(secret, passwordBytes, iterations, aad) {
  const salt = random(SALT_BYTES)
  const key = await deriveWrapKey(passwordBytes, salt, iterations, 'encrypt')
  const { iv, data } = await aesEncrypt(key, secret, aad)
  return { salt: toBase64(salt), iv: toBase64(iv), wrapped: toBase64(data) }
}

async function importKeys(secret) {
  const dataKey = await crypto.subtle.importKey('raw', secret.slice(0, 32), { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
  const pathKey = await crypto.subtle.importKey(
    'raw',
    secret.slice(32, 64),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return { dataKey, pathKey }
}

// `lockId` names the lock record the session belongs to: its check value, which is made once
// when the lock is created and kept by every rewrap. Stores refuse to write when the stored
// lock's check differs (another tab turned the lock off and on again with a new secret).
async function makeSession(secret, unlockedBy, lockId = null) {
  const { dataKey, pathKey } = await importKeys(secret)
  return { dataKey, pathKey, secret, unlockedBy, lockId }
}

async function makeCheck(dataKey) {
  const { iv, data } = await aesEncrypt(dataKey, encoder.encode(CHECK_TEXT))
  return { iv: toBase64(iv), data: toBase64(data) }
}

// ---- Lock record -------------------------------------------------------------------------

export async function createLock(passphrase, { iterations = DEFAULT_ITERATIONS, autoLockMinutes = 15 } = {}) {
  if (passphraseProblem(passphrase) !== null) throw fail('WEAK_PASSPHRASE')
  checkIterations(iterations)
  const secret = random(SECRET_BYTES)
  const recoveryBytes = random(RECOVERY_BYTES)
  const session = await makeSession(secret, 'passphrase')
  const record = {
    version: 1,
    iterations,
    passphrase: await wrapSecret(secret, passphraseBytes(passphrase), iterations, AAD_PASSPHRASE),
    recovery: await wrapSecret(secret, recoveryBytes, iterations, AAD_RECOVERY),
    autoLockMinutes,
    check: await makeCheck(session.dataKey),
  }
  session.lockId = record.check.data
  return { record, session, recoveryKey: formatRecoveryKey(recoveryBytes) }
}

function parseWrap(wrap) {
  if (!isObject(wrap)) return null
  const salt = fromBase64(wrap.salt)
  const iv = fromBase64(wrap.iv)
  const wrapped = fromBase64(wrap.wrapped)
  if (!salt || salt.length !== SALT_BYTES || !iv || iv.length !== IV_BYTES || !wrapped) return null
  return { salt, iv, wrapped }
}

function parseRecord(record) {
  if (!isObject(record) || record.version !== 1) throw fail('LOCK_DAMAGED')
  if (!iterationsOk(record.iterations)) throw fail('LOCK_DAMAGED')
  const passphrase = parseWrap(record.passphrase)
  const recovery = parseWrap(record.recovery)
  const check = isObject(record.check) ? { iv: fromBase64(record.check.iv), data: fromBase64(record.check.data) } : null
  if (!passphrase || !recovery || !check || !check.iv || check.iv.length !== IV_BYTES || !check.data) {
    throw fail('LOCK_DAMAGED')
  }
  return { passphrase, recovery, check }
}

export async function unlock(record, text, method) {
  if (method !== 'passphrase' && method !== 'recovery') {
    throw new TypeError("method must be 'passphrase' or 'recovery'")
  }
  const parts = parseRecord(record)
  const wrongCode = method === 'recovery' ? 'WRONG_RECOVERY' : 'WRONG_PASSPHRASE'
  const wrap = method === 'recovery' ? parts.recovery : parts.passphrase
  const aad = method === 'recovery' ? AAD_RECOVERY : AAD_PASSPHRASE
  const password = method === 'recovery' ? parseRecoveryKey(text) : typeof text === 'string' ? passphraseBytes(text) : null
  if (!password) throw fail(wrongCode)

  let secret
  try {
    const key = await deriveWrapKey(password, wrap.salt, record.iterations, 'decrypt')
    secret = new Uint8Array(await aesDecrypt(key, wrap.iv, wrap.wrapped, aad))
  } catch {
    throw fail(wrongCode)
  }
  if (secret.length !== SECRET_BYTES) throw fail('LOCK_DAMAGED')

  const session = await makeSession(secret, method === 'recovery' ? 'recovery' : 'passphrase', record.check.data)
  try {
    const plain = decoder.decode(await aesDecrypt(session.dataKey, parts.check.iv, parts.check.data))
    if (plain !== CHECK_TEXT) throw new Error('check mismatch')
  } catch {
    throw fail('LOCK_DAMAGED')
  }
  return session
}

/** True when `session` holds the vault secret of `record` (its check value opens). */
export async function sessionMatches(record, session) {
  try {
    const { check } = parseRecord(record)
    const plain = decoder.decode(await aesDecrypt(session.dataKey, check.iv, check.data))
    return plain === CHECK_TEXT
  } catch {
    return false
  }
}

// Rewraps always use record.iterations: both wraps share one count, and the other wrap's
// secret is not available here to redo it.
export async function rewrapPassphrase(record, session, newPassphrase) {
  if (passphraseProblem(newPassphrase) !== null) throw fail('WEAK_PASSPHRASE')
  return {
    ...record,
    passphrase: await wrapSecret(session.secret, passphraseBytes(newPassphrase), record.iterations, AAD_PASSPHRASE),
  }
}

export async function rewrapRecovery(record, session) {
  const recoveryBytes = random(RECOVERY_BYTES)
  return {
    record: {
      ...record,
      recovery: await wrapSecret(session.secret, recoveryBytes, record.iterations, AAD_RECOVERY),
    },
    recoveryKey: formatRecoveryKey(recoveryBytes),
  }
}

// ---- Sealing records ---------------------------------------------------------------------

async function seal(session, value, aad) {
  const { iv, data } = await aesEncrypt(session.dataKey, encoder.encode(JSON.stringify(value)), aad)
  return { iv: toBase64(iv), blob: toBase64(data) }
}

// Any failure (bad base64, wrong key or additional data, bad UTF-8 or JSON) means damage.
async function open(session, rec, aad) {
  let value
  try {
    const iv = fromBase64(rec.iv)
    const blob = fromBase64(rec.blob)
    if (!iv || iv.length !== IV_BYTES || !blob) throw new Error('bad fields')
    value = JSON.parse(decoder.decode(await aesDecrypt(session.dataKey, iv, blob, aad)))
  } catch {
    throw fail('LOCK_DAMAGED')
  }
  if (!isObject(value)) throw fail('LOCK_DAMAGED')
  return value
}

const vaultAad = (id) => `rootbook:v1:vault:${id}`
const noteAad = (id, vaultId) => `rootbook:v1:note:${id}:${vaultId}`
const imageAad = (vaultId, name) => `rootbook:v1:image:${vaultId}:${name}`

export async function sealVault(session, { id, name, kind, createdAt }) {
  return { id, ...(await seal(session, { name, kind, createdAt }, vaultAad(id))) }
}

export async function openVault(session, rec) {
  if (!isObject(rec)) throw fail('LOCK_DAMAGED')
  return { id: rec.id, ...(await open(session, rec, vaultAad(rec.id))) }
}

export async function pathMac(session, vaultId, path) {
  const mac = await crypto.subtle.sign('HMAC', session.pathKey, encoder.encode(`${vaultId}\n${path}`))
  return toBase64(new Uint8Array(mac))
}

// note.path must already be normalised. Everything except id and vaultId goes in the blob.
// `rev` stays in plain text beside the blob, so a write can compare it inside its transaction.
export async function sealNote(session, note) {
  const { id, vaultId, pathMac: _stale, rev, ...rest } = note
  return {
    id,
    vaultId,
    pathMac: await pathMac(session, vaultId, note.path),
    ...(rev === undefined ? {} : { rev }),
    ...(await seal(session, rest, noteAad(id, vaultId))),
  }
}

export async function openNote(session, rec) {
  if (!isObject(rec)) throw fail('LOCK_DAMAGED')
  const opened = { id: rec.id, vaultId: rec.vaultId, ...(await open(session, rec, noteAad(rec.id, rec.vaultId))) }
  if (rec.rev !== undefined) opened.rev = rec.rev
  return opened
}

// A trashed note or an older version. Its own additional data, so an old version can never be
// passed off as the note itself; `at` and `kind` stay readable but cannot be changed unnoticed.
const keptAad = ({ id, vaultId, noteId, kind, at }) => `rootbook:v1:kept:${JSON.stringify([id, vaultId, noteId, kind, at])}`

export async function sealKept(session, entry) {
  const { id, vaultId, noteId, kind, at, note } = entry
  return { id, vaultId, noteId, kind, at, ...(await seal(session, note, keptAad(entry))) }
}

export async function openKept(session, rec) {
  if (!isObject(rec)) throw fail('LOCK_DAMAGED')
  const { id, vaultId, noteId, kind, at } = rec
  return { id, vaultId, noteId, kind, at, note: await open(session, rec, keptAad(rec)) }
}

// Images are sealed as raw bytes, not base64 JSON: they are large. The type goes in front of
// them, inside the sealed part, as one length byte and its text.
export async function sealImage(session, { vaultId, name, type, data }) {
  const head = encoder.encode(type)
  const plain = new Uint8Array(1 + head.length + data.length)
  plain[0] = head.length
  plain.set(head, 1)
  plain.set(data, 1 + head.length)
  const { iv, data: blob } = await aesEncrypt(session.dataKey, plain, imageAad(vaultId, name))
  return { vaultId, name, iv, blob }
}

export async function openImage(session, rec) {
  try {
    const plain = new Uint8Array(await aesDecrypt(session.dataKey, rec.iv, rec.blob, imageAad(rec.vaultId, rec.name)))
    const start = 1 + plain[0]
    return { vaultId: rec.vaultId, name: rec.name, type: decoder.decode(plain.subarray(1, start)), data: plain.slice(start) }
  } catch {
    throw fail('LOCK_DAMAGED')
  }
}
