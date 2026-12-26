/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Shell from '../shell/Shell.jsx'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { findEngagements, listFindings } from '../vault/engagement.js'
import { buildReport } from './buildReport.js'
import { getEditorView } from '../editor/editorTestUtils.js'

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
    return { store, vault, other }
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

  const picker = (title) => screen.getByLabelText(`Status of ${title}`)
  const pick = (title, value) => fireEvent.change(picker(title), { target: { value } })
  const stored = async ({ store, vault }, title) => (await store.listNotes(vault.id)).filter((n) => n.path.includes(title))

  it('changes a status, and keeps the row until a filter changes', async () => {
    const ctx = await open()
    await screen.findByRole('table')
    pick('Scored', 'false-positive')
    expect(picker('Scored').value).toBe('false-positive')
    await screen.findByText('“Scored” is now false positive. It stays listed until you change a filter or leave this list.')
    expect((await stored(ctx, 'Scored'))[0].body).toBe(fields('severity: high\ncvss: 7.5\nstatus: false-positive'))
    expect(titles()).toContain('Scored')
    expect(screen.getByRole('button', { name: 'High 2' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'High 2' }))
    expect(titles()).toEqual(['A high', 'B high'])
    expect(text()).toContain('2 marked false positive are hidden')
    expect(screen.queryByLabelText('Status of Broken')).toBeNull()
  })

  it('forgets kept rows and messages when another vault opens, or the list is left', async () => {
    const { vault, other } = await open()
    await screen.findByRole('table')
    pick('Scored', 'false-positive')
    await screen.findByText(/“Scored” is now false positive/)
    const vaults = screen.getByRole('combobox', { name: 'Vault' })
    fireEvent.change(vaults, { target: { value: other.id } })
    await screen.findByRole('button', { name: 'Theirs' })
    expect(text()).not.toContain('is now')
    fireEvent.change(vaults, { target: { value: vault.id } })
    await screen.findByRole('button', { name: 'Loose' })
    expect(titles()).not.toContain('Scored')

    pick('Loose', 'false-positive')
    await screen.findByText(/“Loose” is now false positive/)
    fireEvent.click(screen.getByRole('button', { name: 'A high' }))
    await screen.findByLabelText('Note text')
    fireEvent.click(screen.getByRole('tab', { name: 'Findings' }))
    await screen.findByRole('table')
    expect(titles()).not.toContain('Loose')
  })

  it('ends on the last of several quick choices', async () => {
    const ctx = await open()
    await screen.findByRole('table')
    pick('Scored', 'fixed')
    pick('Scored', 'accepted')
    pick('Loose', 'fixed')
    await screen.findByText('“Loose” is now fixed.')
    expect(picker('Scored').value).toBe('accepted')
    expect((await stored(ctx, 'Scored'))[0].body).toContain('status: accepted')
  })

  it('keeps text still being saved, without a conflict copy', async () => {
    const ctx = await open()
    fireEvent.click(await screen.findByRole('button', { name: 'Scored' }))
    await screen.findByLabelText('Note text')
    const { putNote } = ctx.store
    ctx.store.putNote = async (...args) => {
      await new Promise((resolve) => { setTimeout(resolve, 150) })
      return putNote(...args)
    }
    const type = (insert) => act(async () => {
      const view = getEditorView('Note text')
      view.dispatch({ changes: { from: view.state.doc.length, insert } })
    })
    await type('first ')
    // Leaves while that is saving and with newer text waiting.
    await act(() => new Promise((resolve) => { setTimeout(resolve, 850) }))
    await type('second')
    fireEvent.click(screen.getByRole('tab', { name: 'Findings' }))
    await screen.findByRole('table')
    pick('Scored', 'fixed')
    await screen.findByText('“Scored” is now fixed.')
    const notes = await stored(ctx, 'Scored')
    expect(notes).toHaveLength(1)
    expect(notes[0].body).toMatch(/status: fixed[\s\S]*first second$/)
  })

  it('changes the newer text when another tab saved first', async () => {
    const ctx = await open()
    await screen.findByRole('table')
    const { getNote } = ctx.store
    let raced = false
    ctx.store.getNote = async (id) => {
      const note = await getNote(id)
      if (!raced) {
        raced = true
        await ctx.store.putNote({ ...note, body: `${note.body}from another tab` })
      }
      return note
    }
    pick('Scored', 'fixed')
    await screen.findByText('“Scored” is now fixed.')
    const notes = await stored(ctx, 'Scored')
    expect(notes).toHaveLength(1)
    expect(notes[0].body).toMatch(/status: fixed[\s\S]*from another tab$/)
  })

  it('says why a change failed and shows the stored status again', async () => {
    const ctx = await open()
    await screen.findByRole('table')
    ctx.store.putNote = async () => { throw new Error('disk full') }
    pick('Scored', 'fixed')
    expect((await screen.findByRole('alert')).textContent).toBe('Could not change the status of “Scored”: disk full')
    await waitFor(() => expect(picker('Scored').value).toBe('open'))
  })

  it('says so when there is nothing to list', async () => {
    await open({ 'Plain.md': 'text' })
    await screen.findByText(/No findings in this vault yet/)
  })
})
