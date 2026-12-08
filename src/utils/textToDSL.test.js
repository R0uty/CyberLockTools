import { describe, expect, it } from 'vitest'
import { convertTextToDSL } from './textToDSL'

describe('textToDSL utilities', () => {
  it('converts a scan target description into DSL', () => {
    expect(convertTextToDSL('scan target 192.168.1.1')).toBe(
      'SCAN {\n  target: "192.168.1.1"\n}'
    )
  })

  it('converts multiple commands into blocks', () => {
    const output = convertTextToDSL('scan target 192.168.1.1\nping host 10.0.0.1')
    expect(output).toContain('SCAN {')
    expect(output).toContain('PING {')
  })

  it('returns an empty string for empty input', () => {
    expect(convertTextToDSL('')).toBe('')
  })
})