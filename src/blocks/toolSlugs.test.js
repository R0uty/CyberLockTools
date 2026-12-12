import { describe, expect, it } from 'vitest'
import { TOOL_COMPONENT_KEYS } from '../data/toolRegistry'
import { TOOL_SLUGS, slugForTitle, titleForSlug } from './toolSlugs'

describe('TOOL_SLUGS', () => {
  it('every catalog tool has a slug', () => {
    for (const title of Object.keys(TOOL_COMPONENT_KEYS)) {
      expect(slugForTitle(title), title).not.toBeNull()
    }
    expect(Object.keys(TOOL_SLUGS).length).toBe(40)
  })

  it('slugs are unique and well formed', () => {
    const slugs = Object.values(TOOL_SLUGS)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const slug of slugs) {
      expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    }
  })

  it('round trips', () => {
    expect(titleForSlug(slugForTitle('JWT Debugger'))).toBe('JWT Debugger')
    expect(slugForTitle('JWT Debugger')).toBe('jwt')
    expect(titleForSlug('nope')).toBeNull()
    expect(slugForTitle('Nope')).toBeNull()
  })

  it('lookup ignores inherited keys', () => {
    expect(titleForSlug('constructor')).toBeNull()
    expect(slugForTitle('toString')).toBeNull()
  })

  it('is frozen', () => {
    expect(Object.isFrozen(TOOL_SLUGS)).toBe(true)
  })
})
