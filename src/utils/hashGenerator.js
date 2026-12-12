import CryptoJS from 'crypto-js'

export const HASH_ALGORITHMS = ['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512', 'RIPEMD-160']

// Lowercase hex digest of `text`; an unknown algorithm falls back to SHA-256.
export function hashText(text, algorithm) {
  switch (algorithm) {
    case 'MD5':
      return CryptoJS.MD5(text).toString()
    case 'SHA-1':
      return CryptoJS.SHA1(text).toString()
    case 'SHA-256':
      return CryptoJS.SHA256(text).toString()
    case 'SHA-384':
      return CryptoJS.SHA384(text).toString()
    case 'SHA-512':
      return CryptoJS.SHA512(text).toString()
    case 'RIPEMD-160':
      return CryptoJS.RIPEMD160(text).toString()
    default:
      return CryptoJS.SHA256(text).toString()
  }
}
