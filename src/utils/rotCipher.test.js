import { describe, expect, it } from 'vitest'
import { rot47, rotCaesar } from './rotCipher'

describe('rotCipher', () => {
  it('rotates letters by 13 and keeps other characters', () => {
    expect(rotCaesar('Hello, World!', 13, true)).toBe('Uryyb, Jbeyq!')
  })
  it('decodes by the inverse shift', () => {
    expect(rotCaesar('Uryyb, Jbeyq!', 13, false)).toBe('Hello, World!')
    expect(rotCaesar('Khoor', 3, false)).toBe('Hello')
  })
  it('rot47 is its own inverse', () => {
    expect(rot47('Hello')).toBe('w6==@')
    expect(rot47(rot47('Hello, World!'))).toBe('Hello, World!')
  })
})
