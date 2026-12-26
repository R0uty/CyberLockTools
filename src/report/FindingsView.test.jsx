/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react'
import Shell from '../shell/Shell.jsx'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { findEngagements, listFindings } from '../vault/engagement.js'
import { buildReport } from './buildReport.js'

configure({ asyncUtilTimeout: 4000 })
beforeEach(() => window.localStorage?.clear?.())
afterEach(cleanup)

const fields = (lines) => `---\ntype: finding\n${lines}\n---\n\n## Description\n\ntext\n`
const FILES = {
  'Acme 2026-12/Engagement.md': '---\ntype: engagement\nclient: Acme\n---\n',
  'Acme 2026-12/Low one.md': fields('severity: low\nstatus: fixed'),
  'Acme 2026-12/B high.md': fields('severity: High\naffected: [a.example, b.example]'),
  'Acme 2026-12/A high.md': fields('severity: high\ncvss: CVSS:3.1/AV:N'),
  'Acme 2026-12/Scored.md': fields('severity: high\ncvss: 7.5'),
  'Acme 2026-12/Noise.md': fields('severity: critical\nstatus: false positive'),
  'Acme 2026-12/Info.md': fields('severity: informational\nstatus: accepted risk'),
  'Acme 2026-12/Unknown.md': fields('severity: awful\ncvss: 99'),
  'Acme 2026-12/Broken.md': '---\ntype: finding\nseverity: [high\n---\ntext',
  'Acme 2026-12/Internal/Engagement.md': '---\ntype: engagement\nclient: Acme inside\n---\n',
  'Acme 2026-12/Internal/Nested.md': fields('severity: critical'),
  'Loose.md': fields('severity: medium'),
  'Plain.md': 'not a finding',
}
const notes = Object.entries(FILES).map(([path, body]) => ({ id: path, vaultId: 'v', path, body }))

describe('listFindings', () => {
  it('lists what each report includes, in the same order', () => {
    const all = listFindings(notes)
    for (const engagement of findEngagements(notes)) {
      const mine = all.filter((f) => f.engagement?.folder === engagement.folder && f.status !== 'false-positive')
      expect(mine.map((f) => f.note.id)).toEqual(buildReport({ engagement, notes }).findings.map((f) => f.noteId))
    }
  })

  it('keeps what no report would show', () => {
    const all = listFindings(notes)
    expect(all).toHaveLength(10)
    expect(all.filter((f) => !f.engagement).map((f) => f.title)).toEqual(['Loose'])
    expect(all.find((f) => f.title === 'Broken').error).toBeTruthy()
    expect(all.filter((f) => !f.severity).map((f) => f.title)).toEqual(['Broken', 'Unknown'])
  })
})

describe('the Findings tab', () => {
  async function open(files = FILES) {
    const store = createMemoryStore()
    const vault = await store.createVault({ name: 'Mine', kind: 'personal' })
    await new Promise((resolve) => { setTimeout(resolve, 3) })
    const other = await store.createVault({ name: 'Other', kind: 'personal' })
    for (const [path, body] of Object.entries(files)) await store.putNote(createNote({ vaultId: vault.id, path, body }))
    await store.putNote(createNote({ vaultId: other.id, path: 'Theirs.md', body: fields('severity: low\nstatus: fixed') }))
    await store.putNote(createNote({ vaultId: other.id, path: 'Open.md', body: fields('severity: low') }))
    render(<Shell store={store} storageKind="indexeddb" />)
    await screen.findByRole('tree', { name: 'Notes' })
    fireEvent.click(screen.getByRole('button', { name: 'Findings' }))
    return { vault, other }
  }
  const titles = () => within(screen.getByRole('table')).getAllByRole('button').map((b) => b.textContent)
  const status = () => screen.getByLabelText('Status')
  const text = () => screen.getByRole('region', { name: 'Findings' }).textContent

  it('shows every finding but false positives, worst first', async () => {
    await open()
    await screen.findByRole('table')
    expect(titles()).toEqual(['Nested', 'Scored', 'A high', 'B high', 'Loose', 'Low one', 'Info', 'Broken', 'Unknown'])
    expect(text()).toContain('Showing 9 of 10 findings. 1 marked false positive is hidden.')
    const row = (name) => screen.getByRole('button', { name }).closest('tr').textContent
    expect(row('B high')).toContain('a.example, b.example')
    expect(row('Loose')).toContain('No engagement')
    expect(row('Broken')).toContain('Its fields could not be read')
    expect(row('Unknown')).toContain('Unrated')
    expect(row('Unknown')).toContain('Not a valid score')
  })

  it('narrows by severity, status and engagement, and clears', async () => {
    await open()
    fireEvent.click(await screen.findByRole('button', { name: 'High 3' }))
    expect(titles()).toEqual(['Scored', 'A high', 'B high'])
    fireEvent.change(status(), { target: { value: 'fixed' } })
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('button', { name: 'High 0' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(titles()).toHaveLength(9)
    fireEvent.change(status(), { target: { value: 'false-positive' } })
    expect(titles()).toEqual(['Noise'])
    fireEvent.change(status(), { target: { value: '' } })
    const select = screen.getByLabelText('Engagement')
    fireEvent.change(select, { target: { value: ':none' } })
    expect(titles()).toEqual(['Loose'])
    const inside = within(select).getByRole('option', { name: 'Acme 2026-12/Internal' })
    fireEvent.change(select, { target: { value: inside.value } })
    expect(titles()).toEqual(['Nested'])
    fireEvent.click(screen.getByRole('button', { name: 'Open report' }))
    expect(await screen.findByRole('tab', { name: 'Report: Acme inside' })).toBeTruthy()
  })

  it('keeps the filters while a finding is open, drops them with the vault, and never stores them', async () => {
    const { vault, other } = await open()
    const chosen = within(await screen.findByLabelText('Engagement')).getByRole('option', { name: 'Acme 2026-12' }).value
    fireEvent.change(screen.getByLabelText('Engagement'), { target: { value: chosen } })
    fireEvent.change(status(), { target: { value: 'fixed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Low one' }))
    await screen.findByLabelText('Note text')
    fireEvent.click(screen.getByRole('tab', { name: 'Findings' }))
    await screen.findByRole('table')
    expect(titles()).toEqual(['Low one'])
    const stored = JSON.parse(window.localStorage.getItem('rootbook-workspace-v1'))
    expect(stored.tabs.find((tab) => tab.kind === 'findings')).toEqual({ kind: 'findings' })
    expect(JSON.stringify(stored)).not.toContain('Acme')
    const picker = screen.getByRole('combobox', { name: 'Vault' })
    fireEvent.change(picker, { target: { value: other.id } })
    await screen.findByRole('button', { name: 'Theirs' })
    expect(titles()).toEqual(['Open', 'Theirs'])
    fireEvent.change(picker, { target: { value: vault.id } })
    await screen.findByRole('button', { name: 'Low one' })
    expect(status().value).toBe('')
    expect(titles()).toHaveLength(9)
  })

  it('says so when there is nothing to list', async () => {
    await open({ 'Plain.md': 'text' })
    await screen.findByText(/No findings in this vault yet/)
  })
})
