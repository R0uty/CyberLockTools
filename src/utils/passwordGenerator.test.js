import { describe, expect, it } from 'vitest'
import {
  calculatePasswordStrength,
  generateMultiplePasswords,
  generatePassword,
} from './passwordGenerator'

describe('passwordGenerator utilities', () => {
  it('generates a password of the requested length', () => {
    const password = generatePassword({ length: 12 })
    expect(password).toHaveLength(12)
  })

  it('includes the selected character types', () => {
    const password = generatePassword({
      length: 20,
      includeLowercase: true,
      includeUppercase: false,
      includeNumbers: false,
      includeSymbols: false,
    })
    expect(/^[a-z]+$/.test(password)).toBe(true)
  })

  it('excludes ambiguous characters when requested', () => {
    const password = generatePassword({ length: 40, excludeAmbiguous: true })
    expect(password).not.toMatch(/[ilIO01]/)
  })

  it('throws when no character type is selected', () => {
    expect(() =>
      generatePassword({
        includeUppercase: false,
        includeLowercase: false,
        includeNumbers: false,
        includeSymbols: false,
      })
    ).toThrow('At least one character type must be selected')
  })

  it('scores an empty password as none', () => {
    expect(calculatePasswordStrength('')).toEqual({
      score: 0,
      strength: 'None',
      feedback: 'Password is empty',
    })
  })

  it('scores a weak short password', () => {
    const result = calculatePasswordStrength('abc')
    expect(result.strength).toBe('Weak')
    expect(result.feedback.some((entry) => entry.includes('too short'))).toBe(true)
  })

  it('scores a strong password', () => {
    const result = calculatePasswordStrength('Tr0ub4dor&3')
    expect(result.strength).toBe('Strong')
    expect(result.score).toBeGreaterThanOrEqual(60)
  })

  it('penalizes repeated characters and single-class passwords', () => {
    const simple = calculatePasswordStrength('aaaaaaaa')
    expect(simple.feedback.some((entry) => entry.includes('repeating'))).toBe(true)

    const lettersOnly = calculatePasswordStrength('AbcdefghxY')
    expect(lettersOnly.feedback.some((entry) => entry.includes('only letters'))).toBe(true)
  })

  it('generates multiple passwords', () => {
    const passwords = generateMultiplePasswords(3, { length: 8 })
    expect(passwords).toHaveLength(3)
    expect(passwords.every((password) => password.length === 8)).toBe(true)
  })
})