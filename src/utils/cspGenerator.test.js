import { describe, expect, it } from 'vitest'
import {
  buildCspPolicy,
  parseCspPolicy,
  generateCspHeader,
  generateCspMetaTag,
  generateReportToJSON,
  generateReportingEndpointsHeader,
  analyzeCspPolicy,
} from './cspGenerator'

describe('cspGenerator utilities', () => {
  it('builds a CSP policy from directives and flags', () => {
    const policy = buildCspPolicy({
      directives: { 'default-src': " 'self' " },
      flags: ['upgrade-insecure-requests'],
    })
    expect(policy).toBe("default-src 'self'; upgrade-insecure-requests")
  })

  it('parses a CSP policy into directives and flags', () => {
    const parsed = parseCspPolicy("default-src 'self'; script-src 'unsafe-inline'; upgrade-insecure-requests")
    expect(parsed.directives['default-src']).toBe("'self'")
    expect(parsed.directives['script-src']).toBe("'unsafe-inline'")
    expect(parsed.flags).toContain('upgrade-insecure-requests')
  })

  it('returns empty structures for a blank policy', () => {
    const parsed = parseCspPolicy('   ')
    expect(parsed).toEqual({ directives: {}, flags: [] })
  })

  it('generates a header and a meta tag', () => {
    expect(generateCspHeader("default-src 'self'")).toBe("Content-Security-Policy: default-src 'self'")
    expect(generateCspMetaTag("default-src 'self'")).toBe(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'self'">`
    )
    expect(generateCspHeader('')).toBe('')
  })

  it('escapes quotes in the meta tag', () => {
    expect(generateCspMetaTag("script-src 'unsafe-inline'")).toContain('content=')
  })

  it('generates report-to JSON', () => {
    const json = generateReportToJSON({ group: 'csp', endpoint: 'https://reports.example.com/csp' })
    expect(json).toContain('"group": "csp"')
    expect(json).toContain('https://reports.example.com/csp')
  })

  it('generates a reporting endpoints header', () => {
    expect(
      generateReportingEndpointsHeader({ group: 'csp', endpoint: 'https://reports.example.com/csp' })
    ).toBe('Reporting-Endpoints: csp="https://reports.example.com/csp"')
  })

  it('returns empty strings for report helpers without endpoints', () => {
    expect(generateReportToJSON({ group: '', endpoint: '' })).toBe('')
    expect(generateReportingEndpointsHeader({ group: '', endpoint: '' })).toBe('')
  })

  it('flags an empty policy', () => {
    const result = analyzeCspPolicy('')
    expect(result.normalizedPolicy).toBe('')
    expect(result.warnings).toContain('No CSP policy provided yet.')
  })

  it('produces warnings and positives for a representative policy', () => {
    const result = analyzeCspPolicy(
      "default-src 'self'; script-src 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; upgrade-insecure-requests; report-uri https://reports.example.com/csp"
    )
    expect(result.directiveCount).toBe(6)
    expect(result.flagsCount).toBe(1)
    expect(result.warnings.some((warning) => warning.includes("'unsafe-inline'"))).toBe(true)
    expect(result.positives.some((positive) => positive.includes("object-src 'none'"))).toBe(true)
    expect(result.positives.some((positive) => positive.includes('upgrade-insecure-requests'))).toBe(true)
  })
})