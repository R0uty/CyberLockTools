import { describe, expect, it } from 'vitest'
import { getAllCategories, getPayloadsByCategory } from './ssrfGenerator'

describe('ssrfGenerator accessors', () => {
  it('returns payload categories', () => {
    const categories = getAllCategories()
    expect(categories.length).toBeGreaterThan(0)
  })

  it('filters payload groups by category', () => {
    const category = getAllCategories()[0]
    const groups = getPayloadsByCategory(category)
    expect(groups.length).toBeGreaterThan(0)
    groups.forEach(([, group]) => {
      expect(group.category).toBe(category)
      expect(Array.isArray(group.payloads)).toBe(true)
    })
  })
})