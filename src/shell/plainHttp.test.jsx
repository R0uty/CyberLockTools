/* @vitest-environment jsdom */
// Over plain HTTP, browsers leave out crypto.subtle and crypto.randomUUID.
import React from 'react'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Shell from './Shell.jsx'
import BackupDialog from '../backup/BackupDialog.jsx'
import { buildCommands } from './palette.js'
import { readBackupRecord } from '../backup/reminder.js'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { canEncrypt, newId } from '../utils/browserCrypto.js'

configure({ asyncUtilTimeout: 5000 })

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const real = globalThis.crypto

beforeEach(() => vi.stubGlobal('crypto', { getRandomValues: (array) => real.getRandomValues(array) }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('over plain HTTP', () => {
  it('still makes unique ids', () => {
    expect(canEncrypt()).toBe(false)
    const ids = Array.from({ length: 500 }, newId)
    expect(ids.every((id) => V4.test(id))).toBe(true)
    expect(new Set(ids).size).toBe(500)
  })

  it('offers a Markdown export wherever it would offer a backup, and says why', async () => {
    const store = createMemoryStore()
    store.lockInfo = async () => null
    const vault = await store.createVault({ name: 'acme', kind: 'engagement' })
    const old = '2020-01-01T00:00:00.000Z'
    await store.putNote({ ...createNote({ vaultId: vault.id, path: 'Plan.md', body: 'a' }), createdAt: old })
    await store.putNote(createNote({ vaultId: vault.id, path: 'Two.md', body: 'b' }))
    render(<Shell store={store} storageKind="indexeddb" />)
    await screen.findByText(/which may clear them\. .*need HTTPS, so they are off at this address/)
    for (const name of ['Back up vault', 'Restore backup', 'Lock notes…', 'Back up now']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    fireEvent.click(await screen.findByRole('button', { name: 'Export now' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Download Markdown' })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Rename or delete vault' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export first' }))
    await screen.findByRole('button', { name: 'Download Markdown' })
    const labels = buildCommands({ notes: [], hasVault: true, canLock: false }).map((command) => command.label)
    expect(labels).toContain('Export as Markdown')
    expect(labels).not.toContain('Back up vault')
    expect(labels).not.toContain('Restore backup')
  })

  it('counts an export as the backup, so the reminder goes away', async () => {
    const store = createMemoryStore()
    const vault = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: vault.id, path: 'Plan.md', body: 'a' }))
    render(<BackupDialog mode="export" vault={vault} store={store} onClose={() => {}} onRestored={() => {}} download={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }))
    await screen.findByText(/^Exported 1 note/)
    await waitFor(async () => expect((await readBackupRecord(store, vault.id)).at).toBeTruthy())
  })

  it('does not tell browsers to load the app itself over HTTPS', () => {
    expect(readFileSync('index.html', 'utf8')).not.toContain('upgrade-insecure-requests')
  })
})
