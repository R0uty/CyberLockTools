import React, { Suspense, lazy, useEffect, useState } from 'react'
import Dialog from './Dialog.jsx'
import { ServerPasswordForm } from './ServerSignIn.jsx'
import { createServerStore } from '../vault/serverStore.js'
import { serverKeepsNotes, setNotesPlace } from '../vault/storagePlace.js'

const CopyToServer = lazy(() => import('./CopyToServer.jsx'))

const LEAVE = 'Some text is not saved yet, so nothing was changed. Try again.'

/**
 * Where the notes are kept, and signing in and out. Nothing at all unless the server that
 * serves this page keeps notes. `settleSaves` as in useNoteSaves.
 */
export default function NotesPlace({ store, vault, settleSaves, reload, onError, openServer = createServerStore }) {
  const onServer = store.kind === 'server'
  const [status, setStatus] = useState('ok')
  const [signInOpen, setSignInOpen] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!onServer) return undefined
    return store.onStatus((next) => {
      setStatus(next)
      setSignInOpen(next === 'signed-out')
    })
  }, [store, onServer])

  if (!onServer && !serverKeepsNotes()) return null

  const leave = async (action) => {
    setBusy(true)
    onError(null)
    if ((await settleSaves()) !== true) {
      setBusy(false)
      onError(LEAVE)
      return
    }
    await action()
    reload()
  }

  return (
    <div className="rb-place">
      <label className="rb-place__choice">
        <span>Notes are kept in</span>
        <select value={onServer ? 'server' : 'browser'} disabled={busy} onChange={(event) => { const { value } = event.target; leave(() => setNotesPlace(value)) }}>
          <option value="browser">This browser</option>
          <option value="server">Home server</option>
        </select>
      </label>
      <p className="rb-place__hint">The two hold different notes.</p>
      <div className="rb-vault__backup">
        {onServer
          ? <button type="button" className="rb-button" onClick={() => leave(() => store.signOut())} disabled={busy || status !== 'ok'}>Sign out</button>
          : vault && <button type="button" className="rb-button" onClick={() => setCopyOpen(true)} disabled={busy}>Copy this vault to the server</button>}
      </div>
      {onServer && status !== 'ok' && (
        <div className="rb-reminder" role="alert">
          <p>{status === 'offline' ? 'The home server cannot be reached. Text you type stays on this page and is saved when it is back. Keep the page open.' : 'You are signed out of the home server. Text you type stays on this page until you sign in.'}</p>
          {status === 'signed-out' && (
            <div className="rb-reminder__actions"><button type="button" className="rb-button" onClick={() => setSignInOpen(true)}>Sign in</button></div>
          )}
        </div>
      )}
      {onServer && signInOpen && (
        <Dialog title="Sign in to your home server" onClose={() => setSignInOpen(false)}>
          <p className="rb-backup__hint">You were signed out. Your text is still here, and is saved once you sign in.</p>
          <ServerPasswordForm store={store} onSignedIn={() => setSignInOpen(false)} inDialog>
            <button type="button" className="rb-button" onClick={() => setSignInOpen(false)}>Not now</button>
          </ServerPasswordForm>
        </Dialog>
      )}
      {copyOpen && vault && (
        <Suspense fallback={null}>
          <CopyToServer store={store} vault={vault} settleSaves={settleSaves} openServer={openServer} onClose={() => setCopyOpen(false)} />
        </Suspense>
      )}
    </div>
  )
}
