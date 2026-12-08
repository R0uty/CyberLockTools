import React, { useEffect, useMemo, useRef, useState } from 'react'
import { marked } from 'marked'
import { sanitizeHtml } from '../utils/htmlSanitizer.js'
import { parseFrontmatter, sanitizeFileName, titleFromPath } from '../vault/note.js'
import '../styles/shell/shell.css'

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
  const renamingRef = useRef(false)

  useEffect(() => {
    noteRef.current = note
    onSaveRef.current = onSave
  })

  // Cleanup runs when the note changes or the pane unmounts, before the refs above update.
  useEffect(() => {
    return () => {
      clearTimeout(timerRef.current)
      const pending = pendingRef.current
      pendingRef.current = null
      if (pending) {
        Promise.resolve(onSaveRef.current({ ...noteRef.current, body: pending.body })).catch(() => {})
      }
    }
  }, [note.id])

  const flush = async () => {
    const pending = pendingRef.current
    if (!pending) return
    pendingRef.current = null
    setStatus(SAVING)
    try {
      await onSaveRef.current({ ...noteRef.current, body: pending.body })
      if (!pendingRef.current) setStatus(SAVED)
    } catch (err) {
      setStatus(`Not saved: ${err?.message || 'unknown error'}`)
    }
  }

  const handleBodyChange = (event) => {
    const next = event.target.value
    setBody(next)
    setStatus(SAVING)
    pendingRef.current = { body: next }
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, autosaveMs)
  }

  const commitRename = async () => {
    const value = name.trim()
    if (renamingRef.current || !value || value === title) {
      setName(title)
      return
    }
    renamingRef.current = true
    setRenameError('')
    try {
      await onRename(noteRef.current, `${folderOf(note.path)}${sanitizeFileName(value)}.md`)
    } catch (err) {
      setName(title)
      setRenameError(
        err?.code === 'PATH_TAKEN'
          ? 'A note with that name already exists'
          : `Could not rename: ${err?.message || 'unknown error'}`,
      )
    } finally {
      renamingRef.current = false
    }
  }

  const confirmDelete = async () => {
    clearTimeout(timerRef.current)
    pendingRef.current = null
    setDeleteError('')
    try {
      await onDelete(note)
    } catch (err) {
      setDeleteError(`Could not delete: ${err?.message || 'unknown error'}`)
      setConfirming(false)
    }
  }

  const previewHtml = useMemo(
    () => (mode === 'preview' ? sanitizeHtml(marked(parseFrontmatter(body).content)) : ''),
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
        <textarea
          className="rb-note__text"
          aria-label="Note text"
          value={body}
          onChange={handleBodyChange}
          spellCheck={false}
        />
      ) : (
        <div className="rb-note__preview" dangerouslySetInnerHTML={{ __html: previewHtml }} />
      )}
    </section>
  )
}
