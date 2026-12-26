import { describe, expect, it } from 'vitest'
import { parseFrontmatter } from './note.js'
import {
  SEVERITIES,
  SEVERITY_LABELS,
  STATUS_LABELS,
  engagementFolderName,
  engagementFor,
  engagementProblems,
  engagementTemplate,
  findEngagements,
  findingTemplate,
  findingsFor,
  formatDate,
  noteType,
  normalizeSeverity,
  normalizeStatus,
  parseCvss, setFindingStatus } from './engagement.js'

const note = (id, path, type, extra = '') => ({
  id,
  path,
  body: type ? `---\ntype: ${type}\n${extra}---\nBody\n` : 'Body\n',
})

describe('constants', () => {
  it('lists severities in order with labels', () => {
    expect(SEVERITIES).toEqual(['critical', 'high', 'medium', 'low', 'info'])
    expect(SEVERITY_LABELS.info).toBe('Info')
    expect(STATUS_LABELS['false-positive']).toBe('False positive')
  })
})

describe('normalizeSeverity', () => {
  it('normalises case, whitespace and aliases', () => {
    expect(normalizeSeverity('High')).toBe('high')
    expect(normalizeSeverity(' informational ')).toBe('info')
    expect(normalizeSeverity('urgent')).toBeNull()
    expect(normalizeSeverity(undefined)).toBeNull()
  })
})

describe('normalizeStatus', () => {
  it('normalises aliases and defaults to open', () => {
    expect(normalizeStatus('False Positive')).toBe('false-positive')
    expect(normalizeStatus('accepted risk')).toBe('accepted')
    expect(normalizeStatus('weird')).toBe('open')
    expect(normalizeStatus(undefined)).toBe('open')
  })
})

describe('parseCvss', () => {
  it('handles numbers, strings, vectors and junk', () => {
    expect(parseCvss(9.8)).toEqual({ score: 9.8, text: '9.8', valid: true })
    expect(parseCvss('7.5').score).toBe(7.5)
    expect(parseCvss(11)).toEqual({ score: null, text: '11', valid: false })
    const v = parseCvss('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H')
    expect(v.score).toBeNull()
    expect(v.valid).toBe(true)
    expect(v.text).toMatch(/^CVSS:3\.1/)
    expect(parseCvss('bogus').valid).toBe(false)
    const v4 = parseCvss('CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N')
    expect(v4).toMatchObject({ score: null, valid: true })
    expect(v4.text).toMatch(/^CVSS:4\.0\//)
    expect(parseCvss('')).toEqual({ score: null, text: null, valid: true })
    expect(parseCvss(undefined)).toEqual({ score: null, text: null, valid: true })
  })
})

describe('formatDate', () => {
  it('formats strings and Dates in UTC', () => {
    expect(formatDate('2026-12-14')).toBe('14 December 2026')
    expect(formatDate(new Date('2026-12-14'))).toBe('14 December 2026')
    expect(formatDate('soon')).toBe('soon')
  })

  it('does not roll impossible dates over', () => {
    expect(formatDate('2026-02-31')).toBe('2026-02-31')
    expect(formatDate('2026-13-01')).toBe('2026-13-01')
    expect(formatDate('2028-02-29')).toBe('29 February 2028')
  })
})

describe('engagement discovery', () => {
  const acmeE = note('e1', 'Acme 2026-12/Engagement.md', 'engagement', 'client: Acme\n')
  const sqli = note('f1', 'Acme 2026-12/Findings/SQLi.md', 'finding')
  const subE = note('e2', 'Acme 2026-12/Sub/Engagement.md', 'Engagement')
  const xss = note('f2', 'Acme 2026-12/Sub/XSS.md', 'finding')
  const loose = note('f3', 'Loose.md', 'finding')
  const root = note('e3', 'Root.md', 'engagement')
  const notes = [acmeE, sqli, subE, xss, loose, root, note('n1', 'Plain.md', null)]

  it('detects note type case-insensitively', () => {
    expect(noteType(subE)).toBe('engagement')
    expect(noteType(sqli)).toBe('finding')
    expect(noteType(notes[6])).toBeNull()
  })

  it('finds engagements, ignoring root notes', () => {
    const found = findEngagements(notes)
    expect(found.map((e) => e.folder)).toEqual(['Acme 2026-12', 'Acme 2026-12/Sub'])
    expect(found[0].data.client).toBe('Acme')
  })

  it('scopes findings to their nearest engagement', () => {
    const [acme, sub] = findEngagements(notes)
    expect(findingsFor(acme, notes).map((f) => f.note.id)).toEqual(['f1'])
    expect(findingsFor(sub, notes).map((f) => f.note.id)).toEqual(['f2'])
  })

  it('resolves the engagement for a note', () => {
    expect(engagementFor('f2', notes).folder).toBe('Acme 2026-12/Sub')
    expect(engagementFor('f1', notes).folder).toBe('Acme 2026-12')
    expect(engagementFor('f3', notes)).toBeNull()
    expect(engagementFor('missing', notes)).toBeNull()
  })

  it('reports duplicate engagement notes in one folder', () => {
    const dup = [note('b', 'X/B.md', 'engagement'), note('a', 'X/A.md', 'engagement')]
    expect(findEngagements(dup)[0].note.id).toBe('a')
    expect(engagementProblems(dup)).toEqual([{ folder: 'X', noteIds: ['a', 'b'] }])
    expect(engagementProblems(notes)).toEqual([])
  })
})

describe('findings with invalid yaml', () => {
  it('keeps a finding whose later frontmatter is broken', () => {
    const e = note('e', 'A/Engagement.md', 'engagement')
    const bad = { id: 'bad', path: 'A/Bad.md', body: '---\ntype: finding\nseverity: [oops\n---\nx' }
    const out = findingsFor(findEngagements([e, bad])[0], [e, bad])
    expect(out).toHaveLength(1)
    expect(out[0].error).toBeTruthy()
  })
})

describe('engagementFolderName', () => {
  it('sanitises the client and appends year-month', () => {
    expect(engagementFolderName('Acme/Corp', new Date(2026, 11, 14))).toBe('Acme-Corp 2026-12')
    expect(engagementFolderName('???', new Date(2026, 11, 14))).toBe('Engagement 2026-12')
    expect(engagementFolderName('', new Date(2026, 11, 14))).toBe('Engagement 2026-12')
  })

  it('uses the local date, not UTC', () => {
    expect(engagementFolderName('Acme', new Date(2027, 0, 1, 0, 30))).toBe('Acme 2027-01')
    expect(engagementFolderName('Acme', new Date(2026, 11, 31, 23, 30))).toBe('Acme 2026-12')
  })

  it('leaves the suffix off when the date is missing or invalid', () => {
    expect(engagementFolderName('Acme')).toBe('Acme')
    expect(engagementFolderName('Acme', new Date('nope'))).toBe('Acme')
  })
})

describe('templates', () => {
  it('engagement template round-trips', () => {
    const text = engagementTemplate({ client: 'Acme', date: new Date(2026, 11, 14) })
    const { data, content, error } = parseFrontmatter(text)
    expect(error).toBeNull()
    expect(data.type).toBe('engagement')
    expect(data.client).toBe('Acme')
    expect(data.title).toBe('Penetration test')
    expect(data.version).toBe('1.0')
    expect(data.scope).toEqual([])
    expect(formatDate(data.start)).toBe('14 December 2026')
    for (const h of ['## Executive summary', '## Scope and approach', '## Out of scope', '## Notes']) {
      expect(content).toContain(h)
    }
  })

  it('engagement template starts on the local day', () => {
    const text = engagementTemplate({ client: 'Acme', date: new Date(2027, 0, 1, 0, 30) })
    expect(formatDate(parseFrontmatter(text).data.start)).toBe('1 January 2027')
    const late = engagementTemplate({ client: 'Acme', date: new Date(2026, 11, 31, 23, 30) })
    expect(formatDate(parseFrontmatter(late).data.start)).toBe('31 December 2026')
  })

  it('finding template parses', () => {
    const { data, content, error } = parseFrontmatter(findingTemplate())
    expect(error).toBeNull()
    expect(data).toMatchObject({ type: 'finding', severity: 'medium', status: 'open', affected: '', cvss: '' })
    expect(content).toContain('## Steps to reproduce')
  })
})

describe('setFindingStatus', () => {
  const note = (fields, rest = '\n## Notes\n\nstatus: open\n') => `---\n${fields}\n---\n${rest}`

  it('changes only the status line', () => {
    const fields = (status) => `type: finding   # mine\nseverity: "High"\nstatus: ${status}  # retest in May\nfound: 2026-12-01\nmeta:\n  status: nested\naffected: [a, b]`
    expect(setFindingStatus(note(fields("'open'")), 'false-positive')).toBe(note(fields('false-positive')))
  })

  it.each([['an alias', 'false positive', 'false-positive'], ['an empty value', '', 'open'], ['a tight comment', 'a#b', 'fixed']])('replaces %s', (_what, from, to) => {
    expect(setFindingStatus(note(`type: finding\nstatus: ${from}`), to)).toBe(note(`type: finding\nstatus: ${to}`))
  })

  it('adds a missing line, and keeps Windows line endings', () => {
    expect(setFindingStatus(note('type: finding'), 'fixed')).toBe(note('type: finding\nstatus: fixed'))
    const crlf = (text) => text.replaceAll('\n', '\r\n')
    expect(setFindingStatus(crlf(note('type: finding')), 'fixed')).toBe(crlf(note('type: finding\nstatus: fixed')))
    expect(setFindingStatus(crlf(note('status: open # x\ntype: finding')), 'fixed')).toBe(crlf(note('status: fixed # x\ntype: finding')))
    expect(setFindingStatus('---\ntype: finding\n---', 'fixed')).toBe('---\ntype: finding\nstatus: fixed\n---')
  })

  it.each([
    ['a value over several lines', note('type: finding\nstatus: >\n  open')],
    ['fields in braces', note('{type: finding, status: open}')],
    ['a quoted key', note('type: finding\n"status": open')],
    ['unreadable fields', note('type: finding\nseverity: [high')],
    ['another kind of note', note('type: engagement\nstatus: open')],
    ['no fields', 'type: finding\nstatus: open\n'],
  ])('refuses %s', (_what, body) => {
    expect(setFindingStatus(body, 'fixed')).toBeNull()
  })
})
