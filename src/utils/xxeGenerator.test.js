import { describe, expect, it } from 'vitest'
import { getAllCategories, getPayloadsByCategory } from './xxeGenerator'

describe('xxeGenerator accessors', () => {
  it('returns sorted payload categories', () => {
    const categories = getAllCategories()
    expect(categories.length).toBeGreaterThan(0)
    expect([...categories]).toEqual([...categories].sort())
  })

  it('filters payloads by category', () => {
    const category = getAllCategories()[0]
    const groups = getPayloadsByCategory(category)
    expect(groups.length).toBeGreaterThan(0)
    groups.forEach(([, group]) => {
      expect(group.category).toBe(category)
      expect(group.payloads.length).toBeGreaterThan(0)
    })
  })
})