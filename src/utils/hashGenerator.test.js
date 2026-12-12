import { describe, expect, it } from 'vitest'
import { hashText, HASH_ALGORITHMS } from './hashGenerator'

describe('hashGenerator', () => {
  it('hashes abc with SHA-256', () => {
    expect(hashText('abc', 'SHA-256')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
  it('hashes abc with MD5 and SHA-1', () => {
    expect(hashText('abc', 'MD5')).toBe('900150983cd24fb0d6963f7d28e17f72')
    expect(hashText('abc', 'SHA-1')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d')
  })
  it('falls back to SHA-256 for an unknown algorithm', () => {
    expect(hashText('abc', 'nope')).toBe(hashText('abc', 'SHA-256'))
  })
  it('lists the six algorithms the page offers', () => {
    expect(HASH_ALGORITHMS).toHaveLength(6)
  })
})
