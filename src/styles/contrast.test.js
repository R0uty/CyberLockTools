import { describe, it, expect } from 'vitest'
import { contrastRatio } from './contrast.js'

describe('contrastRatio', () => {
  it('gives 21 for black on white', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
  })
  it('is symmetric and matches the Vellum ink on page value', () => {
    expect(contrastRatio('#2b2118', '#f3ead6')).toBeCloseTo(13.16, 1)
    expect(contrastRatio('#f3ead6', '#2b2118')).toBeCloseTo(13.16, 1)
  })
})
