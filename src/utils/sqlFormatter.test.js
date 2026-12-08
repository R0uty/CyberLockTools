import { describe, expect, it } from 'vitest'
import { formatSQL, getSQLStats, minifySQL, validateSQL } from './sqlFormatter'

describe('sqlFormatter utilities', () => {
  it('formats SQL on new lines per keyword', () => {
    const result = formatSQL('SELECT * FROM users WHERE id = 1')
    expect(result.success).toBe(true)
    expect(result.formatted).toBe('SELECT *\nFROM users\nWHERE id = 1')
  })

  it('rejects SQL without a known keyword', () => {
    const result = formatSQL('just some text')
    expect(result.success).toBe(false)
    expect(result.error).toContain('valid SQL keyword')
  })

  it('parses SQL stats', () => {
    const stats = getSQLStats('SELECT id, name FROM users WHERE active = 1')
    expect(stats).not.toBeNull()
    expect(stats.queryType).toBe('SELECT')
    expect(stats.tableCount).toBe(1)
    expect(stats.columnCount).toBe(2)
    expect(stats.whereClause).toBe(true)
  })

  it('minifies SQL whitespace', () => {
    const result = minifySQL('SELECT * FROM users WHERE id = 1')
    expect(result.success).toBe(true)
    expect(result.minified).toBe('SELECT*FROM users WHERE id=1')
  })

  it('validates matching parentheses', () => {
    const result = validateSQL('SELECT * FROM users WHERE (id = 1)')
    expect(result.success).toBe(true)
  })

  it('flags mismatched quotes', () => {
    const result = validateSQL("SELECT * FROM users WHERE name = 'abc")
    expect(result.success).toBe(false)
    expect(result.error).toContain('single quotes')
  })

  it('flags unbalanced parentheses', () => {
    const result = validateSQL('SELECT * FROM users WHERE (id = 1')
    expect(result.success).toBe(false)
    expect(result.error).toContain('parenthes')
  })
})