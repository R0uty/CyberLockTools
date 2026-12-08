/* @vitest-environment jsdom */

import { describe, expect, it } from 'vitest'
import { formatXML, minifyXML, getXMLStats } from './xmlFormatter'

describe('xmlFormatter utilities', () => {
  it('formats XML with indentation', () => {
    const result = formatXML('<root><child>text</child></root>')
    expect(result.success).toBe(true)
    expect(result.formatted).toContain('<root>')
    expect(result.formatted).toContain('  <child>text</child>')
  })

  it('rejects non-string input', () => {
    const result = formatXML(null)
    expect(result.success).toBe(false)
    expect(result.error).toContain('non-empty string')
  })

  it('rejects malformed XML', () => {
    const result = formatXML('<root><child></root>')
    expect(result.success).toBe(false)
    expect(result.error).toContain('XML')
  })

  it('minifies XML', () => {
    const result = minifyXML('<root>\n  <child>text</child>\n</root>')
    expect(result.success).toBe(true)
    expect(result.minified).toBe('<root><child>text</child></root>')
  })

  it('returns null stats for invalid XML', () => {
    expect(getXMLStats('<root>')).toBeNull()
  })

  it('reports XML stats', () => {
    const stats = getXMLStats('<root id="1"><child>text</child></root>')
    expect(stats).not.toBeNull()
    expect(stats.rootElement).toBe('root')
    expect(stats.elementCount).toBe(2)
    expect(stats.attributeCount).toBe(1)
  })
})