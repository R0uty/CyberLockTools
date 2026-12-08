import { describe, expect, it } from 'vitest'
import {
  getAllCategories,
  getAllPayloads,
  getPayloadsByCategory,
  searchPayloads,
} from './sqlInjectionGenerator'

describe('sqlInjectionGenerator accessors', () => {
  it('lists categories with key and label', () => {
    const categories = getAllCategories()
    expect(categories.length).toBeGreaterThan(0)
    expect(categories[0]).toEqual(expect.objectContaining({ key: expect.any(String), label: expect.any(String) }))
  })

  it('returns payloads for a category', () => {
    const { key } = getAllCategories()[0]
    const payloads = getPayloadsByCategory(key)
    expect(payloads.length).toBeGreaterThan(0)
    payloads.forEach((payload) => {
      expect(typeof payload.name).toBe('string')
      expect(typeof payload.payload).toBe('string')
    })
  })

  it('returns an empty array for unknown categories', () => {
    expect(getPayloadsByCategory('nope')).toEqual([])
  })

  it('flattens all payloads', () => {
    const all = getAllPayloads()
    const flattened = getAllCategories().reduce((sum, { key }) => sum + getPayloadsByCategory(key).length, 0)
    expect(all.length).toBe(flattened)
  })

  it('searches payloads by keyword', () => {
    const results = searchPayloads('union')
    expect(results.length).toBeGreaterThan(0)
    expect(results.every((payload) => (
      payload.name.toLowerCase().includes('union') ||
      payload.description.toLowerCase().includes('union') ||
      payload.payload.toLowerCase().includes('union')
    ))).toBe(true)
  })
})