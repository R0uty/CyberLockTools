import { describe, expect, it } from 'vitest'
import { DEFAULT_ITERATIONS, MIN_PASSPHRASE, passphraseProblem } from './passphrase.js'

describe('limits', () => {
  it('keeps the agreed strength', () => {
    expect(DEFAULT_ITERATIONS).toBe(600000)
    expect(MIN_PASSPHRASE).toBe(12)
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
