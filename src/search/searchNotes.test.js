import { describe, expect, it } from 'vitest'
import { searchNotes, normalizeQuery, relocate, SNIPPET_RADIUS } from './searchNotes.js'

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
  it('tool blocks match decoded values and point at the block', () => {
    const body = "intro\n```tool:jwt-debugger\ninput:\n  token: 'admin''--'\noutput: \"line one\\nsecret two\"\n```\n"
    const r = searchNotes([n('1', 'x.md', body)], "admin'--")
    expect(r.totalMatches).toBe(1)
    expect(r.groups[0].hits[0].block).toEqual({ from: 6 })
    expect(r.groups[0].hits[0].snippet).toContain("admin'--")
    expect(searchNotes([n('1', 'x.md', body)], 'secret two').totalMatches).toBe(1)
    expect(searchNotes([n('1', 'x.md', body)], "''--").totalMatches).toBe(0)
  })
  it('unreadable tool YAML is searched raw', () => {
    expect(searchNotes([n('1', 'x.md', '```tool:jwt-debugger\ninput: [oops\n```')], 'oops').totalMatches).toBe(1)
  })
  it('path matches list the note', () => {
    const g = searchNotes([n('1', 'Acme/SQLi.md', 'nothing')], 'sqli').groups[0]
    expect(g.pathMatch).toBe(true)
    expect(g.hits).toEqual([])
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

describe('relocate', () => {
  it('finds the hit again', () => {
    expect(relocate('aa hit', { from: 3, to: 6, text: 'hit', line: 1 })).toEqual({ from: 3, to: 6 })
    expect(relocate('new\naa hit', { from: 3, to: 6, text: 'hit', line: 1 })).toEqual({ from: 7, to: 10 })
    expect(relocate('a\nb\nc', { from: 0, to: 3, text: 'gone', line: 2 })).toEqual({ from: 2, to: 2 })
    expect(relocate('a', { from: 0, to: 3, text: 'gone', line: 9 })).toEqual({ from: 0, to: 0 })
  })
})
