import { describe, expect, it } from 'vitest'
import { decodeHTML, encodeHTMLFull, encodeHTMLStandard, getEncodingStats } from './htmlEncoder'

describe('htmlEncoder utilities', () => {
  it('encodes critical characters in standard mode', () => {
    expect(encodeHTMLStandard('<b> & "')).toBe('&lt;b&gt; &amp; &quot;')
    expect(encodeHTMLStandard("`'")).toBe('&#96;&#39;')
  })

  it('encodes non-ASCII characters in full mode', () => {
    expect(encodeHTMLFull('héllo')).toBe('h&#233;llo')
  })

  it('returns an empty string for empty input', () => {
    expect(encodeHTMLStandard('')).toBe('')
    expect(encodeHTMLFull('')).toBe('')
    expect(decodeHTML('')).toBe('')
  })

  it('decodes named and numeric entities', () => {
    expect(decodeHTML('&lt;b&gt; &amp; &quot;')).toBe('<b> & "')
    expect(decodeHTML('&#233;')).toBe('é')
    expect(decodeHTML('&#xE9;')).toBe('é')
  })

  it('gathers encoding statistics', () => {
    const stats = getEncodingStats('a', '&lt;a&gt;')
    expect(stats.originalLength).toBe(1)
    expect(stats.entitiesCount).toBe(2)
  })
})