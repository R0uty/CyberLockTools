import { describe, expect, it } from 'vitest'
import { getAllCategories, getPayloadsByCategory, LDAP_FILTER_SYNTAX, QUICK_TEST_PAYLOADS } from './ldapInjectionGenerator'

describe('ldapInjectionGenerator accessors', () => {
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

  it('returns an empty array for unknown categories', () => {
    expect(getPayloadsByCategory('nope')).toEqual([])
  })

  it('exposes quick test payloads and filter syntax', () => {
    expect(QUICK_TEST_PAYLOADS.length).toBeGreaterThan(0)
    expect(LDAP_FILTER_SYNTAX.AND).toBe('(&(filter1)(filter2))')
  })
})