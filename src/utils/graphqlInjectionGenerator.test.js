import { describe, expect, it } from 'vitest'
import {
  getAllCategories,
  getAllPayloads,
  getPayloadsByCategory,
  searchPayloads,
} from './graphqlInjectionGenerator'

describe('graphqlInjectionGenerator accessors', () => {
  it('lists categories with key and label', () => {
    const categories = getAllCategories()
    expect(categories.length).toBeGreaterThan(0)
    expect(categories[0]).toEqual(expect.objectContaining({ key: expect.any(String), label: expect.any(String) }))
  })

  it('returns payloads for a category', () => {
    const { key } = getAllCategories()[0]
    const payloads = getPayloadsByCategory(key)
    expect(payloads.length).toBeGreaterThan(0)
    expect(payloads.every((payload) => typeof payload.payload === 'string')).toBe(true)
  })

  it('flattens all payloads', () => {
    const all = getAllPayloads()
    expect(all.length).toBeGreaterThan(0)
  })

  it('searches payloads by keyword', () => {
    const results = searchPayloads('introspection')
    expect(results.length).toBeGreaterThan(0)
    expect(results.every((payload) => (
      payload.name.toLowerCase().includes('introspection') ||
      payload.description.toLowerCase().includes('introspection') ||
      payload.payload.toLowerCase().includes('introspection')
    ))).toBe(true)
  })
})