import { describe, expect, it, vi } from 'vitest'
import { expectFast } from '../test/timing.js'
import { searchNotes, normalizeQuery, relocate, SNIPPET_RADIUS, blockCacheSize } from './searchNotes.js'
import { parseBlockBody } from '../blocks/blockFormat.js'

vi.mock('../blocks/blockFormat.js', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, parseBlockBody: vi.fn(actual.parseBlockBody) }
})

const n = (id, path, body) => ({ id, path, body })

describe('searchNotes', () => {
  it('matches literally, case-insensitive by default', () => {
    const r = searchNotes([n('1', 'x.md', 'axb\na.b\nA.B')], 'a.b')
    expect(r.totalMatches).toBe(2)
    expect(r.groups[0].hits.map(h => h.line)).toEqual([2, 3])
  })
  it('match case', () => {
    expect(searchNotes([n('1', 'x.md', 'A.B a.b')], 'a.b', { matchCase: true }).totalMatches).toBe(1)
  })
  it('payloads match as typed', () => {
    expect(searchNotes([n('1', 'x.md', "user=admin'-- \nadmin")], "admin'--").totalMatches).toBe(1)
  })
  it('offsets survive length-changing case folding', () => {
    const body = 'İstanbul token'
    const h = searchNotes([n('1', 'x.md', body)], 'token').groups[0].hits[0]
    expect(body.slice(h.from, h.to)).toBe('token')
  })
  it('every match on a line is marked, non-overlapping', () => {
    const h = searchNotes([n('1', 'x.md', 'aaaa')], 'aa').groups[0].hits[0]
    expect(h.marks).toHaveLength(2)
  })
  it('CRLF bodies count lines and offsets as LF', () => {
    const h = searchNotes([n('1', 'x.md', 'one\r\ntwo hit')], 'hit').groups[0].hits[0]
    expect(h.line).toBe(2)
    expect(h.from).toBe(8)
  })
  it('a lone CR counts as a line break', () => {
    const h = searchNotes([n('1', 'x.md', 'one\rtwo hit')], 'hit').groups[0].hits[0]
    expect(h.line).toBe(2)
    expect(h.from).toBe(8)
  })
  it('parses a tool block once across repeated searches', () => {
    const body = '```tool:jwt-debugger\ninput:\n  token: cachedvalue\n```\n'
    const notes = [n('1', 'x.md', body)]
    parseBlockBody.mockClear()
    expect(searchNotes(notes, 'cachedvalue').totalMatches).toBe(1)
    expect(searchNotes(notes, 'value').totalMatches).toBe(1)
    expect(parseBlockBody).toHaveBeenCalledTimes(1)
  })
  it('holds only the current blocks and re-parses only changed ones, above any old cap', () => {
    const mk = (tag) => Array.from({ length: 6000 }, (_, i) => n(String(i), `n${String(i).padStart(5, '0')}.md`, `\`\`\`tool:jwt-debugger\ninput:\n  token: ${tag}${i}\n\`\`\`\n`))
    const notes = mk('v')
    searchNotes(notes, 'v1')
    parseBlockBody.mockClear()
    searchNotes(notes, 'v2')
    expect(parseBlockBody).toHaveBeenCalledTimes(0)
    expect(blockCacheSize()).toBe(6000)
    const edited = notes.slice(0, 5999).concat([n('5999', 'n05999.md', notes[5999].body.replace('v5999', 'w5999'))])
    searchNotes(edited, 'v1')
    expect(parseBlockBody).toHaveBeenCalledTimes(1)
    searchNotes(edited.slice(0, 10), 'v1')
    expect(blockCacheSize()).toBe(10)
  })
  it('tool blocks match decoded values and point at the block', () => {
    const body = "intro\n```tool:jwt-debugger\ninput:\n  token: 'admin''--'\noutput: \"line one\\nsecret two\"\n```\n"
    const r = searchNotes([n('1', 'x.md', body)], "admin'--")
    expect(r.totalMatches).toBe(1)
    expect(r.groups[0].hits[0].block).toEqual({ from: 6 })
    expect(r.groups[0].hits[0].text).toBe('')
    expect(r.groups[0].hits[0].snippet).toContain("admin'--")
    expect(searchNotes([n('1', 'x.md', body)], 'secret two').totalMatches).toBe(1)
    expect(searchNotes([n('1', 'x.md', body)], "''--").totalMatches).toBe(0)
  })
  it('unreadable tool YAML is searched raw', () => {
    expect(searchNotes([n('1', 'x.md', '```tool:jwt-debugger\ninput: [oops\n```')], 'oops').totalMatches).toBe(1)
  })
  it('path matches list the note', () => {
    const r = searchNotes([n('1', 'Acme/SQLi.md', 'nothing')], 'sqli')
    const g = r.groups[0]
    expect(g.pathMatch).toBe(true)
    expect(g.hits).toEqual([])
    expect(g.matchCount).toBe(1)
    expect(r.totalMatches).toBe(1)
    expect(r.totalNotes).toBe(1)
  })
  it('limits: 20 per note, 200 total, exact counts', () => {
    const big = Array.from({ length: 30 }, () => 'hit').join('\n')
    const notes = Array.from({ length: 12 }, (_, i) => n(String(i), `n${String(i).padStart(2, '0')}.md`, big))
    const r = searchNotes(notes, 'hit')
    expect(r.totalMatches).toBe(360)
    expect(r.totalNotes).toBe(12)
    expect(r.groups[0].hits).toHaveLength(20)
    expect(r.groups[0].hiddenLines).toBe(10)
    expect(r.shownLines).toBe(200)
    expect(r.truncated).toBe(true)
  })
  it('huge lines give a bounded snippet', () => {
    const body = 'x'.repeat(100000) + 'needle' + 'y'.repeat(100000)
    const h = searchNotes([n('1', 'x.md', body)], 'needle').groups[0].hits[0]
    expect(h.snippet.length).toBeLessThanOrEqual(2 * SNIPPET_RADIUS + 'needle'.length + 2)
  })
  it('empty or blank query finds nothing; newline cuts the query', () => {
    expect(searchNotes([n('1', 'x.md', 'a')], '   ').groups).toEqual([])
    expect(normalizeQuery('  ab\ncd ')).toBe('ab')
  })
})

describe('searchNotes details', () => {
  const tool = (inner, slug = 'x') => '```tool:' + slug + '\n' + inner + '\n```\n'
  it('truncated only when the total cap suppressed lines', () => {
    const one = searchNotes([n('1', 'x.md', Array.from({ length: 30 }, () => 'hit').join('\n'))], 'hit')
    expect(one.shownLines).toBe(20)
    expect(one.truncated).toBe(false)
    const notes = Array.from({ length: 11 }, (_, i) => n(String(i), `n${String(i).padStart(2, '0')}.md`, Array.from({ length: 20 }, () => 'hit').join('\n')))
    const r = searchNotes(notes, 'hit')
    expect(r.truncated).toBe(true)
    expect(r.groups[10].hits).toEqual([])
    expect(r.groups[10].hiddenLines).toBe(20)
  })
  it('tool inputs: nested values found unescaped, key names never match', () => {
    const body = tool('input:\n  token: abc\n  obj:\n    q: \'say "needle"\'\n  list: [one, 2]')
    expect(searchNotes([n('1', 'x.md', body)], 'say "needle"').totalMatches).toBe(1)
    expect(searchNotes([n('1', 'x.md', body)], 'token').totalMatches).toBe(0)
    expect(searchNotes([n('1', 'x.md', body)], 'obj.q').totalMatches).toBe(0)
    const h = searchNotes([n('1', 'x.md', body)], 'abc').groups[0].hits[0]
    expect(h.snippet).toBe('token: abc')
    expect(h.marks).toEqual([[7, 10]])
    expect(searchNotes([n('1', 'x.md', body)], '2').totalMatches).toBe(1)
    expect(searchNotes([n('1', 'x.md', body)], 'obj.q: say').totalMatches).toBe(0)
    expect(searchNotes([n('1', 'x.md', body)], 'needle').groups[0].hits[0].snippet).toBe('obj.q: say "needle"')
  })
  it('snippets never split a surrogate pair', () => {
    const h = searchNotes([n('1', 'x.md', 'a' + '😀'.repeat(60) + 'hit' + '😀'.repeat(60))], 'hit').groups[0].hits[0]
    expect(h.snippet.isWellFormed()).toBe(true)
  })
  it('folds final sigma', () => {
    expect(searchNotes([n('1', 'x.md', 'ΟΔΟΣ')], 'οδος').totalMatches).toBe(1)
    expect(searchNotes([n('1', 'x.md', 'οδος')], 'ΟΔΟΣ').totalMatches).toBe(1)
  })
  it('many unclosed tool openers stay fast', () => {
    const body = Array.from({ length: 2000 }, () => '```tool:x').join('\n') + '\nneedle'
    const t = performance.now()
    expect(searchNotes([n('1', 'x.md', body)], 'needle').totalMatches).toBe(1)
    expectFast(performance.now() - t, 200)
  })
  it('emoji and matchCase with folding keep offsets', () => {
    const body = '😀 İ hit'
    const h = searchNotes([n('1', 'x.md', body)], 'hit').groups[0].hits[0]
    expect(body.slice(h.from, h.to)).toBe('hit')
    expect(searchNotes([n('1', 'x.md', 'İ HIT hit')], 'hit', { matchCase: true }).groups[0].hits[0].marks).toEqual([[6, 9]])
  })
  it.each([
    ['list item', '- ' + '```tool:x\ninput:\n  a: 1\n```'],
    ['blockquote', '> ```tool:x\n> input:\n> ```'],
    ['four backticks', '````md\n```\ninner\n```\n````'],
    ['unclosed tool', '```tool:x\ninput: [oops'],
    ['crlf tool', '```tool:x\r\ninput:\r\n  a: 1\r\n```'],
    ['tilde', '~~~tool:x\ninput:\n  a: 1\n~~~'],
  ])('text after a %s block is found', (_, block) => {
    const body = 'before\n' + block + '\nafter needle'
    const r = searchNotes([n('1', 'x.md', body)], 'needle')
    expect(r.totalMatches).toBe(1)
    expect(r.groups[0].hits[0].line).toBe(body.replace(/\r\n/g, '\n').split('\n').length)
  })
  it('tilde tool block value is decoded', () => {
    expect(searchNotes([n('1', 'x.md', '~~~tool:x\ninput:\n  a: zed\n~~~')], 'zed').groups[0].hits[0].block).toEqual({ from: 0 })
  })
})

describe('relocate', () => {
  it('finds the hit again', () => {
    expect(relocate('aa hit', { from: 3, to: 6, text: 'hit', line: 1 })).toEqual({ from: 3, to: 6 })
    expect(relocate('new\naa hit', { from: 3, to: 6, text: 'hit', line: 1 })).toEqual({ from: 7, to: 10 })
    expect(relocate('a\nb\nc', { from: 0, to: 3, text: 'gone', line: 2 })).toEqual({ from: 2, to: 2 })
    expect(relocate('a', { from: 0, to: 3, text: 'gone', line: 9 })).toEqual({ from: 0, to: 0 })
  })
  it('block hits land on the fence line', () => {
    const body = 'intro\n```tool:x\ninput:\n  a: 1\noutput: hello needle\n```\n'
    const h = searchNotes([{ id: '1', path: 'x.md', body }], 'needle').groups[0].hits[0]
    expect(relocate(body, h)).toEqual({ from: 6, to: 6 })
  })
  it('ties go to the earlier occurrence; CRLF bodies are normalised', () => {
    expect(relocate('hit\nx\nhit', { from: 99, to: 102, text: 'hit', line: 2 })).toEqual({ from: 0, to: 3 })
    expect(relocate('a\r\nb hit', { from: 99, to: 102, text: 'hit', line: 2 })).toEqual({ from: 4, to: 7 })
  })
})
