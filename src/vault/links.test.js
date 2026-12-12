import { describe, expect, it } from 'vitest'
import { createNote } from './note.js'
import { buildBacklinks, linkNameFor, linkNamesFor, parseLinks, renameLinks, resolveLink } from './links.js'

const mk = (path, body = '', id) => createNote({ vaultId: 'v', path, body, id: id ?? path })

describe('parseLinks', () => {
  it('parses targets, headings and aliases with offsets', () => {
    const body = 'see [[Recon]] and [[web/Login#Auth|login]]'
    const links = parseLinks(body)
    expect(links.map((l) => l.target)).toEqual(['Recon', 'web/Login'])
    expect(links[1].heading).toBe('Auth')
    expect(links[1].alias).toBe('login')
    expect(body.slice(links[0].from, links[0].to)).toBe('[[Recon]]')
    expect(body.slice(links[1].from, links[1].to)).toBe('[[web/Login#Auth|login]]')
  })

  it('ignores fences, inline code and frontmatter', () => {
    expect(parseLinks('```tool:base64\n[[x]]\n```')).toEqual([])
    expect(parseLinks('~~~\n[[x]]\n~~~')).toEqual([])
    expect(parseLinks('```\n[[x]]')).toEqual([])
    expect(parseLinks('`[[x]]`')).toEqual([])
    expect(parseLinks('``a ` [[x]]``')).toEqual([])
    expect(parseLinks('---\nk: [[x]]\n---\nbody')).toEqual([])
    expect(parseLinks('```\n~~~\n[[x]]\n```')).toEqual([])
  })

  it('keeps offsets relative to the full body after frontmatter', () => {
    const body = '---\na: 1\n---\nhi [[Y]]'
    const [l] = parseLinks(body)
    expect(body.slice(l.from, l.to)).toBe('[[Y]]')
  })

  it('treats an unmatched backtick run as literal', () => {
    expect(parseLinks('a ` [[x]]').map((l) => l.target)).toEqual(['x'])
  })

  it('finds links after a closed fence', () => {
    expect(parseLinks('```\n[[a]]\n```\n[[b]]').map((l) => l.target)).toEqual(['b'])
  })

  it('ignores embeds and empty or multiline links', () => {
    expect(parseLinks('![[img]]')).toEqual([])
    expect(parseLinks('[[]]')).toEqual([])
    expect(parseLinks('[[ ]]')).toEqual([])
    expect(parseLinks('[[a\nb]]')).toEqual([])
  })

  it('truncates the source line', () => {
    const [l] = parseLinks(`[[a]]${'x'.repeat(295)}`)
    expect(l.line.length).toBe(121)
    expect(l.line.endsWith('…')).toBe(true)
  })
})

describe('resolveLink', () => {
  const recon = mk('Recon.md')
  const a = mk('a/Login.md')
  const bc = mk('b/c/Login.md')
  const notes = [recon, bc, a]

  it('is case-insensitive and tolerates .md and a leading slash', () => {
    expect(resolveLink('recon', notes)).toBe(recon)
    expect(resolveLink('Recon.md', notes)).toBe(recon)
    expect(resolveLink('/Recon', notes)).toBe(recon)
    expect(resolveLink(' Recon ', notes)).toBe(recon)
  })

  it('picks the shortest path for ambiguous names and honours folder paths', () => {
    expect(resolveLink('Login', notes)).toBe(a)
    expect(resolveLink('b/c/login', notes)).toBe(bc)
  })

  it('returns null for unknown or empty targets', () => {
    expect(resolveLink('nope', notes)).toBeNull()
    expect(resolveLink('  ', notes)).toBeNull()
    expect(resolveLink('/', notes)).toBeNull()
  })
})

describe('linkNameFor', () => {
  it('uses the name when unique and the folder form otherwise', () => {
    const recon = mk('Recon.md')
    const bc = mk('b/c/Login.md')
    const a = mk('a/Login.md')
    expect(linkNameFor(recon, [recon, bc])).toBe('Recon')
    expect(linkNameFor(bc, [recon, bc, a])).toBe('b/c/Login')
  })
})

describe('linkNamesFor', () => {
  it('matches linkNameFor for every note', () => {
    const notes = [mk('Recon.md'), mk('b/c/Login.md'), mk('a/Login.md')]
    const names = linkNamesFor(notes)
    for (const n of notes) expect(names.get(n.id)).toBe(linkNameFor(n, notes))
    expect(names.get('Recon.md')).toBe('Recon')
    expect(names.get('a/Login.md')).toBe('a/Login')
  })

  it('treats a case-only name clash as shared', () => {
    const lower = mk('a/login.md')
    const upper = mk('b/Login.md')
    const notes = [lower, upper]
    expect(linkNameFor(lower, notes)).toBe('a/login')
    expect(linkNameFor(upper, notes)).toBe('b/Login')
    const names = linkNamesFor(notes)
    expect(names.get(lower.id)).toBe('a/login')
    expect(names.get(upper.id)).toBe('b/Login')
  })
})

describe('buildBacklinks', () => {
  it('records per-link entries, skipping self links', () => {
    const b = mk('B.md', '')
    const a = mk('A.md', 'to [[B]]\n[[A]] self\nagain [[b]]')
    const map = buildBacklinks([a, b])
    expect(map.get('B.md')).toEqual([
      { sourceId: 'A.md', line: 'to [[B]]' },
      { sourceId: 'A.md', line: 'again [[b]]' },
    ])
    expect(map.has('A.md')).toBe(false)
  })
})

describe('renameLinks', () => {
  const other = mk('Other.md')
  const before = mk('Recon.md', '', 'r')
  const after = { ...before, path: 'Scope.md' }

  it('rewrites links keeping heading and alias', () => {
    const body = '[[Recon#Ports|p]] [[Other]]'
    expect(renameLinks(body, before, [before, other], [after, other])).toBe('[[Scope#Ports|p]] [[Other]]')
  })

  it('leaves code and unrelated bodies unchanged', () => {
    const body = '```\n[[Recon]]\n```\n`[[Recon]]`'
    expect(renameLinks(body, before, [before, other], [after, other])).toBe(body)
  })

  it('writes the folder form when the new name is ambiguous', () => {
    const dup = mk('x/Scope.md')
    const inFolder = { ...before, path: 'a/Scope.md' }
    const r = renameLinks('[[Recon#H]]', before, [before, dup], [inFolder, dup])
    expect(r).toBe('[[a/Scope#H]]')
  })
})
