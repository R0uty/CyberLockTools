/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useVault } from './useVault.js'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { createNoteChannel } from '../vault/noteChannel.js'
import { fakeChannels } from '../test/fakeChannels.js'
import { IDBFactory } from 'fake-indexeddb'
import { createIndexedDbStore } from '../vault/indexedDbStore.js'
import { createLock } from '../vault/lockCrypto.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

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
  describe('renameNote', () => {
    async function setupRename() {
      const store = createMemoryStore()
      const v = await store.createVault({ name: 'a', kind: 'personal' })
      const recon = await store.putNote(createNote({ vaultId: v.id, path: 'Recon.md', body: 'see [[Recon]]' }))
      const one = await store.putNote(createNote({ vaultId: v.id, path: 'One.md', body: 'a [[Recon]] b' }))
      const two = await store.putNote(createNote({ vaultId: v.id, path: 'Two.md', body: 'x [[recon|alias]]\n```\n[[Recon]]\n```' }))
      const none = await store.putNote(createNote({ vaultId: v.id, path: 'None.md', body: 'nothing' }))
      const { result } = renderHook(() => useVault(store, v.id))
      await waitFor(() => expect(result.current.loading).toBe(false))
      return { store, recon, one, two, none, result }
    }

    it('rewrites links in other notes and leaves fenced links and the renamed note alone', async () => {
      const { store, recon, one, two, none, result } = await setupRename()
      let out
      await act(async () => { out = await result.current.renameNote(recon, 'Scope.md') })
      expect(out.failed).toBe(0)
      expect(out.saved.path).toBe('Scope.md')
      expect((await store.getNote(one.id)).body).toBe('a [[Scope]] b')
      expect((await store.getNote(two.id)).body).toBe('x [[Scope|alias]]\n```\n[[Recon]]\n```')
      expect((await store.getNote(recon.id)).body).toBe('see [[Recon]]')
      expect((await store.getNote(none.id)).updatedAt).toBe(none.updatedAt)
    })

    it('skips notes in skipIds', async () => {
      const { store, recon, one, two, result } = await setupRename()
      await act(async () => { await result.current.renameNote(recon, 'Scope.md', new Set([one.id])) })
      expect((await store.getNote(one.id)).body).toBe('a [[Recon]] b')
      expect((await store.getNote(two.id)).body).toContain('[[Scope|alias]]')
    })

    it('still resolves when one other note cannot be saved', async () => {
      const { store, recon, one, two, result } = await setupRename()
      const put = store.putNote.bind(store)
      store.putNote = (note) => (note.id === one.id ? Promise.reject(new Error('disk')) : put(note))
      let out
      await act(async () => { out = await result.current.renameNote(recon, 'Scope.md') })
      expect(out.failed).toBe(1)
      expect(out.saved.path).toBe('Scope.md')
      expect((await store.getNote(one.id)).body).toBe('a [[Recon]] b')
      expect((await store.getNote(two.id)).body).toContain('[[Scope|alias]]')
    })

    it('keeps links to a note the renamed note would take over pointing at it', async () => {
      const { store, recon, result } = await setupRename()
      const login = await store.putNote(createNote({ vaultId: recon.vaultId, path: 'a/Login.md', body: '# Login' }))
      const ref = await store.putNote(createNote({ vaultId: recon.vaultId, path: 'Ref.md', body: 'go [[Login#Auth|in]] and [[Login]]' }))
      let out
      await act(async () => { out = await result.current.renameNote(recon, 'Login.md') })
      expect(out.failed).toBe(0)
      expect((await store.getNote(ref.id)).body).toBe('go [[a/Login#Auth|in]] and [[a/Login]]')
      expect((await store.getNote(login.id)).body).toBe('# Login')
    })

    it('leaves a note alone and counts it as failed when the new link would not parse back', async () => {
      const { store, recon, one, two, result } = await setupRename()
      let out
      await act(async () => { out = await result.current.renameNote(recon, 'C# notes.md') })
      expect(out.saved.path).toBe('C# notes.md')
      expect(out.failed).toBe(2)
      expect((await store.getNote(one.id)).body).toBe('a [[Recon]] b')
      expect((await store.getNote(two.id)).body).toContain('[[recon|alias]]')
    })

    it('changes no other note when the rename is rejected', async () => {
      const { store, recon, one, two, result } = await setupRename()
      let error
      await act(async () => { try { await result.current.renameNote(recon, 'One.md') } catch (err) { error = err } })
      expect(error?.code).toBe('PATH_TAKEN')
      expect((await store.getNote(one.id)).body).toBe('a [[Recon]] b')
      expect((await store.getNote(two.id)).body).toContain('[[recon|alias]]')
    })
  })
})

describe('useVault saveNote', () => {
  const stores = [
    ['memory', async () => createMemoryStore()],
    ['plain IndexedDB', () => createIndexedDbStore({ dbName: `t-${crypto.randomUUID()}`, indexedDB: new IDBFactory() })],
    ['encrypted IndexedDB', async () => {
      const indexedDB = new IDBFactory()
      const plain = await createIndexedDbStore({ dbName: 'locked', indexedDB })
      const { record, session } = await createLock('correct horse battery', { iterations: 1000, autoLockMinutes: 5 })
      await plain.setMeta('lock', record)
      plain._db.close()
      return createIndexedDbStore({ dbName: 'locked', indexedDB, session })
    }],
  ]

  for (const [name, make] of stores) {
    it(`updates the saved note in place without reloading the vault (${name})`, async () => {
      const store = await make()
      const v = await store.createVault({ name: 'a', kind: 'personal' })
      const b = await store.putNote(createNote({ vaultId: v.id, path: 'b.md', body: 'b' }))
      await store.putNote(createNote({ vaultId: v.id, path: 'c.md', body: 'c' }))
      const { result } = renderHook(() => useVault(store, v.id))
      await waitFor(() => expect(result.current.loading).toBe(false))
      const listNotes = vi.spyOn(store, 'listNotes')

      await act(() => result.current.saveNote({ ...b, path: 'a.md', body: 'moved' }))

      expect(listNotes).not.toHaveBeenCalled()
      listNotes.mockRestore()
      expect(result.current.notes).toEqual(await store.listNotes(v.id))
      expect(result.current.notes.map((n) => n.path)).toEqual(['a.md', 'c.md'])
    })
  }

  it('adds a saved note the list did not have yet', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'a', kind: 'personal' })
    const { result } = renderHook(() => useVault(store, v.id))
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(() => result.current.saveNote(createNote({ vaultId: v.id, path: 'new.md', body: 'x' })))
    expect(result.current.notes.map((n) => n.path)).toEqual(['new.md'])
  })

  it('a reload already under way when a save lands does not bring back the old version', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'a', kind: 'personal' })
    const note = await store.putNote(createNote({ vaultId: v.id, path: 'x.md', body: 'old' }))
    const { result } = renderHook(() => useVault(store, v.id))
    await waitFor(() => expect(result.current.loading).toBe(false))

    // A reload (as from another tab's message) reads the list before the save, answers after.
    const realList = store.listNotes.bind(store)
    let release
    vi.spyOn(store, 'listNotes').mockImplementationOnce(async (id) => {
      const before = await realList(id)
      await new Promise((r) => { release = r })
      return before
    })
    let reload
    act(() => { reload = result.current.refresh() })
    await waitFor(() => expect(release).toBeTypeOf('function'))
    await act(() => result.current.saveNote({ ...note, body: 'new' }))
    release()
    await act(() => reload)

    await waitFor(() => expect(result.current.notes[0]).toMatchObject({ body: 'new', rev: 2 }))
  })
})

describe('useVault across tabs', () => {
  async function twoTabs() {
    vi.stubGlobal('BroadcastChannel', fakeChannels().FakeChannel)
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'a', kind: 'personal' })
    const other = await store.createVault({ name: 'b', kind: 'personal' })
    const tabA = renderHook(() => useVault(store, v.id, { channel: createNoteChannel() }))
    const tabB = renderHook(() => useVault(store, v.id, { channel: createNoteChannel() }))
    await waitFor(() => expect(tabA.result.current.loading).toBe(false))
    await waitFor(() => expect(tabB.result.current.loading).toBe(false))
    return { store, v, other, tabA, tabB }
  }

  it('reloads the list when another tab creates, saves or deletes a note', async () => {
    const { tabA, tabB } = await twoTabs()
    let note
    await act(async () => { note = await tabA.result.current.createNoteAt('Recon.md', 'one') })
    await waitFor(() => expect(tabB.result.current.notes.map((n) => n.body)).toEqual(['one']))
    await act(async () => { note = await tabA.result.current.saveNote({ ...note, body: 'two' }) })
    await waitFor(() => expect(tabB.result.current.notes[0]).toMatchObject({ body: 'two', rev: 2 }))
    await act(() => tabA.result.current.deleteNote(note))
    await waitFor(() => expect(tabB.result.current.notes).toEqual([]))
  })

  it('reloads after a rename in another tab', async () => {
    const { tabA, tabB } = await twoTabs()
    let note
    await act(async () => { note = await tabA.result.current.createNoteAt('Recon.md') })
    await act(() => tabA.result.current.renameNote(note, 'Scope.md'))
    await waitFor(() => expect(tabB.result.current.notes.map((n) => n.path)).toEqual(['Scope.md']))
  })

  it('ignores changes to a vault it does not have open', async () => {
    const { store, other, tabB } = await twoTabs()
    const listNotes = vi.spyOn(store, 'listNotes')
    createNoteChannel().announce(other.id)
    await new Promise((r) => setTimeout(r, 0))
    expect(listNotes).not.toHaveBeenCalled()
    expect(tabB.result.current.notes).toEqual([])
  })

  it('stops listening when unmounted', async () => {
    const { store, v, tabA, tabB } = await twoTabs()
    tabA.unmount()
    tabB.unmount()
    const listNotes = vi.spyOn(store, 'listNotes')
    createNoteChannel().announce(v.id)
    await new Promise((r) => setTimeout(r, 0))
    expect(listNotes).not.toHaveBeenCalled()
  })
})
