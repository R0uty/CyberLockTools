import { describe, expect, it } from 'vitest'
import { decodeJWT, isValidJWTFormat, formatJSON } from './jwtDecoder'

const VALID_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abc123'

describe('jwtDecoder utilities', () => {
  it('decodes a valid JWT into header, payload, and signature', () => {
    const result = decodeJWT(VALID_TOKEN)
    expect(result.valid).toBe(true)
    expect(result.header.alg).toBe('HS256')
    expect(result.payload.sub).toBe('123')
    expect(result.signature).toBe('abc123')
  })

  it('exposes raw JWT parts', () => {
    const result = decodeJWT(VALID_TOKEN)
    expect(result.rawParts.signatureRaw).toBe('abc123')
    expect(result.rawParts.headerRaw).toBe('eyJhbGciOiJIUzI1NiJ9')
  })

  it('throws for a non-string token', () => {
    expect(() => decodeJWT(null)).toThrow('Token must be a non-empty string')
  })

  it('throws for a token without three parts', () => {
    expect(() => decodeJWT('a.b')).toThrow('Expected 3 parts, got 2')
  })

  it('throws for malformed base64 parts', () => {
    expect(() => decodeJWT('!!!.###.$$$')).toThrow('Failed to decode JWT')
  })

  it('validates token structure', () => {
    expect(isValidJWTFormat(VALID_TOKEN)).toBe(true)
    expect(isValidJWTFormat('not.a.jwt')).toBe(false)
    expect(isValidJWTFormat('')).toBe(false)
  })

  it('formats JSON for display', () => {
    expect(formatJSON({ a: 1 })).toBe('{\n  "a": 1\n}')
  })
})