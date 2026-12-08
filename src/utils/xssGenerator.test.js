import { describe, expect, it } from 'vitest'
import { getAllCategories, getPayloadsByCategory, testingPayloads } from './xssGenerator'

describe('xssGenerator accessors', () => {
  it('returns sorted payload categories', () => {
    const categories = getAllCategories()
    expect(categories.length).toBeGreaterThan(0)
    expect([...categories]).toEqual([...categories].sort())
  })

  it('filters payloads by category', () => {
    const category = getAllCategories()[0]
    const payloads = getPayloadsByCategory(category)
    expect(payloads.length).toBeGreaterThan(0)
    payloads.forEach(([, payload]) => {
      expect(payload.category).toBe(category)
      expect(payload.payloads).toBeInstanceOf(Array)
    })
  })

  it('exposes quick testing payloads', () => {
    expect(testingPayloads.detection.length).toBeGreaterThan(0)
    expect(testingPayloads.basic.length).toBeGreaterThan(0)
  })
})