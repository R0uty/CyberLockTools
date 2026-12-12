import { beforeAll, describe, expect, it } from 'vitest'
import { loadAdapter } from '../adapters.js'
import { analyzeCorsResponse, toCorsAnalysisJson } from '../../utils/corsAnalyzer.js'
import { parseHttpHeaders, toHeadersJson } from '../../utils/httpHeadersParser.js'
import { analyzeCspPolicy } from '../../utils/cspGenerator.js'

const SLUGS = ['http-headers', 'csp', 'cors']
const A = {}
const run = (slug, input) => A[slug].run({ ...A[slug].defaults, ...input })

beforeAll(async () => {
  for (const slug of SLUGS) A[slug] = await loadAdapter(slug)
})

const RESPONSE = 'HTTP/1.1 200 OK\nContent-Type: text/html\nX-Frame-Options: DENY\nSet-Cookie: a=1\nSet-Cookie: b=2'

describe('http-headers', () => {
  it('matches toHeadersJson of the parsed headers', () => {
    expect(run('http-headers', { text: RESPONSE })).toEqual({
      output: toHeadersJson(parseHttpHeaders(RESPONSE)),
    })
    const parsed = JSON.parse(run('http-headers', { text: RESPONSE }).output)
    expect(parsed.kind).toBe('response')
    expect(parsed.headerCount).toBe(4)
    expect(parsed.duplicates[0].name).toBe('set-cookie')
  })
  it('blank gives empty output', () => {
    expect(run('http-headers', { text: ' \n' })).toEqual({ output: '' })
  })
})

describe('csp', () => {
  const POLICY = "default-src 'self'; script-src 'unsafe-inline' https://cdn.example.com; object-src 'none'; upgrade-insecure-requests"
  it('lists directives and findings', () => {
    const out = run('csp', { text: POLICY }).output
    const [dirs, findings] = out.split('\n\n')
    expect(dirs).toBe(
      "Directives\ndefault-src 'self'\nscript-src 'unsafe-inline' https://cdn.example.com\nobject-src 'none'\nupgrade-insecure-requests",
    )
    expect(findings.split('\n')[0]).toBe('Findings')
    const a = analyzeCspPolicy(POLICY)
    expect(findings.split('\n').slice(1)).toEqual([
      ...a.warnings.map((m) => `warning: ${m}`),
      ...a.positives.map((m) => `good: ${m}`),
    ])
    expect(findings).toContain("warning: `script-src` allows `'unsafe-inline'`")
  })
  it('blank gives empty output', () => {
    expect(run('csp', { text: '  ' })).toEqual({ output: '' })
  })
  it('a fully hardened policy has only good findings', () => {
    const full =
      "default-src 'self'; script-src 'nonce-abc'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; report-uri /r; report-to g"
    const a = analyzeCspPolicy(full)
    expect(a.warnings).toEqual([])
    expect(run('csp', { text: full }).output).not.toContain('warning:')
  })
})

describe('cors', () => {
  const RAW = 'HTTP/1.1 200 OK\nAccess-Control-Allow-Origin: https://evil.example\nAccess-Control-Allow-Credentials: true'
  it('matches toCorsAnalysisJson', () => {
    const expected = toCorsAnalysisJson(
      analyzeCorsResponse({
        rawHeaders: RAW,
        requestOrigin: 'https://evil.example',
        credentialsRequested: true,
        requestMethod: 'GET',
        requestHeaders: '',
      }),
    )
    expect(run('cors', { rawHeaders: RAW })).toEqual({ output: expected })
    expect(JSON.parse(expected).policyType).toBe('credentialed-specific-origin')
  })
  it('honours the other fields', () => {
    const out = run('cors', { rawHeaders: RAW, requestOrigin: 'https://other.example', credentialsRequested: false, requestMethod: 'put' })
    const parsed = JSON.parse(out.output)
    expect(parsed.requestContext).toMatchObject({ origin: 'https://other.example', credentialsRequested: false, method: 'PUT' })
  })
  it('blank gives empty output', () => {
    expect(run('cors', { rawHeaders: '  ' })).toEqual({ output: '' })
  })
})
