import React, { useState } from 'react'
import Dialog from './Dialog.jsx'
import { ServerPasswordForm } from './ServerSignIn.jsx'
import { buildBackupPayload, restoreBackup } from '../backup/vaultBackup.js'
import { collectImages } from '../vault/images.js'
import { serverKey } from '../vault/storagePlace.js'
import { WELCOME_BROWSER, WELCOME_SERVER } from '../vault/welcome.js'

const plural = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`

/** Copies a vault of this browser to the server, as a new vault there. */
export default function CopyToServer({ store, vault, settleSaves, openServer, onClose }) {
  const [server] = useState(openServer)
  const [signedIn, setSignedIn] = useState(() => Boolean(serverKey.read()))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const copy = async () => {
    setBusy(true)
    setError('')
    try {
      const settled = await settleSaves()
      if (settled !== true) throw new Error('some text is not saved yet. Try again.')
      // An untouched Welcome note would say there that notes never leave the browser.
      const notes = (await store.listNotes(vault.id))
        .map((note) => (note.body === WELCOME_BROWSER ? { ...note, body: WELCOME_SERVER } : note))
      const { images, missing } = await collectImages(store, vault.id, notes)
      const result = await restoreBackup(server, buildBackupPayload(vault, notes, images), { word: 'copy' })
      const lost = result.skipped + result.imagesSkipped + missing
      setDone(`Copied ${plural(result.restored, 'note')} and ${plural(result.images, 'image')} to the server as “${result.vault.name}”.${
        lost > 0 ? ` ${lost === 1 ? '1 note or image' : `${lost} notes or images`} could not be copied. Check that vault before you rely on it.` : ''}`)
    } catch (err) {
      if (err?.code === 'SIGNED_OUT') setSignedIn(false)
      setError(`Could not copy: ${err?.message || 'unknown error'}`)
    }
    setBusy(false)
  }

  const close = () => {
    if (!busy) onClose()
  }
  return (
    <Dialog title="Copy this vault to the server" onClose={close}>
      <p className="rb-backup__status" role="status">{done || (busy ? 'Copying…' : '')}</p>
      {error && <p className="rb-error rb-backup__error" role="alert">{error}</p>}
      {!done && (
        <p className="rb-backup__hint">
          {`Copies the notes and images of “${vault.name}” to a new vault on the home server. The original stays here. Trash and history are not copied.`}
        </p>
      )}
      {!done && <p className="rb-backup__warning">Notes on the server are not encrypted, nor on their way there.</p>}
      {done ? (
        <div className="rb-backup__actions"><button type="button" className="rb-button" onClick={close}>Close</button></div>
      ) : !signedIn ? (
        <ServerPasswordForm store={server} onSignedIn={() => setSignedIn(true)} inDialog>
          <button type="button" className="rb-button" onClick={close}>Cancel</button>
        </ServerPasswordForm>
      ) : (
        <div className="rb-backup__actions">
          <button type="button" className="rb-button rb-backup__submit" onClick={copy} disabled={busy}>Copy</button>
          <button type="button" className="rb-button" onClick={close} disabled={busy}>Cancel</button>
        </div>
      )}
    </Dialog>
  )
}
