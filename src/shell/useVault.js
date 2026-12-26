import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createNote as buildNote } from '../vault/note.js'
import { renameLinks } from '../vault/links.js'
import { sharedNoteChannel } from '../vault/noteChannel.js'
import { byPath } from '../vault/store.js'
import { isAway } from '../vault/serverStore.js'

const UNTITLED = 'Untitled'

function candidatePath(folderPath, n) {
  const name = n === 1 ? `${UNTITLED}.md` : `${UNTITLED} ${n}.md`
  return folderPath ? `${folderPath}/${name}` : name
}

// Loads and mutates the notes of one vault. Every write tells other tabs, which reload their
// list when they have the same vault open. A save puts the saved note into this tab's list
// instead of reloading it, so autosave does not read (or decrypt) the whole vault; the
// rarer writes reload.
export function useVault(store, vaultId, { channel = sharedNoteChannel() } = {}) {
  const [state, setState] = useState({ vaultId: null, notes: [], error: null })
  const requestRef = useRef(0)
  // The reload still waiting for its list, or 0.
  const pendingRef = useRef(0)
  const deletedRef = useRef(new Set())
  const openVaultRef = useRef(vaultId)

  // Layout effect, so the ref is current before any passive effect or late save runs.
  useLayoutEffect(() => {
    openVaultRef.current = vaultId
  }, [vaultId])

  // Only the latest request for the open vault may update state. A refresh from a
  // vault that is no longer open (e.g. a save flushed on switch) just returns the list.
  const refresh = useCallback(() => {
    if (!store || !vaultId) return Promise.resolve([])
    if (vaultId !== openVaultRef.current) {
      return Promise.resolve()
        .then(() => store.listNotes(vaultId))
        .catch(() => [])
    }
    const request = ++requestRef.current
    pendingRef.current = request
    const isLatest = () => request === requestRef.current && vaultId === openVaultRef.current
    return Promise.resolve()
      .then(() => store.listNotes(vaultId))
      .finally(() => {
        if (pendingRef.current === request) pendingRef.current = 0
      })
      .then(
        (notes) => {
          if (isLatest()) setState({ vaultId, notes, error: null })
          return notes
        },
        (err) => {
          if (isLatest()) {
            // While the home server is away, the notes already read stay; watching it reads them again.
            setState((prev) => (isAway(err) && prev.vaultId === vaultId && !prev.error
              ? prev
              : { vaultId, notes: [], error: err?.message || 'Could not load notes' }))
          }
          return []
        },
      )
  }, [store, vaultId])

  useEffect(() => {
    refresh()
  }, [refresh])

  useEffect(() => {
    if (!vaultId) return undefined
    return channel.subscribe((changed) => {
      if (changed === vaultId) refresh()
    })
  }, [channel, vaultId, refresh])

  // After a write: reload this tab's list and tell the others.
  const written = useCallback((writtenVaultId = vaultId) => {
    channel.announce(writtenVaultId)
    return refresh()
  }, [channel, vaultId, refresh])

  // Puts a saved note into the open vault's list, keeping the list's order.
  const putInList = useCallback((saved) => {
    if (saved.vaultId !== openVaultRef.current) return
    setState((prev) => {
      if (prev.vaultId !== saved.vaultId || prev.error) return prev
      const notes = prev.notes.filter((n) => n.id !== saved.id)
      notes.push(saved)
      return { ...prev, notes: notes.sort(byPath) }
    })
    // A reload that read the list before this save would put the old version back: read again.
    if (pendingRef.current) refresh()
  }, [refresh])

  const createNote = useCallback(async (folderPath = '') => {
    const folder = String(folderPath ?? '').replace(/^\/+|\/+$/g, '')
    const existing = await store.listNotes(vaultId)
    const taken = new Set(existing.map((note) => note.path.toLowerCase()))
    for (let n = 1; ; n += 1) {
      const path = candidatePath(folder, n)
      if (taken.has(path.toLowerCase())) continue
      try {
        const saved = await store.putNote(buildNote({ vaultId, path }))
        await written()
        return saved
      } catch (err) {
        if (err?.code !== 'PATH_TAKEN') throw err
      }
    }
  }, [store, vaultId, written])

  // `inVault` defaults to the open vault.
  const createNoteAt = useCallback(async (path, body = '', inVault = vaultId) => {
    const saved = await store.putNote(buildNote({ vaultId: inVault, path, body }))
    await written(inVault)
    return saved
  }, [store, vaultId, written])

  const saveNote = useCallback(async (note, options) => {
    // A pending autosave can flush after a delete; never resurrect the note.
    if (deletedRef.current.has(note.id)) return note
    const saved = await store.putNote(note, options)
    channel.announce(saved.vaultId)
    putInList(saved)
    return saved
  }, [store, channel, putInList])

  // Renames a note, then rewrites links to it in the other notes of the vault.
  // Resolves to `{ saved, failed }`; `failed` counts other notes that could not be updated,
  // including those whose new link text would not parse back.
  // Notes in `skipIds` (unsaved drafts) are left alone.
  const renameNote = useCallback(async (note, path, skipIds = new Set()) => {
    const before = await store.listNotes(vaultId)
    const saved = await store.putNote({ ...note, path })
    const after = before.map((n) => (n.id === saved.id ? { ...n, path: saved.path } : n))
    const writes = []
    let unparsable = 0
    for (const other of before) {
      if (other.id === saved.id || skipIds.has(other.id)) continue
      const body = renameLinks(other.body, note, before, after)
      // null: the new link text would not parse back, so the note keeps its old links.
      if (body === null) unparsable += 1
      else if (body !== other.body) writes.push(store.putNote({ ...other, body }))
    }
    const results = await Promise.allSettled(writes)
    const failed = unparsable + results.filter((r) => r.status === 'rejected').length
    await written()
    return { saved, failed }
  }, [store, vaultId, written])

  const deleteNote = useCallback(async (note) => {
    deletedRef.current.add(note.id)
    try {
      await store.deleteNote(note.id)
    } catch (err) {
      deletedRef.current.delete(note.id)
      throw err
    }
    await written(note.vaultId)
  }, [store, written])

  // Puts a note back from the trash; resolves null when the entry is gone.
  const restoreNote = useCallback(async (entryId) => {
    const note = await store.restoreNote(entryId)
    // It has its old id, so its saves must no longer be dropped as late ones.
    if (note) deletedRef.current.delete(note.id)
    await written(note?.vaultId)
    return note
  }, [store, written])

  const current = state.vaultId === vaultId && Boolean(vaultId)
  return {
    notes: current ? state.notes : [],
    loading: Boolean(vaultId) && !current,
    error: current ? state.error : null,
    createNote,
    createNoteAt,
    saveNote,
    renameNote,
    deleteNote,
    restoreNote,
    written,
    refresh,
  }
}
