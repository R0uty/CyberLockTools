import { beforeAll, describe, expect, it } from 'vitest'
import { loadAdapter } from '../adapters.js'
import { getAllCategories as xxeCats, getPayloadsByCategory as xxeBy } from '../../utils/xxeGenerator.js'
import { getPayloadsByCategory as xssBy } from '../../utils/xssGenerator.js'
import { getPayloadsByCategory as sqliBy } from '../../utils/sqlInjectionGenerator.js'
import { getPayloadsByCategory as nosqlBy, fillPayloadTemplate as nosqlFill } from '../../utils/nosqlInjectionGenerator.js'
import { getPayloadsByCategory as gqlBy } from '../../utils/graphqlInjectionGenerator.js'
import { analyzeSstiProbe, fillPayloadTemplate as sstiFill, getPayloadGroupsForEngine } from '../../utils/sstiGenerator.js'

const SLUGS = ['xxe', 'xss', 'sqli', 'nosqli', 'graphql', 'ssti']
const A = {}
const run = (slug, input) => A[slug].run({ ...A[slug].defaults, ...input })
const blocks = (list, key, fill = (t) => t) => list.map((p) => `${p.name}\n${p.warning ? `WARNING: ${p.warning}\n` : ''}${fill(p[key])}`).join('\n\n')

beforeAll(async () => {
  for (const slug of SLUGS) A[slug] = await loadAdapter(slug)
})

describe('xxe', () => {
  const variants = (cat) => xxeBy(cat).flatMap(([, e]) => e.payloads)
  it('lists the default category with page placeholders applied', () => {
    const out = run('xxe', {}).output
    expect(out).toBe(blocks(variants('Information Disclosure'), 'code'))
    expect(out).toContain('<!ENTITY xxe SYSTEM "file:///etc/passwd">')
  })
  it('fills target file and attacker host like the page, blank leaves unfilled', () => {
    expect(run('xxe', { targetFile: '/tmp/x' }).output).toContain('SYSTEM "file:///tmp/x">')
    const ssrf = xxeCats().find((c) => variants(c).some((p) => p.code.includes('{CALLBACK_HOST}')))
    expect(run('xxe', { category: ssrf, attackerHost: 'evil.test' }).output).not.toContain('{CALLBACK_HOST}')
    expect(run('xxe', { category: ssrf, attackerHost: '' }).output).toContain('{CALLBACK_HOST}')
  })
  it('unknown category is an error', () => {
    expect(run('xxe', { category: 'nope' })).toEqual({ error: 'Unknown category "nope"' })
  })
})

describe('xss', () => {
  it('lists the Stored XSS payloads', () => {
    const out = run('xss', {}).output
    expect(out).toBe(blocks(xssBy('Stored XSS').flatMap(([, e]) => e.payloads), 'code'))
    expect(out).toContain('Basic alert box\n<script>alert("XSS")</script>')
  })
  it('unknown category is an error', () => {
    expect(run('xss', { category: 'nope' }).error).toMatch(/Unknown category/)
  })
})

describe('sqli', () => {
  it('lists the first category', () => {
    const out = run('sqli', {}).output
    expect(out).toBe(blocks(sqliBy('UNION_BASED'), 'payload'))
    expect(out).toContain("Basic Union Select\n' UNION SELECT NULL,NULL,NULL-- -")
  })
  it('unknown category is an error', () => {
    expect(run('sqli', { category: 'nope' }).error).toMatch(/Unknown category/)
  })
})

describe('graphql', () => {
  it('lists the introspection category', () => {
    const out = run('graphql', {}).output
    expect(out).toBe(blocks(gqlBy('INTROSPECTION'), 'payload'))
    expect(out).toContain('Full Schema Introspection\n{\n  __schema {')
  })
  it('unknown category is an error', () => {
    expect(run('graphql', { category: 'nope' }).error).toMatch(/Unknown category/)
  })
})

describe('nosqli', () => {
  const R = { USER_FIELD: 'username', PASS_FIELD: 'password', FILTER_FIELD: 'email', VALUE: 'admin', COLLECTION: 'users', REGEX_PREFIX: 'adm', ITERATIONS: '5000000' }
  it('fills placeholders with the page defaults', () => {
    const out = run('nosqli', {}).output
    expect(out).toBe(blocks(nosqlBy('AUTH_BYPASS', 'MongoDB'), 'template', (t) => nosqlFill(t, R)))
    expect(out).toContain('MongoDB $ne auth bypass\n{\n  "username": { "$ne": null },')
  })
  it('blank placeholder stays unfilled', () => {
    expect(run('nosqli', { userField: '' }).output).toContain('"{USER_FIELD}": { "$ne": null }')
  })
  it('unknown category or backend is an error', () => {
    expect(run('nosqli', { category: 'nope' }).error).toMatch(/Unknown category/)
    expect(run('nosqli', { backend: 'nope' }).error).toMatch(/Unknown backend/)
  })
})

describe('ssti', () => {
  const R = { VARIABLE: 'name', VALUE: 'rootbook', EXPRESSION: '7*7', COMMAND: 'id' }
  it('lists payload groups for the engine', () => {
    const out = run('ssti', {}).output
    const expected = getPayloadGroupsForEngine('jinja2')
      .map((g) => `${g.name}\n${blocks(g.payloads, 'template', (t) => sstiFill(t, R))}`)
      .join('\n\n')
    expect(out).toBe(expected)
    expect(out).toContain('Arithmetic probe\n{{ 7*7 }}')
  })
  it('blank placeholder stays unfilled', () => {
    expect(run('ssti', { expression: ' ' }).output).toContain('{{ {EXPRESSION} }}')
  })
  it('analyze renders the probe analysis as labelled lines', () => {
    const probe = '{{7*7}}'
    const observed = '49'
    const r = analyzeSstiProbe({ templateInput: probe, observedInput: observed })
    const out = run('ssti', { mode: 'analyze', probe, observed }).output
    expect(out.split('\n')[0]).toBe(`Summary: ${r.summary}`)
    expect(out).toContain('Likely engines:\n')
    expect(out).toContain(`  [high] ${r.findings.find((f) => f.severity === 'high').message}`)
    expect(out).toContain(`Next probes:\n${r.nextSteps.map((s) => `  ${s}`).join('\n')}`)
  })
  it('blank probe gives empty output; bad mode/engine are errors', () => {
    expect(run('ssti', { mode: 'analyze', probe: '  ' })).toEqual({ output: '' })
    expect(run('ssti', { mode: 'x' }).error).toMatch(/Unknown mode/)
    expect(run('ssti', { engine: 'x' }).error).toMatch(/Unknown engine/)
  })
})

describe('legal disclaimer', () => {
  it('is not in any default output', () => {
    for (const slug of SLUGS) expect(run(slug, {}).output).not.toMatch(/DISCLAIMER|AUTHORIZED SECURITY/i)
  })
})
