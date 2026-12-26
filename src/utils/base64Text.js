import { toBase64 } from './bytes.js'

export const encodeText = (text) => toBase64(new TextEncoder().encode(text))

// Throws when `base64` is not valid. Bytes that are not UTF-8 text come back as one character
// per byte, with `binary: true`.
export function decodeText(base64) {
  const raw = atob(base64.trim())
  try {
    const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0))
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), binary: false }
  } catch {
    return { text: raw, binary: true }
  }
}
