/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import BackupDialog from './BackupDialog.jsx'
import { backupFileName, buildBackupPayload } from './vaultBackup.js'
import { decryptBackup, encryptBackup, MAX_BACKUP_BYTES } from './backupFile.js'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'

configure({ asyncUtilTimeout: 5000 })

const PASS = 'correct horse battery'
const ITER = 100000

async function setupVault() {
  const store = createMemoryStore()
  const vault = await store.createVault({ name: 'acme', kind: 'engagement' })
  const notes = [
    createNote({ vaultId: vault.id, path: 'A.md', body: '# A' }),
    createNote({ vaultId: vault.id, path: 'B.md', body: '# B' }),
  ]
  for (const n of notes) await store.putNote(n)
  return { store, vault, notes }
}

function backupFileOf(text) {
  return new File([text], 'x.rootbook', { type: 'application/json' })
}

function fill(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

afterEach(cleanup)

describe('BackupDialog, backup mode', () => {
  const open = async (extra = {}) => {
    const ctx = await setupVault()
    const props = { onClose: vi.fn(), onRestored: vi.fn(), download: vi.fn(), iterations: ITER, ...extra }
    render(<BackupDialog mode="backup" vault={ctx.vault} store={ctx.store} {...props} />)
    return { ...ctx, ...props }
  }

  it('shows the warning and two password fields', async () => {
    await open()
    expect(screen.getByRole('dialog', { name: 'Back up vault' })).toBeTruthy()
    expect(screen.getByText('If you lose this passphrase, nobody can open this backup. Rootbook cannot recover it.')).toBeTruthy()
    expect(screen.getByLabelText('Passphrase').type).toBe('password')
    expect(screen.getByLabelText('Repeat passphrase').type).toBe('password')
  })

  it('rejects a short passphrase and a mismatch without downloading', async () => {
    const { download } = await open()
    fill('Passphrase', 'short')
    fill('Repeat passphrase', 'short')
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    expect((await screen.findByRole('alert')).textContent).toBe('Use at least 12 characters.')
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS + 'x')
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Passphrases do not match.'))
    expect(download).not.toHaveBeenCalled()
  })

  it('downloads an encrypted file of the notes and reports the count', async () => {
    const { download } = await open()
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS)
    const form = screen.getByLabelText('Passphrase').closest('form')
    fireEvent.submit(form)
    expect(screen.getByRole('button', { name: 'Encrypting…' }).disabled).toBe(true)
    expect(await screen.findByText('Backed up 2 notes.')).toBeTruthy()
    expect(download).toHaveBeenCalledTimes(1)
    const [name, text] = download.mock.calls[0]
    expect(name).toBe(backupFileName())
    const payload = await decryptBackup(text, PASS)
    expect(payload.notes.map((n) => n.path).sort()).toEqual(['A.md', 'B.md'])
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
  })

  it('reads the notes from the store at submit time', async () => {
    const { download, store, vault } = await open()
    await store.putNote(createNote({ vaultId: vault.id, path: 'Late.md', body: 'late' }))
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS)
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    expect(await screen.findByText('Backed up 3 notes.')).toBeTruthy()
    const payload = await decryptBackup(download.mock.calls[0][1], PASS)
    expect(payload.notes.map((n) => n.path)).toContain('Late.md')
  })

  it('shows an error and downloads nothing when the notes cannot be read', async () => {
    const { download, store } = await open()
    store.listNotes = async () => {
      throw new Error('boom')
    }
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS)
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    expect((await screen.findByRole('alert')).textContent).toBe("Could not read the vault's notes.")
    expect(download).not.toHaveBeenCalled()
  })

  it('refuses to download a file over the size limit', async () => {
    const { download } = await open({ maxBytes: 50 })
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS)
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    expect((await screen.findByRole('alert')).textContent).toBe('This vault is too large to back up as one file (over 250 MB).')
    expect(download).not.toHaveBeenCalled()
  })

  it('describes the passphrase field with the hint and the warning', async () => {
    await open()
    const field = screen.getByLabelText('Passphrase')
    expect(screen.getByText('Use four or more random words. Longer is stronger.')).toBeTruthy()
    expect(field).toHaveProperty('type', 'password')
    const ids = field.getAttribute('aria-describedby').split(' ')
    const texts = ids.map((id) => document.getElementById(id).textContent)
    expect(texts).toContain('Use four or more random words. Longer is stronger.')
    expect(texts).toContain('If you lose this passphrase, nobody can open this backup. Rootbook cannot recover it.')
  })

  it('says "1 note" for a single note', async () => {
    const ctx = await setupVault()
    await ctx.store.deleteNote(ctx.notes[1].id)
    render(<BackupDialog mode="backup" vault={ctx.vault} store={ctx.store} onClose={vi.fn()} onRestored={vi.fn()} download={vi.fn()} iterations={ITER} />)
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS)
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    expect(await screen.findByText('Backed up 1 note.')).toBeTruthy()
  })

  it('says how many damaged notes the backup left out', async () => {
    const ctx = await setupVault()
    const store = { ...ctx.store, damagedCount: (vaultId) => (vaultId === ctx.vault.id ? 1 : 3) }
    render(<BackupDialog mode="backup" vault={ctx.vault} store={store} onClose={vi.fn()} onRestored={vi.fn()} download={vi.fn()} iterations={ITER} />)
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS)
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    expect(await screen.findByText('Backed up 2 notes. 1 note could not be decrypted and was left out.')).toBeTruthy()
  })
})

describe('BackupDialog, restore mode', () => {
  const open = async () => {
    const ctx = await setupVault()
    const onClose = vi.fn()
    const onRestored = vi.fn()
    render(<BackupDialog mode="restore" vault={ctx.vault} store={ctx.store} onClose={onClose} onRestored={onRestored} />)
    return { ...ctx, onClose, onRestored }
  }
  const choose = (file) => fireEvent.change(screen.getByLabelText('Backup file'), { target: { files: [file] } })
  const submit = () => fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))

  it('has a file input and a passphrase field', async () => {
    await open()
    expect(screen.getByRole('dialog', { name: 'Restore backup' })).toBeTruthy()
    expect(screen.getByLabelText('Backup file').getAttribute('accept')).toBe('.rootbook,application/json')
    expect(screen.getByLabelText('Passphrase').type).toBe('password')
  })

  it('restores a valid file as a new vault', async () => {
    const { store, vault, notes, onRestored } = await open()
    const text = await encryptBackup(buildBackupPayload(vault, notes), PASS, { iterations: ITER })
    choose(backupFileOf(text))
    fill('Passphrase', PASS)
    submit()
    await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1))
    const vaults = await store.listVaults()
    expect(vaults).toHaveLength(2)
    expect(onRestored).toHaveBeenCalledWith(vaults.find((v) => v.id !== vault.id).id)
    expect(await screen.findByText('Restored 2 notes.')).toBeTruthy()
  })

  it('reports skipped notes', async () => {
    const { vault, notes, onRestored } = await open()
    const payload = buildBackupPayload(vault, notes)
    payload.notes = [...payload.notes, ...[1, 2, 3, 4].map(() => ({ path: 5, body: 5 }))]
    const text = await encryptBackup(payload, PASS, { iterations: ITER })
    choose(backupFileOf(text))
    fill('Passphrase', PASS)
    submit()
    expect(await screen.findByText('Restored 2 notes. Skipped 4.')).toBeTruthy()
    expect(onRestored).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
  })

  it('shows the wrong-passphrase error', async () => {
    const { vault, notes, onRestored } = await open()
    const text = await encryptBackup(buildBackupPayload(vault, notes), PASS, { iterations: ITER })
    choose(backupFileOf(text))
    fill('Passphrase', 'not the passphrase')
    submit()
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong passphrase, or the file is damaged.')
    expect(onRestored).not.toHaveBeenCalled()
  })

  it('keeps the passphrase after a failed restore, so it can be fixed or reused', async () => {
    const { vault, notes } = await open()
    choose(backupFileOf('not a backup'))
    fill('Passphrase', PASS)
    submit()
    await screen.findByRole('alert')
    expect(screen.getByLabelText('Passphrase').value).toBe(PASS)
    const text = await encryptBackup(buildBackupPayload(vault, notes), PASS, { iterations: ITER })
    choose(backupFileOf(text))
    fill('Passphrase', PASS + 'x')
    submit()
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong passphrase, or the file is damaged.')
    expect(screen.getByLabelText('Passphrase').value).toBe(PASS + 'x')
  })

  it('shows the not-a-backup error', async () => {
    await open()
    choose(backupFileOf('hello'))
    fill('Passphrase', PASS)
    submit()
    expect((await screen.findByRole('alert')).textContent).toBe('This is not a Rootbook backup.')
  })

  it('rejects an oversize file without reading it', async () => {
    await open()
    const file = backupFileOf('x')
    Object.defineProperty(file, 'size', { value: MAX_BACKUP_BYTES + 1 })
    const read = vi.spyOn(file, 'text')
    choose(file)
    fill('Passphrase', PASS)
    submit()
    expect((await screen.findByRole('alert')).textContent).toBe('This file is too large to restore (over 250 MB).')
    expect(read).not.toHaveBeenCalled()
  })
})

describe('BackupDialog, restore size seam', () => {
  it('uses maxBytes for the restore size check', async () => {
    const ctx = await setupVault()
    render(<BackupDialog mode="restore" vault={ctx.vault} store={ctx.store} onClose={vi.fn()} onRestored={vi.fn()} maxBytes={10} />)
    fireEvent.change(screen.getByLabelText('Backup file'), { target: { files: [backupFileOf('x'.repeat(11))] } })
    fill('Passphrase', PASS)
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    expect((await screen.findByRole('alert')).textContent).toBe('This file is too large to restore (over 250 MB).')
  })
})

describe('BackupDialog, closing mid-way', () => {
  it('does not download when closed while encrypting', async () => {
    const ctx = await setupVault()
    const download = vi.fn()
    const { unmount } = render(<BackupDialog mode="backup" vault={ctx.vault} store={ctx.store} onClose={vi.fn()} onRestored={vi.fn()} download={download} iterations={ITER} />)
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS)
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    unmount()
    await new Promise((r) => setTimeout(r, 200))
    expect(download).not.toHaveBeenCalled()
  })

  it('creates no vault and does not call onRestored when closed while decrypting', async () => {
    const ctx = await setupVault()
    const onRestored = vi.fn()
    const text = await encryptBackup(buildBackupPayload(ctx.vault, ctx.notes), PASS, { iterations: ITER })
    const { unmount } = render(<BackupDialog mode="restore" vault={ctx.vault} store={ctx.store} onClose={vi.fn()} onRestored={onRestored} />)
    fireEvent.change(screen.getByLabelText('Backup file'), { target: { files: [backupFileOf(text)] } })
    fill('Passphrase', PASS)
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    unmount()
    await new Promise((r) => setTimeout(r, 200))
    expect(await ctx.store.listVaults()).toHaveLength(1)
    expect(onRestored).not.toHaveBeenCalled()
  })

  it('calls onClose from the Close button on the done screen', async () => {
    const ctx = await setupVault()
    const onClose = vi.fn()
    render(<BackupDialog mode="backup" vault={ctx.vault} store={ctx.store} onClose={onClose} onRestored={vi.fn()} download={vi.fn()} iterations={ITER} />)
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS)
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('BackupDialog, focus and closing', () => {
  it('closes on Escape and the Close button, moves focus in and returns it', async () => {
    const ctx = await setupVault()
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const onClose = vi.fn()
    const { unmount } = render(<BackupDialog mode="backup" vault={ctx.vault} store={ctx.store} onClose={onClose} onRestored={vi.fn()} />)
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    unmount()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('reopens with empty fields after an error', async () => {
    const ctx = await setupVault()
    const props = { vault: ctx.vault, store: ctx.store, onClose: vi.fn(), onRestored: vi.fn(), download: vi.fn(), iterations: ITER }
    const first = render(<BackupDialog mode="backup" {...props} />)
    fill('Passphrase', 'short')
    fill('Repeat passphrase', 'short')
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    await screen.findByRole('alert')
    first.unmount()
    render(<BackupDialog mode="backup" {...props} />)
    expect(screen.getByLabelText('Passphrase').value).toBe('')
    expect(screen.getByLabelText('Repeat passphrase').value).toBe('')
  })
})

describe('BackupDialog, export mode', () => {
  const open = async (extra = {}, storeFor = (s) => s) => {
    const ctx = await setupVault()
    const props = { onClose: vi.fn(), onRestored: vi.fn(), download: vi.fn(), ...extra }
    render(<BackupDialog mode="export" vault={ctx.vault} store={storeFor(ctx.store, ctx.vault)} {...props} />)
    return { ...ctx, ...props }
  }

  it('says the file is not encrypted and asks for no passphrase', async () => {
    await open()
    expect(screen.getByRole('dialog', { name: 'Export as Markdown' })).toBeTruthy()
    expect(screen.getByText('This file is not encrypted. Anyone who gets it can read every note and see every image in this vault.')).toBeTruthy()
    expect(screen.queryByLabelText('Passphrase')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Download Markdown' }))
  })

  it('downloads a dated zip holding every note and says how many', async () => {
    const { download } = await open()
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }))
    expect(await screen.findByText('Exported 2 notes.')).toBeTruthy()
    expect(download).toHaveBeenCalledTimes(1)
    const [name, bytes, type] = download.mock.calls[0]
    const now = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    expect(name).toBe(`Rootbook export ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`)
    expect(type).toBe('application/zip')
    expect(bytes).toBeInstanceOf(Uint8Array)
    const asText = new TextDecoder().decode(bytes)
    expect(asText).toContain('/A.md')
    expect(asText).toContain('# B')
  })

  it('says how many damaged notes the export left out', async () => {
    await open({}, (store, vault) => ({ ...store, damagedCount: (id) => (id === vault.id ? 2 : 0) }))
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }))
    expect(await screen.findByText('Exported 2 notes. 2 notes could not be decrypted and were left out.')).toBeTruthy()
  })

  it('shows an error and downloads nothing when the notes cannot be read', async () => {
    const { download } = await open({}, (store) => ({ ...store, listNotes: async () => { throw new Error('boom') } }))
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }))
    expect((await screen.findByRole('alert')).textContent).toBe("Could not read the vault's notes.")
    expect(download).not.toHaveBeenCalled()
  })
})

describe('BackupDialog, unsaved edits', () => {
  it('saves pending edits before exporting', async () => {
    const ctx = await setupVault()
    const order = []
    const beforeChange = vi.fn(async () => { order.push('saved'); return true })
    const download = vi.fn(() => order.push('download'))
    render(<BackupDialog mode="export" vault={ctx.vault} store={ctx.store} onClose={vi.fn()} onRestored={vi.fn()} download={download} beforeChange={beforeChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }))
    expect(await screen.findByText('Exported 2 notes.')).toBeTruthy()
    expect(order).toEqual(['saved', 'download'])
  })

  it('does not export while an edit would not save', async () => {
    const ctx = await setupVault()
    const download = vi.fn()
    render(<BackupDialog mode="export" vault={ctx.vault} store={ctx.store} onClose={vi.fn()} onRestored={vi.fn()} download={download} beforeChange={async () => false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save your changes, so Rootbook did not export the vault. Try again.')
    expect(download).not.toHaveBeenCalled()
  })

  it('names the notes that would not save when a backup is stopped', async () => {
    const ctx = await setupVault()
    const download = vi.fn()
    render(<BackupDialog mode="backup" vault={ctx.vault} store={ctx.store} onClose={vi.fn()} onRestored={vi.fn()} download={download} iterations={ITER} beforeChange={async () => ({ unsaved: ['F-03'] })} />)
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS)
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save “F-03”, so Rootbook did not back up the vault. Try again.')
    expect(download).not.toHaveBeenCalled()
  })
})
