import { describe, expect, it, vi } from 'vitest'
import { load } from 'js-yaml'
import { createNote } from './note.js'
import {
  buildBacklinks, linkNameFor, linkNamesFor, linkRoundTrips, parseLinks, renameLinks, resolveLink,
} from './links.js'

vi.mock('js-yaml', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, load: vi.fn(actual.load) }
})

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

  it('closes a fence only on a run of the same character at least as long', () => {
    expect(parseLinks('````\n```\n[[Recon]]\n````')).toEqual([])
    expect(parseLinks('````md\n[[a]]\n```\n[[b]]\n````\n[[c]]').map((l) => l.target)).toEqual(['c'])
    expect(parseLinks('~~~~\n~~~\n[[a]]\n~~~~~\n[[b]]').map((l) => l.target)).toEqual(['b'])
    expect(parseLinks('```\n[[a]]\n``` x\n[[b]]\n```\n[[c]]').map((l) => l.target)).toEqual(['c'])
  })

  it('does not open a backtick fence whose info string has a backtick', () => {
    expect(parseLinks('```a`b [[x]]\n[[y]]').map((l) => l.target)).toEqual(['x', 'y'])
  })

  it('finds frontmatter without parsing its YAML', () => {
    load.mockClear()
    const body = '---\ntags: [a]\n---\n[[Y]]'
    expect(parseLinks(body).map((l) => l.target)).toEqual(['Y'])
    expect(parseLinks('---\nbad: [\n---\n[[Z]]').map((l) => l.target)).toEqual(['Z'])
    expect(load).not.toHaveBeenCalled()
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

  it('rewrites links that the renamed note would take over to their folder form', () => {
    const login = mk('a/Login.md', '', 'l')
    const renamed = { ...before, path: 'Login.md' }
    const body = 'see [[Login#Auth|in]] and [[Recon]] and [[Other]]'
    expect(renameLinks(body, before, [before, login, other], [renamed, login, other]))
      .toBe('see [[a/Login#Auth|in]] and [[Login]] and [[Other]]')
  })

  it('returns null when the new link text would not parse back', () => {
    const hashed = { ...before, path: 'C# notes.md' }
    expect(renameLinks('[[Recon]]', before, [before, other], [hashed, other])).toBeNull()
    expect(renameLinks('[[Other]]', before, [before, other], [hashed, other])).toBe('[[Other]]')
  })

  it('writes the folder form when the new name is ambiguous', () => {
    const dup = mk('x/Scope.md')
    const inFolder = { ...before, path: 'a/Scope.md' }
    const r = renameLinks('[[Recon#H]]', before, [before, dup], [inFolder, dup])
    expect(r).toBe('[[a/Scope#H]]')
  })
})

describe('linkRoundTrips', () => {
  it('is true only when [[name]] parses to one link that resolves to the note', () => {
    const recon = mk('Recon.md')
    const hash = mk('C# notes.md')
    const bracket = mk('a]b.md')
    const notes = [recon, hash, bracket]
    expect(linkRoundTrips('Recon', recon, notes)).toBe(true)
    expect(linkRoundTrips('C# notes', hash, notes)).toBe(false)
    expect(linkRoundTrips('a]b', bracket, notes)).toBe(false)
    expect(linkRoundTrips('Recon', hash, notes)).toBe(false)
  })
})
