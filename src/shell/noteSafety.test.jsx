/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, configure, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import Shell from './Shell.jsx'
import NotePane from './NotePane.jsx'
import { useVault } from './useVault.js'
import { usePersistentStorage } from './usePersistentStorage.js'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { getEditorText, getEditorView } from '../editor/editorTestUtils.js'

configure({ asyncUtilTimeout: 5000 })

const DAY = 24 * 60 * 60 * 1000

beforeEach(() => window.localStorage?.clear?.())
afterEach(() => {
  cleanup()
  delete window.navigator.storage
})

const type = (text) => act(async () => {
  const view = getEditorView('Note text')
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
})
const button = (name) => screen.findByRole('button', { name })
const click = async (name) => fireEvent.click(await button(name))

async function shell(body = 'first') {
  const store = createMemoryStore()
  const v = await store.createVault({ name: 'acme', kind: 'engagement' })
  const note = await store.putNote(createNote({ vaultId: v.id, path: 'Plan.md', body }))
  render(<Shell store={store} storageKind="indexeddb" />)
  fireEvent.click(await screen.findByRole('treeitem', { name: 'Plan' }))
  await screen.findByLabelText('Note text')
  return { store, v, note }
}
async function deleteOpenNote() {
  await click('Delete note')
  fireEvent.click(within(screen.getByRole('group', { name: 'Confirm delete' })).getByRole('button', { name: 'Delete' }))
}

describe('trash', () => {
  it('holds text typed just before deleting, and a restored note saves again', async () => {
    const { store, v, note } = await shell()
    await type('typed a moment ago')
    await deleteOpenNote()
    await waitFor(async () => expect((await store.listTrash(v.id)).entries[0]?.note.body).toBe('typed a moment ago'))
    await waitFor(() => expect(screen.queryByRole('treeitem', { name: 'Plan' })).toBeNull())

    await click('Trash')
    await click('Restore Plan')
    await screen.findByText('Restored “Plan”.')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    await screen.findByLabelText('Note text')
    await type('after restoring')
    await waitFor(async () => expect((await store.getNote(note.id))?.body).toBe('after restoring'))
  })

  it('says when a restored note got another name', async () => {
    const { store, v } = await shell()
    await deleteOpenNote()
    await waitFor(async () => expect((await store.listTrash(v.id)).entries).toHaveLength(1))
    await store.putNote(createNote({ vaultId: v.id, path: 'Plan.md', body: 'new' }))
    await click('Trash')
    await click('Restore Plan')
    await screen.findByText('Restored as “Plan 2”, because “Plan” already exists.')
  })

  it('empties only after a yes', async () => {
    const { store, v } = await shell()
    await deleteOpenNote()
    await waitFor(async () => expect((await store.listTrash(v.id)).entries).toHaveLength(1))
    await click('Trash')
    await click('Empty trash')
    await click('Cancel')
    expect((await store.listTrash(v.id)).entries).toHaveLength(1)
    await click('Empty trash')
    await click('Delete permanently')
    await screen.findByText('The trash is empty.')
    expect((await store.listTrash(v.id)).entries).toEqual([])
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not delete a note whose latest text will not save', async () => {
    const onDelete = vi.fn()
    const note = { ...createNote({ vaultId: 'v', path: 'a.md', body: 'x' }), rev: 1 }
    const onSave = vi.fn(async () => { throw new Error('disk full') })
    render(<NotePane note={note} store={createMemoryStore()} onSave={onSave} onRename={vi.fn()} onDelete={onDelete} />)
    await screen.findByLabelText('Note text')
    await type('precious')
    await deleteOpenNote()
    await screen.findByText(/^Not deleted: your latest text could not be saved/)
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('removes what expired when Rootbook opens', async () => {
    const store = createMemoryStore({ now: () => Date.now() - 31 * DAY })
    const v = await store.createVault({ name: 'acme', kind: 'personal' })
    const note = await store.putNote(createNote({ vaultId: v.id, path: 'Old.md', body: 'x' }))
    await store.deleteNote(note.id)
    render(<Shell store={store} storageKind="indexeddb" />)
    await waitFor(async () => expect((await store.listTrash(v.id)).entries).toEqual([]))
  })
})

describe('history', () => {
  it('restores a version, keeping the text it replaces', async () => {
    const { store, note } = await shell('first')
    await store.putNote({ ...note, body: 'second' }, { keepVersion: true })
    cleanup()
    render(<Shell store={store} storageKind="indexeddb" />)
    await screen.findByLabelText('Note text')
    await type('unsaved third')
    await click('History')
    expect((await screen.findByLabelText(/^Text from/)).value).toBe('first')
    await click('Restore this version')
    await waitFor(async () => expect((await store.getNote(note.id)).body).toBe('first'))
    await waitFor(() => expect(getEditorText('Note text')).toBe('first'))
    expect((await store.listVersions(note.id)).entries.map((e) => e.note.body)).toEqual(['unsaved third', 'first'])
  })

  it('clears a secret removed a moment ago', async () => {
    let now = Date.now() - 60 * 60 * 1000
    const store = createMemoryStore({ now: () => now })
    const v = await store.createVault({ name: 'acme', kind: 'personal' })
    const old = new Date(now).toISOString()
    const note = await store.putNote({ ...createNote({ vaultId: v.id, path: 'Plan.md', body: 'password: hunter2' }), createdAt: old, updatedAt: old })
    now = Date.now()
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Plan' }))
    await screen.findByLabelText('Note text')
    await type('clean')
    await click('History')
    expect((await screen.findByLabelText(/^Text from/)).value).toBe('password: hunter2')
    await click('Clear history')
    await click('Delete versions')
    await screen.findByText('No older versions.')
    await act(() => new Promise((resolve) => { setTimeout(resolve, 900) }))
    expect((await store.getNote(note.id)).body).toBe('clean')
    expect((await store.listVersions(note.id)).entries).toEqual([])
  })

  it('neither clears nor restores while the latest text will not save', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'v', kind: 'personal' })
    const first = await store.putNote(createNote({ vaultId: v.id, path: 'a.md', body: 'secret' }))
    const note = await store.putNote({ ...first, body: 'next' }, { keepVersion: true })
    const onSave = vi.fn(async () => { throw new Error('disk full') })
    render(<NotePane note={note} store={store} onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} />)
    await screen.findByLabelText('Note text')
    await type('precious')
    await click('History')
    await click('Restore this version')
    await screen.findByText('Not restored: your latest text could not be saved first.')
    await click('Clear history')
    await click('Delete versions')
    await screen.findByText('Could not clear the history: your latest text is not saved yet')
    expect((await store.listVersions(note.id)).entries).toHaveLength(1)
    expect(getEditorText('Note text')).toBe('precious')
  })

  it('clears after a yes', async () => {
    const { store, note } = await shell('password: hunter2')
    await store.putNote({ ...note, body: 'clean' }, { keepVersion: true })
    await click('History')
    await click('Clear history')
    await click('Delete versions')
    await screen.findByText('No older versions.')
    expect((await store.listVersions(note.id)).entries).toEqual([])
  })
})

it('useVault takes saves for a note restored in the same tab', async () => {
  const store = createMemoryStore()
  const v = await store.createVault({ name: 'v', kind: 'personal' })
  const note = await store.putNote(createNote({ vaultId: v.id, path: 'a.md', body: '1' }))
  const { result } = renderHook(() => useVault(store, v.id))
  await act(() => result.current.deleteNote(note))
  const [entry] = (await store.listTrash(v.id)).entries
  let back
  await act(async () => { back = await result.current.restoreNote(entry.id) })
  await act(() => result.current.saveNote({ ...back, body: '2' }))
  expect((await store.getNote(note.id)).body).toBe('2')
})

describe('backup reminder', () => {
  it('shows for an old vault and can be put off', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'acme', kind: 'personal' })
    for (const path of ['a.md', 'b.md']) {
      await store.putNote({ ...createNote({ vaultId: v.id, path, body: 'x' }), createdAt: new Date(Date.now() - 20 * DAY).toISOString() })
    }
    render(<Shell store={store} storageKind="indexeddb" />)
    await screen.findByText('This vault has no backup recorded.')
    await click('Remind me in a week')
    await waitFor(() => expect(screen.queryByRole('note', { name: 'Backup reminder' })).toBeNull())
  })
})

describe('usePersistentStorage', () => {
  const fake = (persisted, granted) => {
    const storage = { persisted: vi.fn(async () => persisted), persist: vi.fn(async () => granted) }
    Object.defineProperty(window.navigator, 'storage', { value: storage, configurable: true })
    return storage
  }
  const store = {}
  beforeEach(() => {
    for (const key of Object.keys(store)) delete store[key]
    Object.defineProperty(window, 'localStorage', {
      value: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v) }, removeItem: (k) => { delete store[k] }, clear() {} },
      configurable: true,
    })
  })

  it('asks once, after a save, and reports a no', async () => {
    const storage = fake(false, false)
    const { result, unmount } = renderHook(() => usePersistentStorage(true))
    await waitFor(() => expect(storage.persisted).toHaveBeenCalled())
    expect(storage.persist).not.toHaveBeenCalled()
    act(() => { result.current.askAfterSave(); result.current.askAfterSave() })
    await waitFor(() => expect(result.current.refused).toBe(true))
    expect(storage.persist).toHaveBeenCalledTimes(1)
    unmount()
    const next = renderHook(() => usePersistentStorage(true))
    await waitFor(() => expect(next.result.current.refused).toBe(true))
    act(() => next.result.current.askAfterSave())
    await act(async () => {})
    expect(storage.persist).toHaveBeenCalledTimes(1)
  })

  it('is quiet when storage is already protected or unknown', async () => {
    const storage = fake(true, true)
    const { result } = renderHook(() => usePersistentStorage(true))
    act(() => result.current.askAfterSave())
    await act(async () => {})
    expect(storage.persist).not.toHaveBeenCalled()
    expect(result.current.refused).toBe(false)
    delete window.navigator.storage
    const none = renderHook(() => usePersistentStorage(true))
    act(() => none.result.current.askAfterSave())
    expect(none.result.current.refused).toBe(false)
  })
})
