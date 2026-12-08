import React, { useEffect, useRef, useState } from 'react'
import Shell from './shell/Shell.jsx'
import FeedbackToast from './components/FeedbackToast'
import { openVaultStore } from './vault/indexedDbStore.js'
import { migrateLabNotes } from './vault/migrateLabNotes.js'
import { createNote } from './vault/note.js'
import { readWorkspaceCases } from './utils/labWorkspace'
import { showFeedback } from './utils/feedback'

const WELCOME_BODY = `# Welcome to Rootbook

Rootbook is a workbook for security notes. Three things to know:

- **Your notes stay in this browser.** They are stored on this device and are never sent anywhere. Clearing site data removes them.
- **The Library holds every tool.** Open the Tools, Flow Map, guides and skills from the Library list in the left pane.
- **Lab Notes cases were imported.** Any saved Lab Notes case files now live in the vault named "Lab Notes (imported)". The originals are left untouched.
`

async function bootVault(openStore, readCases) {
  const store = await openStore()
  let migrated = 0
  let migrationError = null
  try {
    const result = await migrateLabNotes(store, readCases)
    migrated = result.migrated
  } catch (err) {
    // The migration is idempotent, so a failure here is safe to retry on the next load.
    migrationError = err
  }

  const vaults = await store.listVaults()
  if (vaults.length === 0) {
    const vault = await store.createVault({ name: 'My vault', kind: 'personal' })
    await store.putNote(createNote({ vaultId: vault.id, path: 'Welcome.md', body: WELCOME_BODY }))
  }

  return { store, migrated, migrationError }
}

export default function App({ openStore = openVaultStore, readCases = readWorkspaceCases }) {
  const [boot, setBoot] = useState(null)
  const [bootError, setBootError] = useState(null)
  const startedRef = useRef(false)

  useEffect(() => {
    // StrictMode runs effects twice; boot only once so we never create two vaults.
    if (startedRef.current) return
    startedRef.current = true

    bootVault(openStore, readCases).then(
      (result) => {
        setBoot(result)
        if (result.migrationError) {
          showFeedback(
            `Could not import Lab Notes: ${result.migrationError.message || 'unknown error'}`,
            'error'
          )
        } else if (result.migrated > 0) {
          showFeedback(`Imported ${result.migrated} Lab Notes case files`)
        }
      },
      (err) => setBootError(err?.message || 'Could not open your vault.')
    )
  }, [openStore, readCases])

  let content
  if (bootError) {
    content = <p role="alert" className="rb-boot">{bootError}</p>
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
        <Shell store={boot.store} storageKind={boot.store.kind} />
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
