import React, { useCallback, useEffect, useRef, useState } from 'react'
import Dialog from './Dialog.jsx'
import { daysLeft, KEEP_DAYS } from '../vault/kept.js'
import { titleFromPath } from '../vault/note.js'
import { deleteForever, expireKept } from '../vault/trash.js'
import '../styles/shell/safety.css'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

// `unsavedTexts` is text not in the store yet, whose images must stay.
export default function TrashDialog({ store, vault, unsavedTexts = [], onRestore, onClose }) {
  const [trash, setTrash] = useState(null)
  // What is waiting for a yes: 'all', an entry id, or null.
  const [confirming, setConfirming] = useState(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  // Expiry runs once, on opening, with the unsaved text there was then.
  const textsRef = useRef(unsavedTexts)

  const load = useCallback(async () => {
    const list = await store.listTrash(vault.id)
    setTrash({ ...list, now: Date.now() })
  }, [store, vault.id])

  useEffect(() => {
    let live = true
    // Expiry is housekeeping: the trash still opens if it fails.
    expireKept(store, { texts: textsRef.current }).catch(() => {}).then(() => (live ? load() : null)).catch((err) => {
      if (live) setError(`Could not open the trash: ${err?.message || 'unknown error'}`)
    })
    return () => { live = false }
  }, [store, load])

  const run = async (work) => {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      setStatus(await work())
    } catch (err) {
      setError(err?.message || 'Something went wrong.')
    }
    setConfirming(null)
    await load().catch(() => {})
    setBusy(false)
  }

  const restore = (entry) => run(async () => {
    const note = await onRestore(entry.id)
    if (!note) return 'That note is no longer in the trash.'
    const [was, is] = [entry.note.path, note.path].map(titleFromPath)
    return was === is ? `Restored “${is}”.` : `Restored as “${is}”, because “${was}” already exists.`
  })

  const remove = (entries) => run(async () => {
    const imagesKept = await deleteForever(store, vault.id, entries, { texts: unsavedTexts })
    const done = `Deleted ${plural(entries.length, 'note')} permanently.`
    return imagesKept ? `${done} Their images are still stored, because another note could not be read and might use them.` : done
  })

  const ask = (question, entries) => (
    <span className="rb-trash__confirm" role="group" aria-label="Confirm permanent delete">
      <span>{question} This cannot be undone.</span>
      <button type="button" className="rb-button" onClick={() => setConfirming(null)} disabled={busy}>Cancel</button>
      <button type="button" className="rb-button rb-trash__danger" onClick={() => remove(entries)} disabled={busy}>Delete permanently</button>
    </span>
  )

  const entries = trash?.entries ?? []
  return (
    <Dialog title="Trash" className="rb-trash" onClose={onClose}>
      <p className="rb-backup__hint">
        {`Deleted notes stay here for ${KEEP_DAYS} days, with their images and history. Backups do not include them.`}
      </p>
      <p className="rb-backup__status" role="status">{status || (trash || error ? '' : 'Opening the trash…')}</p>
      {error && <p className="rb-error rb-backup__error" role="alert">{error}</p>}
      {trash?.unreadable > 0 && (
        <p className="rb-backup__warning">{`${plural(trash.unreadable, 'deleted note')} could not be decrypted. Lock settings can clear ${trash.unreadable === 1 ? 'it' : 'them'}.`}</p>
      )}
      {trash && entries.length === 0 && <p className="rb-backup__hint">The trash is empty.</p>}
      {entries.length > 0 && (
        <ul className="rb-trash__list" aria-label="Deleted notes">
          {entries.map((entry) => {
            const title = titleFromPath(entry.note.path)
            const folder = folderOf(entry.note.path)
            return (
              <li key={entry.id} className="rb-trash__item">
                <span className="rb-trash__name">{title}</span>
                <span className="rb-trash__meta">
                  {`${folder ? `${folder} – ` : ''}deleted ${new Date(entry.at).toLocaleDateString()}, ${plural(daysLeft(entry.at, trash.now), 'day')} left`}
                </span>
                {confirming === entry.id ? ask(`Delete ${title} permanently?`, [entry]) : (
                  <span className="rb-trash__actions">
                    <button type="button" className="rb-button" aria-label={`Restore ${title}`} onClick={() => restore(entry)} disabled={busy}>Restore</button>
                    <button type="button" className="rb-button" aria-label={`Delete ${title} permanently`} onClick={() => setConfirming(entry.id)} disabled={busy}>Delete permanently</button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="rb-backup__actions">
        {confirming === 'all' ? ask(`Delete ${entries.length === 1 ? 'the note' : `all ${entries.length} notes`} in the trash?`, entries) : (
          <>
            {entries.length > 0 && <button type="button" className="rb-button" onClick={() => setConfirming('all')} disabled={busy}>Empty trash</button>}
            <button type="button" className="rb-button" onClick={onClose}>Close</button>
          </>
        )}
      </div>
    </Dialog>
  )
}
