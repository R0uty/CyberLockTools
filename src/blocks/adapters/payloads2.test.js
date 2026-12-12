import { beforeAll, describe, expect, it } from 'vitest'
import { loadAdapter } from '../adapters.js'
import { getPayloadsByCategory as hppBy } from '../../utils/httpParameterPollutionGenerator.js'
import { getPayloadsByCategory as ssrfBy } from '../../utils/ssrfGenerator.js'
import { getPayloadsByCategory as cmdiBy } from '../../utils/commandInjectionGenerator.js'
import { getPayloadsByCategory as ldapBy } from '../../utils/ldapInjectionGenerator.js'
import { getPayloadsByCategory as ptBy } from '../../utils/pathTraversalGenerator.js'

const SLUGS = ['hpp', 'ssrf', 'cmdi', 'ldapi', 'path-traversal']
const A = {}
const run = (slug, input) => A[slug].run({ ...A[slug].defaults, ...input })
const blocks = (list, key, fill = (t) => t) => list.map((p) => `${p.name}\n${fill(p[key])}`).join('\n\n')

beforeAll(async () => {
  for (const slug of SLUGS) A[slug] = await loadAdapter(slug)
})

describe('hpp', () => {
  it('lists the first category', () => {
    const out = run('hpp', {}).output
    expect(out).toBe(blocks(hppBy('GET_POLLUTION'), 'payload'))
    expect(out).toContain('Basic GET Parameter Duplication\nGET /search?query=safe&query=<script>alert(1)</script> HTTP/1.1')
  })
  it('unknown category is an error', () => {
    expect(run('hpp', { category: 'nope' })).toEqual({ error: 'Unknown category "nope"' })
  })
})

describe('ssrf', () => {
  const oob = () => ssrfBy('DNS / OOB').flatMap(([, g]) => g.payloads)
  it('lists the Cloud Metadata category', () => {
    const out = run('ssrf', {}).output
    expect(out).toBe(blocks(ssrfBy('Cloud Metadata').flatMap(([, g]) => g.payloads), 'code'))
    expect(out).toContain('AWS IMDSv1 - Hostname\nhttp://169.254.169.254/latest/meta-data/hostname')
  })
  it('fills the callback host like the page', () => {
    const out = run('ssrf', { category: 'DNS / OOB' }).output
    expect(out).toBe(blocks(oob(), 'code', (t) => t.replace(/\{CALLBACK_HOST\}/g, 'attacker.com')))
    expect(out).toContain('HTTPS OOB\nhttps://attacker.com/')
    expect(run('ssrf', { category: 'DNS / OOB', callbackHost: 'x.test' }).output).toContain('https://x.test/')
  })
  it('blank host leaves the placeholder; $ in host is literal', () => {
    expect(run('ssrf', { category: 'DNS / OOB', callbackHost: ' ' }).output).toContain('https://{CALLBACK_HOST}/')
    expect(run('ssrf', { category: 'DNS / OOB', callbackHost: "a$&b" }).output).toContain('https://a$&b/')
    expect(run('ssrf', { category: 'DNS / OOB', callbackHost: undefined }).output).toContain('{CALLBACK_HOST}')
  })
  it('unknown category is an error', () => {
    expect(run('ssrf', { category: 'nope' }).error).toMatch(/Unknown category/)
  })
})

describe('cmdi', () => {
  it('lists the Basic category', () => {
    const out = run('cmdi', {}).output
    expect(out).toBe(blocks(cmdiBy('BASIC'), 'payload'))
    expect(out).toContain('Semicolon separator\n; id')
  })
  it('unknown category is an error', () => {
    expect(run('cmdi', { category: 'nope' }).error).toMatch(/Unknown category/)
  })
})

describe('ldapi', () => {
  it('lists the authentication bypass category', () => {
    const out = run('ldapi', {}).output
    expect(out).toBe(blocks(ldapBy('AUTHENTICATION_BYPASS'), 'payload'))
    expect(out).toContain('Wildcard bypass\n*\n\n')
    expect(out).toContain('Always-true filter (username)\n*)(uid=*))(|(uid=*')
  })
  it('unknown category is an error', () => {
    expect(run('ldapi', { category: 'nope' }).error).toMatch(/Unknown category/)
  })
})

describe('path-traversal', () => {
  it('lists the Basic category', () => {
    const out = run('path-traversal', {}).output
    expect(out).toBe(blocks(ptBy('BASIC'), 'payload'))
    expect(out).toContain('Single level up\n../')
  })
  it('unknown category is an error', () => {
    expect(run('path-traversal', { category: 'nope' }).error).toMatch(/Unknown category/)
  })
})

describe('legal disclaimer', () => {
  it('is not in any output', () => {
    for (const slug of SLUGS) for (const category of A[slug].fields.find((f) => f.name === 'category').options) {
      expect(run(slug, { category }).output).not.toMatch(/LEGAL & ETHICAL|AUTHORIZED SECURITY/i)
    }
  })
})
