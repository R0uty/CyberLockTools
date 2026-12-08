import { describe, expect, it } from 'vitest'
import { formatCSS, minifyCSS, validateCSS, getCSSStats, getCompressionRatio } from './cssFormatter'

describe('cssFormatter utilities', () => {
  it('formats CSS with indentation', () => {
    const result = formatCSS('a{color:red;}')
    expect(result.success).toBe(true)
    expect(result.formatted).toContain('a {')
    expect(result.formatted).toContain('  color:red;')
  })

  it('rejects empty CSS', () => {
    const result = formatCSS('   ')
    expect(result.success).toBe(false)
    expect(result.error).toBe('CSS is empty')
  })

  it('minifies CSS', () => {
    const result = minifyCSS('a { color: red; }')
    expect(result.success).toBe(true)
    expect(result.minified).toBe('a{color:red}')
  })

  it('validates balanced CSS', () => {
    const result = validateCSS('a { color: red; }')
    expect(result.valid).toBe(true)
  })

  it('flags mismatched braces', () => {
    const result = validateCSS('a { color: red;')
    expect(result.valid).toBe(false)
    expect(result.errors.some((error) => error.includes('Mismatched braces'))).toBe(true)
  })

  it('reports CSS stats', () => {
    const stats = getCSSStats('a { color: #ff0000; } @media (min-width: 1px) { b { color: red; } }')
    expect(stats.rules).toBeGreaterThan(0)
    expect(stats.colors).toBeGreaterThan(0)
    expect(stats.mediaQueries).toBe(1)
  })

  it('computes compression ratio', () => {
    const ratio = getCompressionRatio('aaaaa', 'aaa')
    expect(ratio.reduction).toBe(2)
    expect(ratio.ratio).toBe(40)
  })
})