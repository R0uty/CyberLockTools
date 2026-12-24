// Encrypted backup file format, versions 1 and 2. WebCrypto only (no crypto-js).
// Version 2 is written only when there are images. Its plain text is a 4-byte big-endian length,
// that much JSON, then the bytes of each entry of `images` in order (each entry gives its `size`).
// An older Rootbook refuses it as newer, instead of restoring the notes without their images.
// See docs/superpowers/specs/2026-12-17-rootbook-encrypted-backup-design.md.

import { toBase64, fromBase64 } from '../utils/bytes.js'

export const BACKUP_FORMAT = 'rootbook-backup'
export const BACKUP_VERSION = 2
export const DEFAULT_ITERATIONS = 600000
export const MAX_BACKUP_BYTES = 250 * 1024 * 1024
export const MIN_PASSPHRASE = 12

const MIN_ITERATIONS = 100000
const MAX_ITERATIONS = 10000000
const SALT_BYTES = 16
const IV_BYTES = 12

const MSG = {
  BAD_PASSPHRASE: 'Wrong passphrase, or the file is damaged.',
  NOT_BACKUP: 'This is not a Rootbook backup.',
  NEWER_VERSION: 'This backup was made by a newer version of Rootbook.',
  WEAK_PASSPHRASE: 'Use at least 12 characters.',
}

function fail(code) {
  const err = new Error(MSG[code])
  err.code = code
  return err
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

const normalise = (s) => String(s).normalize('NFC')

export function passphraseProblem(passphrase, confirm) {
  const pw = typeof passphrase === 'string' ? normalise(passphrase) : ''
  if ([...pw].length < MIN_PASSPHRASE) return 'Use at least 12 characters.'
  if (confirm !== undefined && normalise(confirm) !== pw) return 'Passphrases do not match.'
  return null
}

// The header minus `data`, serialised in this exact key order, is the AES-GCM additional data.
// Any field a future version reads must be added here, or it would not be protected.
function additionalData({ format, version, kdf, cipher }) {
  return encoder.encode(
    JSON.stringify({
      format,
      version,
      kdf: { name: kdf.name, hash: kdf.hash, iterations: kdf.iterations, salt: kdf.salt },
      cipher: { name: cipher.name, iv: cipher.iv },
    }),
  )
}

async function deriveKey(passphrase, salt, iterations, usage) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(normalise(passphrase)), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  )
}

function packWithImages(payload) {
  const images = payload.images.map(({ name, data }) => ({ name, size: data.length }))
  const json = encoder.encode(JSON.stringify({ ...payload, images }))
  const out = new Uint8Array(4 + json.length + images.reduce((sum, i) => sum + i.size, 0))
  new DataView(out.buffer).setUint32(0, json.length)
  out.set(json, 4)
  let at = 4 + json.length
  for (const { data } of payload.images) {
    out.set(data, at)
    at += data.length
  }
  return out
}

// Throws on anything malformed. Entries left as plain objects are checked when they are restored.
function unpackWithImages(plain) {
  const start = 4 + new DataView(plain.buffer, plain.byteOffset).getUint32(0)
  const payload = JSON.parse(decoder.decode(plain.subarray(4, start)))
  let at = start
  const images = payload.images.map(({ name, size }) => {
    if (!Number.isInteger(size) || size < 0 || at + size > plain.length) throw new Error('bad image size')
    const data = plain.slice(at, at + size)
    at += size
    return { name, data }
  })
  return { ...payload, images }
}

export async function encryptBackup(payload, passphrase, { iterations = DEFAULT_ITERATIONS } = {}) {
  if (passphraseProblem(passphrase) !== null) throw fail('WEAK_PASSPHRASE')
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new RangeError(`iterations must be an integer from ${MIN_ITERATIONS} to ${MAX_ITERATIONS}`)
  }
  const withImages = payload.images?.length > 0
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const header = {
    format: BACKUP_FORMAT,
    version: withImages ? 2 : 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toBase64(salt) },
    cipher: { name: 'AES-GCM', iv: toBase64(iv) },
  }
  const key = await deriveKey(passphrase, salt, iterations, 'encrypt')
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: additionalData(header) },
    key,
    withImages ? packWithImages(payload) : encoder.encode(JSON.stringify(payload)),
  )
  return JSON.stringify({ ...header, data: toBase64(new Uint8Array(ciphertext)) })
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

// Validates everything before any key is derived. Returns the decoded parts.
function parseHeader(text) {
  let file
  try {
    file = JSON.parse(text)
  } catch {
    throw fail('NOT_BACKUP')
  }
  if (!isObject(file) || file.format !== BACKUP_FORMAT) throw fail('NOT_BACKUP')
  if (typeof file.version === 'number' && file.version > BACKUP_VERSION) throw fail('NEWER_VERSION')
  if (file.version !== 1 && file.version !== 2) throw fail('NOT_BACKUP')

  const { kdf, cipher } = file
  if (!isObject(kdf) || !isObject(cipher)) throw fail('NOT_BACKUP')
  if (kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256') throw fail('NOT_BACKUP')
  if (!Number.isInteger(kdf.iterations) || kdf.iterations < MIN_ITERATIONS || kdf.iterations > MAX_ITERATIONS) {
    throw fail('NOT_BACKUP')
  }
  if (cipher.name !== 'AES-GCM') throw fail('NOT_BACKUP')
  const salt = fromBase64(kdf.salt)
  const iv = fromBase64(cipher.iv)
  const data = fromBase64(file.data)
  if (!salt || salt.length !== SALT_BYTES || !iv || iv.length !== IV_BYTES || !data) throw fail('NOT_BACKUP')
  return { header: file, salt, iv, data }
}

export async function decryptBackup(text, passphrase) {
  const { header, salt, iv, data } = parseHeader(text)
  if (typeof passphrase !== 'string') throw fail('BAD_PASSPHRASE')
  let plain
  try {
    const key = await deriveKey(passphrase, salt, header.kdf.iterations, 'decrypt')
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: additionalData(header) }, key, data)
  } catch {
    throw fail('BAD_PASSPHRASE')
  }
  let payload
  try {
    payload = header.version === 2 ? unpackWithImages(new Uint8Array(plain)) : JSON.parse(decoder.decode(plain))
  } catch {
    throw fail('BAD_PASSPHRASE')
  }
  if (!isObject(payload)) throw fail('BAD_PASSPHRASE')
  return payload
}
