import React, { useEffect, useState } from 'react'
import Dialog from './Dialog.jsx'
import { copyText } from '../utils/clipboard.js'
import { KEEP_DAYS, MAX_VERSIONS } from '../vault/kept.js'
import '../styles/shell/safety.css'

const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })

// The older versions of one note, shown as plain text. `onRestore(body)` puts one back and
// `settle()` saves the note's latest text; both resolve false when that text could not be saved.
export default function HistoryDialog({ store, note, title, settle, onRestore, onClose }) {
  const [versions, setVersions] = useState(null)
  const [chosenId, setChosenId] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    store.listVersions(note.id).then(
      (list) => { if (live) setVersions(list) },
      (err) => { if (live) setError(`Could not read the history: ${err?.message || 'unknown error'}`) },
    )
    return () => { live = false }
  }, [store, note.id])

  const entries = versions?.entries ?? []
  const chosen = entries.find((entry) => entry.id === chosenId) ?? entries[0]

  const restore = async () => {
    setError('')
    if ((await onRestore(chosen.note.body)) === false) setError('Not restored: your latest text could not be saved first.')
  }

  const clear = async () => {
    setError('')
    try {
      // A save still to come would put the text it replaces back into the history.
      if ((await settle()) === false) throw new Error('your latest text is not saved yet')
      await store.clearVersions(note.id)
      setVersions({ entries: [], unreadable: 0 })
      setStatus('History cleared.')
    } catch (err) {
      setError(`Could not clear the history: ${err?.message || 'unknown error'}`)
    }
    setConfirming(false)
  }

  return (
    <Dialog title={`History of ${title}`} className="rb-history" onClose={onClose}>
      <p className="rb-backup__hint">
        {`Rootbook keeps up to ${MAX_VERSIONS} older versions for ${KEEP_DAYS} days. To get rid of something secret, delete it from the note first, then clear the history.`}
      </p>
      <p className="rb-backup__status" role="status">{status || (versions || error ? '' : 'Reading the history…')}</p>
      {error && <p className="rb-error rb-backup__error" role="alert">{error}</p>}
      {versions?.unreadable > 0 && (
        <p className="rb-backup__warning">Some versions could not be decrypted. Lock settings can clear them.</p>
      )}
      {versions && entries.length === 0 && <p className="rb-backup__hint">No older versions.</p>}
      {chosen && (
        <div className="rb-history__body">
          <ul className="rb-history__list" aria-label="Versions">
            {entries.map((entry) => (
              <li key={entry.id}>
                <button type="button" className="rb-button" aria-pressed={entry === chosen} onClick={() => { setChosenId(entry.id); setStatus('') }}>
                  {when(entry.note.updatedAt)}
                </button>
              </li>
            ))}
          </ul>
          <textarea className="rb-history__text" aria-label={`Text from ${when(chosen.note.updatedAt)}`} readOnly value={chosen.note.body} />
        </div>
      )}
      <div className="rb-backup__actions">
        {confirming ? (
          <span className="rb-trash__confirm" role="group" aria-label="Confirm clear history">
            <span>Delete every older version of this note? This cannot be undone.</span>
            <button type="button" className="rb-button" onClick={() => setConfirming(false)}>Cancel</button>
            <button type="button" className="rb-button rb-trash__danger" onClick={clear}>Delete versions</button>
          </span>
        ) : (
          <>
            {chosen && (
              <>
                <button type="button" className="rb-button rb-backup__submit" onClick={restore}>Restore this version</button>
                <button type="button" className="rb-button" onClick={() => copyText(chosen.note.body)}>Copy text</button>
              </>
            )}
            {(chosen || versions?.unreadable > 0) && <button type="button" className="rb-button" onClick={() => setConfirming(true)}>Clear history</button>}
            <button type="button" className="rb-button" onClick={onClose}>Close</button>
          </>
        )}
      </div>
    </Dialog>
  )
}
