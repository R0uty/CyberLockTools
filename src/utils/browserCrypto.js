// Browsers offer `crypto.subtle` and `crypto.randomUUID` only over HTTPS or on localhost. Rootbook
// also runs over plain HTTP on a home network, where only `crypto.getRandomValues` is there.

/** False where the lock and encrypted backups cannot work. */
export const canEncrypt = () => Boolean(globalThis.crypto?.subtle)

/** A random (version 4) UUID. */
export function newId() {
  const { crypto } = globalThis
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
}
