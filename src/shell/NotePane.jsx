import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { renderPreview } from './previewHtml.js'
import { sanitizeFileName, titleFromPath } from '../vault/note.js'
import '../styles/shell/shell.css'

const NoteEditor = React.lazy(() => import('../editor/NoteEditor.jsx'))

const SAVED = 'Saved'
const SAVING = 'Saving…'

function folderOf(path) {
  const index = path.lastIndexOf('/')
  return index === -1 ? '' : path.slice(0, index + 1)
}

export default function NotePane({ note, onSave, onRename, onDelete, autosaveMs = 400 }) {
  const title = titleFromPath(note.path)
  const [syncedId, setSyncedId] = useState(note.id)
  const [syncedPath, setSyncedPath] = useState(note.path)
  const [body, setBody] = useState(note.body)
  const [name, setName] = useState(title)
  const [mode, setMode] = useState('edit')
  const [status, setStatus] = useState(SAVED)
  const [renameError, setRenameError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  // Reset per-note state while rendering so a new note never flashes the old one.
  if (syncedPath !== note.path) {
    setSyncedPath(note.path)
    setName(title)
  }
  if (syncedId !== note.id) {
    setSyncedId(note.id)
    setBody(note.body)
    setMode('edit')
    setStatus(SAVED)
    setRenameError('')
    setConfirming(false)
    setDeleteError('')
  }


  const timerRef = useRef(null)
  const pendingRef = useRef(null)
  const noteRef = useRef(note)
  const onSaveRef = useRef(onSave)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    noteRef.current = note
    onSaveRef.current = onSave
  })

  // Declared before the flush effect so its cleanup runs first on unmount.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Cleanup runs when the note changes or the pane unmounts, before the refs above update.
  useEffect(() => {
    return () => {
      clearTimeout(timerRef.current)
      const pending = pendingRef.current
      pendingRef.current = null
      if (!pending) return
      Promise.resolve(onSaveRef.current({ ...noteRef.current, body: pending.body })).catch((err) => {
        if (mountedRef.current) setStatus(`Not saved: ${err?.message || 'unknown error'}`)
        else console.error('Rootbook: could not save note on close', err)
      })
    }
  }, [note.id])

  const schedule = () => {
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, autosaveMs)
  }

  // Saves the latest pending body. Held back while a rename or delete is in flight.
  const flush = async () => {
    const pending = pendingRef.current
    if (!pending || busyRef.current) return
    pendingRef.current = null
    setStatus(SAVING)
    try {
      await onSaveRef.current({ ...noteRef.current, body: pending.body })
      if (!pendingRef.current) setStatus(SAVED)
    } catch (err) {
      if (!pendingRef.current) pendingRef.current = pending
      setStatus(`Not saved: ${err?.message || 'unknown error'}`)
    }
  }

  const flushRef = useRef(flush)
  useEffect(() => {
    flushRef.current = flush
  })

  // React does not unmount on reload or tab close, so save the pending body as the page goes away.
  useEffect(() => {
    const flushNow = () => {
      if (!pendingRef.current) return
      clearTimeout(timerRef.current)
      flushRef.current()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flushNow)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flushNow)
    }
  }, [])

  const handleBodyChange = (next) => {
    setBody(next)
    setStatus(SAVING)
    pendingRef.current = { body: next }
    schedule()
  }

  const commitRename = async () => {
    const value = name.trim()
    if (busyRef.current || !value || value === title) {
      setName(title)
      return
    }
    const newPath = `${folderOf(note.path)}${sanitizeFileName(value)}.md`
    clearTimeout(timerRef.current)
    const latestBody = pendingRef.current ? pendingRef.current.body : noteRef.current.body
    busyRef.current = true
    setRenameError('')
    try {
      const renamed = await onRename({ ...noteRef.current, body: latestBody }, newPath)
      noteRef.current = { ...noteRef.current, ...(renamed || {}), path: newPath }
    } catch (err) {
      setName(title)
      setRenameError(
        err?.code === 'PATH_TAKEN'
          ? 'A note with that name already exists'
          : `Could not rename: ${err?.message || 'unknown error'}`,
      )
    } finally {
      busyRef.current = false
      if (pendingRef.current) schedule()
    }
  }

  const confirmDelete = async () => {
    clearTimeout(timerRef.current)
    busyRef.current = true
    setDeleteError('')
    try {
      await onDelete(note)
      pendingRef.current = null
    } catch (err) {
      setDeleteError(`Could not delete: ${err?.message || 'unknown error'}`)
      setConfirming(false)
      if (pendingRef.current) {
        setStatus(SAVING)
        schedule()
      }
    } finally {
      busyRef.current = false
    }
  }


  const previewHtml = useMemo(
    () => (mode === 'preview' ? renderPreview(body) : ''),
    [mode, body],
  )

  return (
    <section className="rb-note" aria-label="Note">
      <header className="rb-note__header">
        <input
          className="rb-note__title"
          aria-label="Note name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={commitRename}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitRename()
            else if (event.key === 'Escape') setName(title)
          }}
        />
        <div className="rb-note__toolbar">
          <div className="rb-note__modes">
            <button type="button" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>
              Edit
            </button>
            <button type="button" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>
              Preview
            </button>
          </div>
          <span className="rb-note__status" aria-live="polite">{status}</span>
          {confirming ? (
            <span className="rb-note__confirm" role="group" aria-label="Confirm delete">
              <span>{`Delete ${title}? This cannot be undone.`}</span>
              <button type="button" onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="rb-note__danger" onClick={confirmDelete}>Delete</button>
            </span>
          ) : (
            <button type="button" className="rb-note__delete" onClick={() => setConfirming(true)}>
              Delete note
            </button>
          )}
        </div>
        {renameError && <p className="rb-note__error" role="alert">{renameError}</p>}
        {deleteError && <p className="rb-note__error" role="alert">{deleteError}</p>}
      </header>
      {mode === 'edit' ? (
        <Suspense fallback={<p className="rb-note__loading">Loading editor…</p>}>
          <NoteEditor key={note.id} value={body} onChange={handleBodyChange} label="Note text" />
        </Suspense>
      ) : (
        <div className="rb-note__preview" dangerouslySetInnerHTML={{ __html: previewHtml }} />
      )}
    </section>
  )
}
