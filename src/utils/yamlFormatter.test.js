import { describe, expect, it } from 'vitest'
import { formatYAML, yamlToJSON, getYAMLStats } from './yamlFormatter'

describe('yamlFormatter utilities', () => {
  it('formats YAML with 2-space indentation', () => {
    const result = formatYAML('name: Alice\nage: 30')
    expect(result.success).toBe(true)
    expect(result.type).toBe('object')
    expect(result.formatted).toContain('name: Alice')
  })

  it('rejects empty YAML', () => {
    const result = formatYAML('   ')
    expect(result.success).toBe(false)
    expect(result.error).toContain('empty')
  })

  it('rejects invalid YAML', () => {
    const result = formatYAML('name: [unclosed')
    expect(result.success).toBe(false)
    expect(result.error).toContain('YAML parsing error')
  })

  it('converts YAML to JSON', () => {
    const result = yamlToJSON('name: Alice\nage: 30')
    expect(result.success).toBe(true)
    expect(result.json).toBe('{\n  "name": "Alice",\n  "age": 30\n}')
  })

  it('reports YAML stats', () => {
    const stats = getYAMLStats('name: Alice\naddress:\n  city: Paris')
    expect(stats).not.toBeNull()
    expect(stats.type).toBe('object')
    expect(stats.keyCount).toBe(3)
    expect(stats.depth).toBe(2)
  })
})