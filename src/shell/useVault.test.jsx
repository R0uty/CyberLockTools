/* @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useVault } from './useVault.js'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'

afterEach(cleanup)

describe('useVault', () => {
  it('a save from a vault that is no longer open does not hijack the open vault', async () => {
    const store = createMemoryStore()
    const a = await store.createVault({ name: 'a', kind: 'personal' })
    const b = await store.createVault({ name: 'b', kind: 'personal' })
    const noteA = await store.putNote(createNote({ vaultId: a.id, path: 'A.md', body: 'old' }))
    await store.putNote(createNote({ vaultId: b.id, path: 'B.md', body: 'b' }))

    const { result, rerender } = renderHook(({ vaultId }) => useVault(store, vaultId), {
      initialProps: { vaultId: a.id },
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    const saveInA = result.current.saveNote

    rerender({ vaultId: b.id })
    await act(() => saveInA({ ...noteA, body: 'flushed' }))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.notes.map((n) => n.path)).toEqual(['B.md'])
    expect((await store.getNote(noteA.id)).body).toBe('flushed')
  })

  it('createNoteAt stores a note at the path, refreshes the list, and rejects a taken path', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'a', kind: 'personal' })
    const { result } = renderHook(() => useVault(store, v.id))
    await waitFor(() => expect(result.current.loading).toBe(false))
    let note
    await act(async () => { note = await result.current.createNoteAt('web/Login.md') })
    expect(note.path).toBe('web/Login.md')
    expect(note.body).toBe('')
    expect((await store.getNote(note.id)).path).toBe('web/Login.md')
    await waitFor(() => expect(result.current.notes.map((n) => n.path)).toEqual(['web/Login.md']))
    let error
    await act(async () => { try { await result.current.createNoteAt('web/Login.md') } catch (err) { error = err } })
    expect(error?.code).toBe('PATH_TAKEN')
  })
})
