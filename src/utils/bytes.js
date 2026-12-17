// Base64 helpers shared by the backup file and the vault lock.

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/
const CHUNK = 0x8000

export function toBase64(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

// Returns a Uint8Array, or null when the text is not valid base64.
export function fromBase64(text) {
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
