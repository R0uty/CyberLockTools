import React, { useEffect, useRef, useState } from 'react'
import Shell from './shell/Shell.jsx'
import FeedbackToast from './components/FeedbackToast'
import { openVaultStore } from './vault/indexedDbStore.js'
import { LAB_NOTES_VAULT_ID, migrateLabNotes } from './vault/migrateLabNotes.js'
import { createNote } from './vault/note.js'
import { readWorkspaceCases } from './utils/labWorkspace'
import { showFeedback } from './utils/feedback'

const WELCOME_INTRO = `# Welcome to Rootbook

Rootbook is a workbook for security notes. A few things to know:

- **Your notes stay in this browser.** They are stored on this device and are never sent anywhere. Clearing site data removes them.
- **The Library holds every tool.** Open the Tools, Flow Map, guides and skills from the Library list in the left pane.
`

const WELCOME_IMPORT = `- **Your Lab Notes cases were imported into "Lab Notes (imported)".** Switch between it and this vault with the vault list in the left pane. The originals are left untouched.
`

function welcomeBody(includeImport) {
  return includeImport ? WELCOME_INTRO + WELCOME_IMPORT : WELCOME_INTRO
}

async function bootVault(openStore, readCases) {
  const store = await openStore()

  // The Lab Notes import vault is not the user's own: every user gets a personal vault to start in.
  // Create it before migrating so it sorts first and a new user opens on Welcome.
  // (On a createdAt tie, a random UUID id still sorts before LAB_NOTES_VAULT_ID.)
  const before = await store.listVaults()
  const myVault = before.some((v) => v.id !== LAB_NOTES_VAULT_ID)
    ? null
    : await store.createVault({ name: 'My vault', kind: 'personal' })

  let migrated = 0
  let migrationError = null
  try {
    const result = await migrateLabNotes(store, readCases)
    migrated = result.migrated
  } catch (err) {
    // The migration is idempotent, so a failure here is safe to retry on the next load.
    migrationError = err
  }

  if (myVault) {
    const hasImport = (await store.listVaults()).some((v) => v.id === LAB_NOTES_VAULT_ID)
    const body = welcomeBody(migrated > 0 || hasImport)
    await store.putNote(createNote({ vaultId: myVault.id, path: 'Welcome.md', body }))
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
