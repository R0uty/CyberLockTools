import { describe, expect, it } from 'vitest'
import { buildDiffRows, getDiffStats, normalizeDiffInput } from './diffViewer'

describe('diffViewer utilities', () => {
  it('normalizes CRLF line endings in plain text mode', () => {
    expect(normalizeDiffInput('a\r\nb', 'text')).toBe('a\nb')
  })

  it('pretty-prints JSON input in json mode', () => {
    expect(normalizeDiffInput('{"a":1}', 'json')).toBe('{\n  "a": 1\n}')
  })

  it('keeps plain text untransformed', () => {
    expect(normalizeDiffInput('hello\nworld', 'text')).toBe('hello\nworld')
  })

  it('builds rows for identical inputs', () => {
    const rows = buildDiffRows('a\nb', 'a\nb')
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.type === 'same')).toBe(true)
  })

  it('marks removed and added lines', () => {
    const rows = buildDiffRows('a\nb', 'a\nc')
    const removed = rows.find((row) => row.type === 'removed')
    const added = rows.find((row) => row.type === 'added')

    expect(removed.leftText).toBe('b')
    expect(added.rightText).toBe('c')
  })

  it('handles empty input', () => {
    const rows = buildDiffRows('', '')
    expect(rows).toEqual([expect.objectContaining({ type: 'same', leftText: '' })])
    expect(getDiffStats(rows)).toEqual({ same: 1, added: 0, removed: 0 })
  })

  it('produces correct stats', () => {
    const rows = buildDiffRows('a\nb\nc', 'a\nc')
    expect(getDiffStats(rows)).toEqual({ same: 2, added: 0, removed: 1 })
  })
})