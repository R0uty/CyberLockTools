import { describe, expect, it } from 'vitest'
import { exportEntries, exportFileName } from './markdownExport.js'

const note = (path, body = `body of ${path}`, updatedAt = '2026-12-18T10:00:00.000Z') => ({ id: path, vaultId: 'v', path, body, createdAt: updatedAt, updatedAt })
const DAY = new Date(2026, 11, 19, 9, 0, 0)

describe('exportFileName', () => {
  it('carries only the date', () => {
    expect(exportFileName(DAY)).toBe('Rootbook export 2026-12-19.zip')
  })
})

describe('exportEntries', () => {
  it('puts every note at its path under one top folder, body unchanged', () => {
    const body = '---\ntags: [recon]\n---\n# Scan\n\n```tool:nmap\n-sV\n```\n'
    const entries = exportEntries([note('Recon/nmap.md', body), note('Welcome.md')], DAY)
    expect(entries.map((e) => e.name)).toEqual(['Rootbook export 2026-12-19/Recon/nmap.md', 'Rootbook export 2026-12-19/Welcome.md'])
    expect(entries[0].data).toBe(body)
    expect(entries[0].date).toEqual(new Date('2026-12-18T10:00:00.000Z'))
  })

  it('makes names safe for every system', () => {
    const [e] = exportEntries([note('Client: A/Report? v2*.md')], DAY)
    expect(e.name).toBe('Rootbook export 2026-12-19/Client - A/Report - v2-.md')
  })

  it('never writes outside the top folder', () => {
    const names = exportEntries([note('../../etc/passwd.md'), note('/abs/x.md'), note('a\\..\\b.md')], DAY).map((e) => e.name)
    for (const name of names) {
      expect(name.startsWith('Rootbook export 2026-12-19/')).toBe(true)
      expect(name.split('/')).not.toContain('..')
      expect(name.split('/')).not.toContain('')
    }
  })

  it('numbers names that clash, ignoring case', () => {
    const names = exportEntries([note('Notes.md'), note('notes.md'), note('NOTES.md')], DAY).map((e) => e.name.split('/').pop())
    expect(names).toEqual(['Notes.md', 'notes (2).md', 'NOTES (3).md'])
  })

  it('uses now when a note has no valid date', () => {
    const [e] = exportEntries([{ ...note('a.md'), updatedAt: 'nope' }], DAY)
    expect(e.date).toEqual(DAY)
  })
})
