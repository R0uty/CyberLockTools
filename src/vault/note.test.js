import { describe, expect, it } from 'vitest'
import {
  createNote,
  normalizePath,
  parseFrontmatter,
  sanitizeFileName,
  serializeFrontmatter,
  titleFromPath,
} from './note'

describe('note model', () => {
  it('sanitizeFileName replaces path and reserved characters', () => {
    expect(sanitizeFileName('Recon / api.acme.test: day 2')).toBe('Recon - api.acme.test - day 2')
    expect(sanitizeFileName('  ')).toBe('Untitled')
    expect(sanitizeFileName('a\\b*c?d"e<f>g|h')).toBe('a-b-c-d-e-f-g-h')
  })
  it('sanitizeFileName reserves the link characters #, [ and ]', () => {
    expect(sanitizeFileName('C# notes')).toBe('C - notes')
    expect(sanitizeFileName('a[b]c#d')).toBe('a-b-c-d')
    expect(sanitizeFileName('[[x]]')).toBe('-x-')
  })
  it('normalizePath trims slashes, collapses repeats, adds .md', () => {
    expect(normalizePath('/Findings//F-03 ')).toBe('Findings/F-03.md')
    expect(normalizePath('Notes/a.md')).toBe('Notes/a.md')
  })
  it('normalizePath rejects traversal segments', () => {
    expect(() => normalizePath('../etc/passwd')).toThrow('Invalid path')
  })
  it('titleFromPath returns the last segment without .md', () => {
    expect(titleFromPath('Findings/F-03 JWT.md')).toBe('F-03 JWT')
  })
  it('parseFrontmatter reads YAML between --- fences', () => {
    const r = parseFrontmatter('---\nseverity: High\ntags: [jwt]\n---\n# F-03\n')
    expect(r).toEqual({ data: { severity: 'High', tags: ['jwt'] }, content: '# F-03\n', error: null })
  })
  it('parseFrontmatter returns empty data with no fence', () => {
    expect(parseFrontmatter('hello')).toEqual({ data: {}, content: 'hello', error: null })
  })
  it('parseFrontmatter tolerates invalid YAML', () => {
    const r = parseFrontmatter('---\nseverity: [High\n---\nbody')
    expect(r.data).toEqual({})
    expect(r.content).toBe('body')
    expect(r.error).toMatch(/./)
  })
  it('serializeFrontmatter round-trips', () => {
    const body = serializeFrontmatter({ severity: 'High' }, '# F-03\n')
    expect(parseFrontmatter(body).data).toEqual({ severity: 'High' })
    expect(serializeFrontmatter({}, 'x')).toBe('x')
  })
  it('createNote stamps id and times', () => {
    const n = createNote({ vaultId: 'v', path: 'a.md' })
    expect(n.body).toBe('')
    expect(n.id).toMatch(/./)
    expect(n.createdAt).toBe(n.updatedAt)
    expect(createNote({ vaultId: 'v', path: 'a.md', id: 'x' }).id).toBe('x')
  })
})
