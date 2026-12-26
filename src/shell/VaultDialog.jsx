import React, { useEffect, useState } from 'react'
import Dialog from './Dialog.jsx'
import { readBackupRecord } from '../backup/reminder.js'
import { canEncrypt } from '../utils/browserCrypto.js'
import '../styles/shell/safety.css'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
// As the page shows a name: runs of spaces look like one.
const seen = (name) => name.replace(/\s+/g, ' ').trim()

// Renames the open vault, or deletes it for good once its name is typed.
export default function VaultDialog({ store, vault, onRename, onDelete, onBackup, onClose }) {
  const [name, setName] = useState(vault.name)
  const [typed, setTyped] = useState('')
  const [holds, setHolds] = useState(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    const count = async () => {
      const notes = await store.listNotes(vault.id)
      const [images, trash, record] = await Promise.all([
        store.listImageNames(vault.id), store.listTrash(vault.id), readBackupRecord(store, vault.id),
      ])
      const damaged = store.damagedCount?.(vault.id) ?? 0
      return {
        notes: notes.length + damaged,
        images: images.length,
        trash: trash.entries.length + trash.unreadable,
        backup: record.at ? `Its last backup was on ${new Date(record.at).toLocaleDateString()}.` : 'It has no backup recorded.',
      }
    }
    count().then(
      (result) => { if (live) setHolds(result) },
      () => { if (live) setHolds({ failed: true }) },
    )
    return () => { live = false }
  }, [store, vault.id])

  const run = async (work, failed) => {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      await work()
    } catch (err) {
      setError(`${failed}: ${err?.message || 'unknown error'}`)
    }
    setBusy(false)
  }

  const rename = (event) => {
    event.preventDefault()
    run(async () => {
      await onRename(name.trim())
      setStatus('Renamed.')
    }, 'Could not rename')
  }
  const remove = (event) => {
    event.preventDefault()
    if (seen(typed) === seen(vault.name)) run(onDelete, 'Could not delete')
  }

  return (
    <Dialog title="Rename or delete vault" onClose={() => { if (!busy) onClose() }}>
      <p className="rb-backup__status" role="status">{status}</p>
      {error && <p className="rb-error rb-backup__error" role="alert">{error}</p>}
      <form className="rb-backup__form" onSubmit={rename}>
        <label className="rb-backup__field">
          <span>Vault name</span>
          <input type="text" value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
        </label>
        <div className="rb-backup__actions">
          <button type="submit" className="rb-button rb-backup__submit" disabled={busy || !name.trim() || name.trim() === vault.name}>Save name</button>
        </div>
      </form>
      <form className="rb-backup__form rb-vault-delete" onSubmit={remove}>
        <p className="rb-backup__warning">
          {`Deleting “${vault.name}” cannot be undone. It does not go to the trash.`}
        </p>
        <p className="rb-backup__hint">
          {!holds ? 'Counting what it holds…'
            : holds.failed ? 'Rootbook could not count what it holds.'
              : `It holds ${plural(holds.notes, 'note')}, ${plural(holds.images, 'image')} and ${plural(holds.trash, 'note')} in the trash. All of it goes, with the history. ${holds.backup}`}
        </p>
        <label className="rb-backup__field">
          <span>{`Type ${seen(vault.name)} to confirm`}</span>
          <input type="text" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" spellCheck={false} />
        </label>
        <div className="rb-backup__actions">
          <button type="submit" className="rb-button rb-trash__danger" disabled={busy || !holds || seen(typed) !== seen(vault.name)}>Delete vault</button>
          <button type="button" className="rb-button" onClick={onBackup} disabled={busy}>{canEncrypt() ? 'Back up first' : 'Export first'}</button>
          <button type="button" className="rb-button" onClick={onClose} disabled={busy}>Close</button>
        </div>
      </form>
    </Dialog>
  )
}
