import { useCallback, useEffect, useRef, useState } from 'react'
import { createNote as buildNote } from '../vault/note.js'

const UNTITLED = 'Untitled'

function candidatePath(folderPath, n) {
  const name = n === 1 ? `${UNTITLED}.md` : `${UNTITLED} ${n}.md`
  return folderPath ? `${folderPath}/${name}` : name
}

// Loads and mutates the notes of one vault. Every write refreshes the list.
export function useVault(store, vaultId) {
  const [state, setState] = useState({ vaultId: null, notes: [], error: null })
  const requestRef = useRef(0)
  const deletedRef = useRef(new Set())

  // Only the latest request may update state, so a stale vault never wins.
  const refresh = useCallback(() => {
    if (!store || !vaultId) return Promise.resolve([])
    const request = ++requestRef.current
    return Promise.resolve()
      .then(() => store.listNotes(vaultId))
      .then(
        (notes) => {
          if (request === requestRef.current) setState({ vaultId, notes, error: null })
          return notes
        },
        (err) => {
          if (request === requestRef.current) {
            setState({ vaultId, notes: [], error: err?.message || 'Could not load notes' })
          }
          return []
        },
      )
  }, [store, vaultId])

  useEffect(() => {
    refresh()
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
        await refresh()
        return saved
      } catch (err) {
        if (err?.code !== 'PATH_TAKEN') throw err
      }
    }
  }, [store, vaultId, refresh])

  const saveNote = useCallback(async (note) => {
    // A pending autosave can flush after a delete; never resurrect the note.
    if (deletedRef.current.has(note.id)) return note
    const saved = await store.putNote(note)
    await refresh()
    return saved
  }, [store, refresh])

  const renameNote = useCallback(async (note, path) => {
    const saved = await store.putNote({ ...note, path })
    await refresh()
    return saved
  }, [store, refresh])

  const deleteNote = useCallback(async (note) => {
    deletedRef.current.add(note.id)
    try {
      await store.deleteNote(note.id)
    } catch (err) {
      deletedRef.current.delete(note.id)
      throw err
    }
    await refresh()
  }, [store, refresh])

  const current = state.vaultId === vaultId && Boolean(vaultId)
  return {
    notes: current ? state.notes : [],
    loading: Boolean(vaultId) && !current,
    error: current ? state.error : null,
    createNote,
    saveNote,
    renameNote,
    deleteNote,
    refresh,
  }
}
