import { describe, expect, it } from 'vitest'
import {
  getAllCategories,
  getAllPayloads,
  getPayloadsByCategory,
  searchPayloads,
  fillPayloadTemplate,
} from './nosqlInjectionGenerator'

describe('nosqlInjectionGenerator accessors', () => {
  it('lists categories with key and label', () => {
    const categories = getAllCategories()
    expect(categories.length).toBeGreaterThan(0)
    expect(categories[0]).toEqual(expect.objectContaining({ key: expect.any(String), label: expect.any(String) }))
  })

  it('filters payloads by category and backend target', () => {
    const { key } = getAllCategories()[0]
    const all = getPayloadsByCategory(key)
    expect(all.length).toBeGreaterThan(0)

    const mongoCategory = getAllCategories().find(({ key: categoryKey }) =>
      getPayloadsByCategory(categoryKey, 'MongoDB').length > 0
    )
    const mongo = getPayloadsByCategory(mongoCategory.key, 'MongoDB')
    expect(mongo.length).toBeGreaterThan(0)
    expect(mongo.every((payload) => payload.targets.includes('MongoDB'))).toBe(true)
  })

  it('flattens all payloads respecting the backend filter', () => {
    const all = getAllPayloads('All')
    const count = getAllCategories().reduce((sum, { key }) => sum + getPayloadsByCategory(key).length, 0)
    expect(all.length).toBe(count)
  })

  it('searches payloads by keyword', () => {
    const results = searchPayloads('regex')
    expect(results.length).toBeGreaterThan(0)
    expect(results.every((payload) => (
      payload.name.toLowerCase().includes('regex') ||
      payload.description.toLowerCase().includes('regex') ||
      payload.explanation.toLowerCase().includes('regex') ||
      payload.template.toLowerCase().includes('regex')
    ))).toBe(true)
  })

  it('fills placeholders into a template', () => {
    expect(fillPayloadTemplate('{"{USER_FIELD}": {"$ne": null}}', { USER_FIELD: 'username' })).toBe(
      '{"username": {"$ne": null}}'
    )
  })
})