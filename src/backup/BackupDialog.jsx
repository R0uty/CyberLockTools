import React, { useEffect, useId, useRef, useState } from 'react'
import { backupFileName, buildBackupPayload, restoreBackup } from './vaultBackup.js'
import { decryptBackup, encryptBackup, MAX_BACKUP_BYTES } from './backupFile.js'
import { passphraseProblem } from '../utils/passphrase.js'
import { buildMarkdownExport, exportFileName } from '../export/markdownExport.js'
import { collectImages, unusedImages } from '../vault/images.js'
import { allTexts } from '../vault/trash.js'
import { recordBackup } from './reminder.js'
import { canEncrypt } from '../utils/browserCrypto.js'
import { notSavedMessage } from '../vault/lockSession.js'
import '../styles/shell/shell.css'
import '../styles/shell/backup.css'

const BACKUP_TOO_LARGE = 'This vault is too large to back up as one file (over 250 MB).'
const NOTES_UNREADABLE = "Could not read the vault's notes."
const HINT = 'Use four or more random words. Longer is stronger.'
const TOO_LARGE = 'This file is too large to restore (over 250 MB).'
const WARNING = 'If you lose this passphrase, nobody can open this backup. Rootbook cannot recover it.'
const EXPORT_INTRO = "Downloads this vault's notes and their images as a .zip of Markdown files in their folders. Obsidian or any text editor can open them."
const EXPORT_WARNING = 'This file is not encrypted. Anyone who gets it can read every note and see every image in this vault.'
const TITLES = { backup: 'Back up vault', restore: 'Restore backup', export: 'Export as Markdown', images: 'Remove unused images' }

const noteCount = (n) => `${n} ${n === 1 ? 'note' : 'notes'}`
const imageCount = (n) => `${n} ${n === 1 ? 'image' : 'images'}`
const withImages = (notes, images) => (images > 0 ? `${noteCount(notes)} and ${imageCount(images)}` : noteCount(notes))
const missingImages = (n) => (n > 0 ? ` ${imageCount(n)} used in notes could not be found or read and ${n === 1 ? 'was' : 'were'} left out.` : '')

// Saves text or bytes as a file through a temporary link; the object URL is revoked a moment after the click.
function downloadFile(fileName, data, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const FOCUSABLE = 'input, button, select, textarea, [tabindex]:not([tabindex="-1"])'

// Passphrases live only in this component's state. They are cleared when the work ends, and when
// a backup fails; a failed restore keeps it, so a typo can be fixed or another file tried.
export default function BackupDialog({
  mode,
  vault,
  store,
  onClose,
  onRestored,
  iterations,
  download = downloadFile,
  beforeChange,
  maxBytes = MAX_BACKUP_BYTES,
}) {
  const restoring = mode === 'restore'
  const exporting = mode === 'export'
  const cleaning = mode === 'images'
  // Names of images no note uses, once counted (cleaning only).
  const [unused, setUnused] = useState(null)
  const title = TITLES[mode] ?? TITLES.backup
  const [passphrase, setPassphrase] = useState('')
  const [repeat, setRepeat] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const dialogRef = useRef(null)
  const firstRef = useRef(null)
  const closeRef = useRef(null)
  // Set when the dialog unmounts, so work that finishes later does nothing.
  const cancelledRef = useRef(false)
  const openerRef = useRef(null)
  const headingId = useId()
  const warningId = useId()
  const hintId = useId()

  useEffect(() => {
    cancelledRef.current = false
    openerRef.current = document.activeElement
    firstRef.current?.focus()
    return () => {
      cancelledRef.current = true
      const opener = openerRef.current
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  useEffect(() => {
    if (done) closeRef.current?.focus()
  }, [done])

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Tab') {
      const items = [...dialogRef.current.querySelectorAll(FOCUSABLE)].filter((el) => !el.disabled)
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  const finish = (message) => {
    setPassphrase('')
    setRepeat('')
    setDone(message)
  }

  // Returns null, so a step can end with `return fail(…)`.
  const fail = (message) => {
    if (!restoring) {
      setPassphrase('')
      setRepeat('')
    }
    setError(message)
    return null
  }

  // Shell's settle-saves: true (or nothing) to go on, false when saves failed, or
  // `{ unsaved: [titles] }` naming closed notes whose text would not save.
  const unsavedProblem = async (action) => {
    const result = beforeChange ? await beforeChange() : true
    if (result === false) return `Could not save your changes, so Rootbook did not ${action}. Try again.`
    if (result?.unsaved?.length) return notSavedMessage(result.unsaved, action)
    return null
  }

  const runBackup = async () => {
    const problem = passphraseProblem(passphrase, repeat)
    if (problem) return fail(problem)
    const unsaved = await unsavedProblem('back up the vault')
    if (cancelledRef.current) return
    if (unsaved) return fail(unsaved)
    const readAt = new Date()
    let notes
    try {
      notes = await store.listNotes(vault.id)
    } catch {
      return fail(NOTES_UNREADABLE)
    }
    const { images, missing } = await collectImages(store, vault.id, notes)
    const text = await encryptBackup(buildBackupPayload(vault, notes, images), passphrase, { iterations })
    if (cancelledRef.current) return
    if (new Blob([text]).size > maxBytes) return fail(BACKUP_TOO_LARGE)
    download(backupFileName(), text)
    // Only the reminder needs this; the backup itself is done.
    await recordBackup(store, vault.id, readAt).catch(() => {})
    finish(`Backed up ${withImages(notes.length, images.length)}.${leftOut()}${missingImages(missing)}`)
  }

  // Notes an encrypted store skipped because they would not decrypt.
  const leftOut = () => {
    const skipped = typeof store.damagedCount === 'function' ? store.damagedCount(vault.id) : 0
    return skipped > 0 ? ` ${noteCount(skipped)} could not be decrypted and ${skipped === 1 ? 'was' : 'were'} left out.` : ''
  }

  const runExport = async () => {
    const unsaved = await unsavedProblem('export the vault')
    if (cancelledRef.current) return
    if (unsaved) return fail(unsaved)
    let notes
    try {
      notes = await store.listNotes(vault.id)
    } catch {
      return fail(NOTES_UNREADABLE)
    }
    const now = new Date()
    const { images, missing } = await collectImages(store, vault.id, notes)
    const bytes = buildMarkdownExport(notes, now, images)
    if (cancelledRef.current) return
    download(exportFileName(now), bytes, 'application/zip')
    // Where the browser cannot encrypt, an export is the only backup there is.
    if (!canEncrypt()) await recordBackup(store, vault.id, now).catch(() => {})
    finish(`Exported ${withImages(notes.length, images.length)}.${leftOut()}${missingImages(missing)}`)
  }

  // Unused images of the vault, or null after `fail`. A note that cannot be read might use some.
  const findUnused = async () => {
    const unsaved = await unsavedProblem('check the images')
    if (cancelledRef.current) return null
    if (unsaved) return fail(unsaved)
    let texts
    try {
      texts = await allTexts(store, vault.id)
    } catch {
      return fail(NOTES_UNREADABLE)
    }
    if (texts === null) return fail('Some notes could not be decrypted, so Rootbook cannot tell which images they use. Clear them in Lock settings first.')
    return unusedImages(store, vault.id, texts)
  }

  const runClean = async () => {
    const found = await findUnused()
    if (!found || cancelledRef.current) return
    if (!unused) {
      if (found.length === 0) finish('No unused images found.')
      else setUnused(found)
      return
    }
    // Only what was unused both when counted and now: another tab may have added one since.
    const names = found.filter((name) => unused.includes(name))
    await store.deleteImages(vault.id, names)
    finish(`Removed ${imageCount(names.length)}.`)
  }

  const runRestore = async () => {
    if (!file) return fail('Choose a backup file.')
    if (file.size > maxBytes) return fail(TOO_LARGE)
    const text = await file.text()
    const payload = await decryptBackup(text, passphrase)
    // Once restoreBackup starts writing it finishes, so no half-made vault is left behind.
    if (cancelledRef.current) return
    const { vault: created, restored, skipped, images, imagesSkipped } = await restoreBackup(store, payload)
    // The file just restored is this vault's backup.
    await recordBackup(store, created.id, Date.now()).catch(() => {})
    onRestored(created.id)
    finish(`Restored ${withImages(restored, images)}.${skipped > 0 ? ` Skipped ${skipped}.` : ''}${imagesSkipped > 0 ? ` ${imageCount(imagesSkipped)} could not be restored.` : ''}`)
  }

  const submit = async (event) => {
    event.preventDefault()
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      await (restoring ? runRestore() : exporting ? runExport() : cleaning ? runClean() : runBackup())
    } catch (err) {
      fail(err?.message || 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="rb-backup__backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="rb-backup"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        ref={dialogRef}
        onKeyDown={onKeyDown}
      >
        <h2 className="rb-backup__title" id={headingId}>{title}</h2>
        {done ? (
          <>
            <p className="rb-backup__status" role="status">{done}</p>
            <div className="rb-backup__actions">
              <button type="button" className="rb-button" onClick={onClose} ref={closeRef}>Close</button>
            </div>
          </>
        ) : (
          cleaning ? (
          <form className="rb-backup__form" onSubmit={submit}>
            <p className="rb-backup__hint">
              {unused
                ? `${imageCount(unused.length)} in this vault ${unused.length === 1 ? 'is' : 'are'} not used in any note. Removing ${unused.length === 1 ? 'it' : 'them'} cannot be undone.`
                : 'Finds images that no note uses any more, in this vault or its trash. Images only an older version shows count as unused. You see how many before anything is removed.'}
            </p>
            {error && <p className="rb-error rb-backup__error" role="alert">{error}</p>}
            <div className="rb-backup__actions">
              <button type="submit" className="rb-button rb-backup__submit" disabled={busy} ref={firstRef}>
                {busy ? (unused ? 'Removing…' : 'Checking…') : unused ? `Remove ${imageCount(unused.length)}` : 'Find unused images'}
              </button>
              <button type="button" className="rb-button" onClick={onClose}>Cancel</button>
            </div>
          </form>
          ) : exporting ? (
          <form className="rb-backup__form" onSubmit={submit}>
            <p className="rb-backup__hint">{EXPORT_INTRO}</p>
            <p className="rb-backup__warning">{EXPORT_WARNING}</p>
            {error && <p className="rb-error rb-backup__error" role="alert">{error}</p>}
            <div className="rb-backup__actions">
              <button type="submit" className="rb-button rb-backup__submit" disabled={busy} ref={firstRef}>
                {busy ? 'Exporting…' : 'Download Markdown'}
              </button>
              <button type="button" className="rb-button" onClick={onClose}>Cancel</button>
            </div>
          </form>
          ) : (
          <form className="rb-backup__form" onSubmit={submit}>
            {restoring ? (
              <label className="rb-backup__field">
                <span>Backup file</span>
                <input
                  type="file"
                  accept=".rootbook,application/json"
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                  ref={firstRef}
                />
              </label>
            ) : (
              <p className="rb-backup__warning" id={warningId}>{WARNING}</p>
            )}
            <label className="rb-backup__field">
              <span>Passphrase</span>
              <input
                type="password"
                value={passphrase}
                onChange={(event) => setPassphrase(event.target.value)}
                autoComplete={restoring ? 'current-password' : 'new-password'}
                aria-describedby={restoring ? undefined : `${hintId} ${warningId}`}
                ref={restoring ? undefined : firstRef}
              />
            </label>
            {!restoring && <p className="rb-backup__hint" id={hintId}>{HINT}</p>}
            {!restoring && (
              <label className="rb-backup__field">
                <span>Repeat passphrase</span>
                <input
                  type="password"
                  value={repeat}
                  onChange={(event) => setRepeat(event.target.value)}
                  autoComplete="new-password"
                />
              </label>
            )}
            {error && <p className="rb-error rb-backup__error" role="alert">{error}</p>}
            <div className="rb-backup__actions">
              <button type="submit" className="rb-button rb-backup__submit" disabled={busy}>
                {busy ? (restoring ? 'Restoring…' : 'Encrypting…') : restoring ? 'Restore' : 'Encrypt and download'}
              </button>
              <button type="button" className="rb-button" onClick={onClose}>Cancel</button>
            </div>
          </form>
          )
        )}
      </div>
    </div>
  )
}
