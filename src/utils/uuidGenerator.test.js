import { describe, expect, it } from 'vitest'
import {
  generateMultipleUUIDs,
  generateUUIDv1,
  generateUUIDv4,
  generateUUIDv4WithBraces,
  getUUIDVersion,
  isValidUUID,
} from './uuidGenerator'

describe('uuidGenerator utilities', () => {
  it('generates a valid v4 UUID', () => {
    const uuid = generateUUIDv4()
    expect(isValidUUID(uuid)).toBe(true)
    expect(uuid[14]).toBe('4')
  })

  it('generates a v1-style UUID with five groups', () => {
    const uuid = generateUUIDv1()
    expect(uuid.split('-')).toHaveLength(5)
    expect(isValidUUID(uuid)).toBe(true)
  })

  it('returns a braced v4 UUID', () => {
    const uuid = generateUUIDv4WithBraces()
    expect(uuid.startsWith('{')).toBe(true)
    expect(uuid.endsWith('}')).toBe(true)
    expect(isValidUUID(uuid.slice(1, -1))).toBe(true)
  })

  it('generates multiple UUIDs of the requested version', () => {
    const v4 = generateMultipleUUIDs(3, 'v4')
    const v1 = generateMultipleUUIDs(2, 'v1')
    expect(v4).toHaveLength(3)
    expect(v1).toHaveLength(2)
    expect(v4.every(isValidUUID)).toBe(true)
  })

  it('detects the UUID version', () => {
    expect(getUUIDVersion('a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d')).toBe(4)
  })

  it('rejects invalid UUIDs', () => {
    expect(isValidUUID('not-a-uuid')).toBe(false)
    expect(isValidUUID('')).toBe(false)
    expect(getUUIDVersion('nope')).toBe(0)
  })
})