/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import { useNoteSaves, LOCK_WAIT_MS } from './useNoteSaves.js'
import { useVault } from './useVault.js'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function setup() {
  const store = createMemoryStore()
  const v = await store.createVault({ name: 'a', kind: 'personal' })
  const note = await store.putNote(createNote({ vaultId: v.id, path: 'Recon.md', body: 'one' }))
  const hook = renderHook(() => {
    const vault = useVault(store, v.id)
    const activeNoteIdRef = useRef(null)
    return useNoteSaves({ store, vault, activeNoteIdRef })
  })
  return { store, v, note, hook }
}

describe('useNoteSaves', () => {
  it('a save from an old revision keeps the text as one conflict copy, however often it clashes', async () => {
    const { store, v, note, hook } = await setup()
    await store.putNote({ ...note, body: 'from another tab' })
    let first
    await act(async () => { first = await hook.result.current.saveNote({ ...note, body: 'mine' }) })
    await act(async () => { await hook.result.current.saveNote({ ...note, body: 'mine, typed on' }) })
    expect(first.conflict.deleted).toBe(false)
    const notes = await store.listNotes(v.id)
    expect(notes).toHaveLength(2)
    const copy = notes.find((n) => n.path !== 'Recon.md')
    expect(copy.path).toBe(`${first.conflict.copyTitle}.md`)
    expect(copy.body).toBe('mine, typed on')
    expect((await store.getNote(note.id)).body).toBe('from another tab')
  })

  it('settleSaves saves a closed note’s draft and clears it', async () => {
    const { store, note, hook } = await setup()
    act(() => hook.result.current.keepUnsaved(note, 'draft text'))
    expect(hook.result.current.drafts[note.id]).toEqual({ body: 'draft text', rev: note.rev })
    let result
    await act(async () => { result = await hook.result.current.settleSaves() })
    expect(result).toBe(true)
    expect(hook.result.current.drafts).toEqual({})
    expect((await store.getNote(note.id)).body).toBe('draft text')
  })

  it('editNote refuses a note with unsaved text, and keeps that text', async () => {
    const { store, note, hook } = await setup()
    act(() => hook.result.current.keepUnsaved(note, 'draft text'))
    await act(async () => {
      await expect(hook.result.current.editNote(note.id, () => 'changed')).rejects.toThrow(/not saved yet/)
    })
    expect(hook.result.current.drafts[note.id].body).toBe('draft text')
    expect((await store.getNote(note.id)).body).toBe('one')
  })

  it('editNote says why it cannot change a note, and the next edit still runs', async () => {
    const { store, note, hook } = await setup()
    await act(async () => {
      await expect(hook.result.current.editNote('gone', () => 'x')).rejects.toThrow(/deleted/)
      await expect(hook.result.current.editNote(note.id, () => null)).rejects.toThrow(/cannot change safely/)
      await hook.result.current.editNote(note.id, (body) => `${body} two`)
    })
    expect((await store.getNote(note.id)).body).toBe('one two')
  })

  it('settleSaves waits for an edit that is still running', async () => {
    const { store, note, hook } = await setup()
    const { putNote } = store
    store.putNote = async (...args) => {
      await new Promise((resolve) => { setTimeout(resolve, 60) })
      return putNote(...args)
    }
    let result
    await act(async () => {
      hook.result.current.editNote(note.id, () => 'edited')
      result = await hook.result.current.settleSaves()
    })
    expect(result).toBe(true)
    expect((await store.getNote(note.id)).body).toBe('edited')
  })

  it('settleSaves names a draft that would not save', async () => {
    const { store, note, hook } = await setup()
    act(() => hook.result.current.keepUnsaved(note, 'draft text'))
    vi.spyOn(store, 'putNote').mockRejectedValue(new Error('disk full'))
    let result
    await act(async () => { result = await hook.result.current.settleSaves() })
    expect(result).toEqual({ unsaved: ['Recon'] })
    expect(hook.result.current.drafts[note.id]).toBeDefined()
  })

  it('settleSaves gives up after LOCK_WAIT_MS when the open note never finishes saving', async () => {
    const { hook } = await setup()
    vi.useFakeTimers()
    hook.result.current.flushRef.current = () => new Promise(() => {})
    const settled = hook.result.current.settleSaves()
    await vi.advanceTimersByTimeAsync(LOCK_WAIT_MS)
    await expect(settled).resolves.toBe(false)
  })

  it('forgetDraft drops a draft', async () => {
    const { note, hook } = await setup()
    act(() => hook.result.current.keepUnsaved(note, 'x'))
    act(() => hook.result.current.forgetDraft(note.id))
    await waitFor(() => expect(hook.result.current.drafts).toEqual({}))
  })
})
