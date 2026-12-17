// Encrypted backup file format, version 1. WebCrypto only (no crypto-js).
// See docs/superpowers/specs/2026-12-17-rootbook-encrypted-backup-design.md.

export const BACKUP_FORMAT = 'rootbook-backup'
export const BACKUP_VERSION = 1
export const DEFAULT_ITERATIONS = 600000
export const MAX_BACKUP_BYTES = 100 * 1024 * 1024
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

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/
const CHUNK = 0x8000

function toBase64(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

// Returns a Uint8Array, or null when the text is not valid base64.
function fromBase64(text) {
  if (typeof text !== 'string' || text.length % 4 !== 0 || !BASE64_RE.test(text)) return null
  try {
    const binary = atob(text)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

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

export async function encryptBackup(payload, passphrase, { iterations = DEFAULT_ITERATIONS } = {}) {
  if (passphraseProblem(passphrase) !== null) throw fail('WEAK_PASSPHRASE')
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new RangeError(`iterations must be an integer from ${MIN_ITERATIONS} to ${MAX_ITERATIONS}`)
  }
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const header = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toBase64(salt) },
    cipher: { name: 'AES-GCM', iv: toBase64(iv) },
  }
  const key = await deriveKey(passphrase, salt, iterations, 'encrypt')
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: additionalData(header) },
    key,
    encoder.encode(JSON.stringify(payload)),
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
  if (file.version !== BACKUP_VERSION) throw fail('NOT_BACKUP')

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
    payload = JSON.parse(decoder.decode(plain))
  } catch {
    throw fail('BAD_PASSPHRASE')
  }
  if (!isObject(payload)) throw fail('BAD_PASSPHRASE')
  return payload
}
