import React, { useCallback, useEffect, useRef, useState } from 'react'
import Shell from './shell/Shell.jsx'
import UnlockScreen from './shell/UnlockScreen.jsx'
import ServerSignIn from './shell/ServerSignIn.jsx'
import FeedbackToast from './components/FeedbackToast'
import { openVaultStore } from './vault/indexedDbStore.js'
import { createServerStore } from './vault/serverStore.js'
import { notesPlace, serverKey, setNotesPlace } from './vault/storagePlace.js'
import { WELCOME_BROWSER } from './vault/welcome.js'
import { createNote } from './vault/note.js'
import { onLockChange } from './vault/lockSession.js'
import { reloadPage } from './utils/reloadPage.js'

// The vault older versions filled with the classic Lab Notes screen's cases. Nothing is imported
// into it any more, but a browser that already has it keeps it, and it is not the user's own.
const LAB_NOTES_VAULT_ID = 'vault:lab-notes'

const WELCOME_IMPORT = `- **Your Lab Notes cases were imported into "Lab Notes (imported)".** Switch between it and this vault with the vault list in the left pane. The originals are left untouched.
`

function welcomeBody(includeImport) {
  return includeImport ? WELCOME_BROWSER + WELCOME_IMPORT : WELCOME_BROWSER
}

// The rest of boot, once the store is open (and unlocked when the vault lock is on).
async function bootVault(store) {
  // The server makes its own first vault.
  if (store.kind === 'server') return { store, lockMode: null }

  // Every user gets a personal vault to start in, even one who only has the Lab Notes vault.
  const before = await store.listVaults()
  const myVault = before.some((v) => v.id !== LAB_NOTES_VAULT_ID)
    ? null
    : await store.createVault({ name: 'My vault', kind: 'personal' })

  if (myVault) {
    const hasImport = (await store.listVaults()).some((v) => v.id === LAB_NOTES_VAULT_ID)
    const body = welcomeBody(hasImport)
    await store.putNote(createNote({ vaultId: myVault.id, path: 'Welcome.md', body }))
  }

  // After a recovery-key unlock the user is asked to choose a new passphrase.
  const info = typeof store.lockInfo === 'function' ? await store.lockInfo().catch(() => null) : null
  const lockMode = info?.unlockedBy === 'recovery' ? 'change' : null

  return { store, lockMode }
}

// The store of the place this browser chose.
const openChosenStore = () => (notesPlace() === 'server' ? createServerStore() : openVaultStore())

export default function App({ openStore = openChosenStore, reload = reloadPage }) {
  const [boot, setBoot] = useState(null)
  const [bootError, setBootError] = useState(null)
  // The locked handle while the unlock screen shows; dropped once unlocked.
  const [locked, setLocked] = useState(null)
  // The server store while its sign-in screen shows.
  const [signedOut, setSignedOut] = useState(null)
  const startedRef = useRef(false)

  const finishBoot = useCallback((store) => {
    bootVault(store).then(
      (result) => setBoot(result),
      (err) => setBootError(err?.message || 'Could not open your vault.')
    )
  }, [])

  useEffect(() => {
    // StrictMode runs effects twice; boot only once so we never create two vaults.
    if (startedRef.current) return
    startedRef.current = true

    Promise.resolve()
      .then(() => openStore())
      .then(
        (opened) => {
          if (opened?.kind === 'locked') setLocked(opened)
          else if (opened?.kind === 'server' && !serverKey.read()) setSignedOut(opened)
          else finishBoot(opened)
        },
        // DB_BLOCKED carries the message to show.
        (err) => setBootError(err?.message || 'Could not open your vault.')
      )
  }, [openStore, finishBoot])

  // While the unlock screen shows, a lock change in another tab (lock turned off, or off and on
  // again) reloads this tab so it starts again from the current lock. A new passphrase, recovery
  // key or auto-lock time is announced as lock-settings, which this screen ignores: unlock() reads
  // the lock again on every try, so only the current secrets work.
  const reloadRef = useRef(reload)
  useEffect(() => {
    reloadRef.current = reload
  })
  useEffect(() => {
    if (!locked) return undefined
    return onLockChange(() => reloadRef.current())
  }, [locked])

  const onUnlocked = useCallback((store) => {
    setLocked(null)
    finishBoot(store)
  }, [finishBoot])

  const useBrowser = () => {
    setNotesPlace('browser')
    reload()
  }

  let content
  if (bootError) {
    content = <p role="alert" className="rb-boot">{bootError}</p>
  } else if (locked) {
    content = <UnlockScreen handle={locked} onUnlocked={onUnlocked} />
  } else if (signedOut) {
    content = (
      <ServerSignIn
        store={signedOut}
        onSignedIn={() => {
          setSignedOut(null)
          finishBoot(signedOut)
        }}
        onUseBrowser={useBrowser}
      />
    )
  } else if (!boot) {
    content = <p role="status" className="rb-boot">Opening your vault…</p>
  } else {
    content = (
      <>
        {boot.store.kind === 'memory' ? (
          <p role="alert" className="rb-banner">
            Not saved: storage unavailable in this browser. Notes will be lost when you close the tab.
          </p>
        ) : null}
        <Shell store={boot.store} storageKind={boot.store.kind} initialLockMode={boot.lockMode} reload={reload} />
      </>
    )
  }

  return (
    <div className="rb-app">
      {content}
      <FeedbackToast />
    </div>
  )
}
