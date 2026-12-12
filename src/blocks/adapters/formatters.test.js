/* @vitest-environment jsdom */
import { beforeAll, describe, expect, it } from 'vitest'
import { loadAdapter } from '../adapters.js'

const SLUGS = ['yaml', 'markdown', 'xml', 'sql-format', 'csv', 'css']
const A = {}
const run = (slug, input) => A[slug].run({ ...A[slug].defaults, ...input })

beforeAll(async () => {
  for (const slug of SLUGS) A[slug] = await loadAdapter(slug)
})

// About 200 kB built from a repeated valid snippet; must finish well inside 2 s.
function timed(slug, input) {
  const start = performance.now()
  const result = run(slug, input)
  const ms = performance.now() - start
  return { result, ms }
}
const repeat = (snippet, size = 200_000) => snippet.repeat(Math.ceil(size / snippet.length))

describe('yaml', () => {
  it('formats', () => {
    expect(run('yaml', { text: 'name: Alice\nage: 30' })).toEqual({ output: 'name: Alice\nage: 30' })
  })
  it('converts to JSON', () => {
    expect(run('yaml', { text: 'name: Alice\nage: 30', mode: 'to-json' })).toEqual({
      output: '{\n  "name": "Alice",\n  "age": 30\n}',
    })
  })
  it('blank gives empty output', () => {
    expect(run('yaml', { text: '  \n' })).toEqual({ output: '' })
  })
  it('invalid YAML gives an error', () => {
    expect(run('yaml', { text: 'name: [unclosed' }).error).toContain('YAML parsing error')
  })
  it('handles about 200 kB in under 2 s', () => {
    for (const mode of ['format', 'to-json']) {
      const { result, ms } = timed('yaml', { text: repeat('- name: Alice\n  age: 30\n'), mode })
      expect(result.output.length).toBeGreaterThan(100_000)
      expect(ms).toBeLessThan(2000)
    }
  })
})

describe('markdown', () => {
  it('renders sanitized HTML source', () => {
    expect(run('markdown', { text: '# Hi\n\n**bold**' })).toEqual({
      output: '<h1>Hi</h1>\n<p><strong>bold</strong></p>\n',
    })
  })
  it('does not let a script survive', () => {
    const { output } = run('markdown', {
      text: 'ok\n\n<script>alert(1)</script>\n\n<img src=x onerror="alert(2)">\n\n[a](javascript:alert(3))',
    })
    expect(output).not.toMatch(/<script/i)
    expect(output).not.toContain('onerror')
    expect(output).not.toContain('javascript:')
    expect(output).toContain('ok')
  })
  it('blank gives empty output', () => {
    expect(run('markdown', { text: ' \n ' })).toEqual({ output: '' })
  })
  it('handles about 200 kB in under 2 s', () => {
    const { result, ms } = timed('markdown', { text: repeat('## Title\n\nSome *text* with `code` and [a link](https://example.com).\n\n') })
    expect(result.output).toContain('<h2>Title</h2>')
    expect(ms).toBeLessThan(2000)
  })
})

describe('xml', () => {
  it('formats with indentation', () => {
    const { output } = run('xml', { text: '<root><child>text</child></root>' })
    expect(output).toContain('<root>')
    expect(output).toContain('  <child>text</child>')
  })
  it('minifies', () => {
    expect(run('xml', { text: '<root>\n  <child>text</child>\n</root>', mode: 'minify' })).toEqual({
      output: '<root><child>text</child></root>',
    })
  })
  it('blank gives empty output', () => {
    expect(run('xml', { text: '' })).toEqual({ output: '' })
  })
  it('malformed XML gives an error', () => {
    expect(run('xml', { text: '<root><child></root>' }).error).toContain('XML')
  })
  it('handles about 200 kB in under 2 s', () => {
    const body = repeat('<item id="1"><name>Alice</name></item>')
    for (const mode of ['format', 'minify']) {
      const { result, ms } = timed('xml', { text: `<root>${body}</root>`, mode })
      expect(result.output.length).toBeGreaterThan(100_000)
      expect(ms).toBeLessThan(2000)
    }
  })
})

describe('sql-format', () => {
  it('formats', () => {
    expect(run('sql-format', { text: 'SELECT * FROM users WHERE id = 1' })).toEqual({
      output: 'SELECT *\nFROM users\nWHERE id = 1',
    })
  })
  it('minifies', () => {
    expect(run('sql-format', { text: 'SELECT * FROM users WHERE id = 1', mode: 'minify' })).toEqual({
      output: 'SELECT*FROM users WHERE id=1',
    })
  })
  it('blank gives empty output', () => {
    expect(run('sql-format', { text: '   ' })).toEqual({ output: '' })
  })
  it('text without a keyword gives an error', () => {
    expect(run('sql-format', { text: 'just some text' }).error).toContain('valid SQL keyword')
  })
  it('handles about 200 kB in under 2 s', () => {
    const text = repeat('SELECT id, name FROM users WHERE id = 1 AND name = \'a\'; ')
    for (const mode of ['format', 'minify']) {
      const { result, ms } = timed('sql-format', { text, mode })
      expect(result.output.length).toBeGreaterThan(100_000)
      expect(ms).toBeLessThan(2000)
    }
  })
})

describe('csv', () => {
  it('formats and neutralizes formula cells by default', () => {
    const { output } = run('csv', { text: 'name,note\nAlice,=2+3' })
    expect(output).toContain("'=2+3")
  })
  it('can keep formula cells raw', () => {
    const { output } = run('csv', { text: 'name,note\nAlice,=2+3', sanitizeFormulas: false })
    expect(output).toContain('=2+3')
    expect(output).not.toContain("'=2+3")
  })
  it('converts CSV to JSON', () => {
    expect(JSON.parse(run('csv', { text: 'name,age\nAlice,30', mode: 'to-json' }).output)).toEqual([
      { name: 'Alice', age: '30' },
    ])
  })
  it('converts JSON to CSV with formula neutralization', () => {
    const json = JSON.stringify([{ name: 'Alice', note: '+SUM(1,2)' }])
    expect(run('csv', { text: json, mode: 'from-json' }).output).toContain("'+SUM(1,2)")
    expect(run('csv', { text: json, mode: 'from-json', sanitizeFormulas: false }).output).toContain('+SUM(1,2)')
  })
  it('blank gives empty output', () => {
    expect(run('csv', { text: '\n' })).toEqual({ output: '' })
  })
  it('invalid JSON gives an error', () => {
    expect(run('csv', { text: '{not json', mode: 'from-json' }).error).toBeTruthy()
  })
  it('handles about 200 kB in under 2 s', () => {
    const csv = 'name,age,note\n' + repeat('Alice,30,"hello, world"\n')
    const modes = [['format', csv], ['to-json', csv]]
    const json = JSON.stringify(Array.from({ length: 4000 }, (_, i) => ({ name: 'Alice' + i, age: 30, note: 'hello world' })))
    modes.push(['from-json', repeat(json.slice(1, -1) + ',', 200_000).replace(/^/, '[').replace(/,$/, ']')])
    for (const [mode, text] of modes) {
      const { result, ms } = timed('csv', { text, mode })
      expect(result.error).toBeUndefined()
      expect(result.output.length).toBeGreaterThan(50_000)
      expect(ms).toBeLessThan(2000)
    }
  })
})

describe('css', () => {
  it('formats', () => {
    const { output } = run('css', { text: 'a{color:red;}' })
    expect(output).toContain('a {')
    expect(output).toContain('  color:red;')
  })
  it('minifies', () => {
    expect(run('css', { text: 'a { color: red; }', mode: 'minify' })).toEqual({ output: 'a{color:red}' })
  })
  it('blank gives empty output', () => {
    expect(run('css', { text: ' ' })).toEqual({ output: '' })
  })
  it('handles about 200 kB in under 2 s', () => {
    const text = repeat('.card { color: red; margin: 0 auto; }\n')
    for (const mode of ['format', 'minify']) {
      const { result, ms } = timed('css', { text, mode })
      expect(result.output.length).toBeGreaterThan(100_000)
      expect(ms).toBeLessThan(2000)
    }
  })
})
