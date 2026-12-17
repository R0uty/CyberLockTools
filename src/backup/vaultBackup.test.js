import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import {
  backupFileName,
  buildBackupPayload,
  restoreBackup,
  restoredVaultName,
} from './vaultBackup.js'

const vault = { id: 'v1', name: 'Acme', kind: 'engagement', createdAt: '2026-01-01T00:00:00.000Z' }
const notes = [
  { id: 'n1', vaultId: 'v1', path: 'a.md', body: 'one', createdAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-03T00:00:00.000Z' },
  { id: 'n2', vaultId: 'v1', path: 'dir/b.md', body: 'two', createdAt: '2026-02-02T00:00:00.000Z', updatedAt: '2026-02-03T00:00:00.000Z' },
]

describe('buildBackupPayload', () => {
  it('keeps note content and order and drops ids', () => {
    const p = buildBackupPayload(vault, notes)
    expect(p.vault).toEqual({ name: 'Acme', kind: 'engagement', createdAt: vault.createdAt })
    expect(p.notes).toEqual([
      { path: 'a.md', body: 'one', createdAt: notes[0].createdAt, updatedAt: notes[0].updatedAt },
      { path: 'dir/b.md', body: 'two', createdAt: notes[1].createdAt, updatedAt: notes[1].updatedAt },
    ])
    expect(typeof p.exportedAt).toBe('string')
    const json = JSON.stringify(p)
    expect(json).not.toContain('"id"')
    expect(json).not.toContain('vaultId')
  })
})

describe('backupFileName', () => {
  it('uses only the local date, never a vault name', () => {
    expect(backupFileName(new Date(2026, 11, 17))).toBe('Rootbook backup 2026-12-17.rootbook')
    expect(backupFileName(new Date(2026, 0, 5))).toBe('Rootbook backup 2026-01-05.rootbook')
  })
})

describe('restoredVaultName', () => {
  it('picks a free name', () => {
    expect(restoredVaultName('Acme', [])).toBe('Acme')
    expect(restoredVaultName('Acme', ['Acme'])).toBe('Acme (restored)')
    expect(restoredVaultName('Acme', ['Acme', 'Acme (restored)'])).toBe('Acme (restored 2)')
    expect(restoredVaultName('Acme', ['Acme', 'Acme (restored)', 'Acme (restored 2)'])).toBe('Acme (restored 3)')
  })
  it('falls back for a blank or missing name', () => {
    expect(restoredVaultName('', [])).toBe('Restored vault')
    expect(restoredVaultName('   ', [])).toBe('Restored vault')
    expect(restoredVaultName(undefined, [])).toBe('Restored vault')
  })
})

describe('restoreBackup', () => {
  it('restores into a new vault without touching existing data', async () => {
    const store = createMemoryStore()
    const existing = await store.createVault({ name: 'Acme', kind: 'engagement' })
    const keep = await store.putNote(createNote({ vaultId: existing.id, path: 'keep.md', body: 'k' }))
    const payload = buildBackupPayload(vault, notes)

    const res = await restoreBackup(store, payload)
    expect(res.vault.name).toBe('Acme (restored)')
    expect(res.vault.kind).toBe('engagement')
    expect(res.vault.id).not.toBe(existing.id)
    expect(res.restored).toBe(2)
    expect(res.skipped).toBe(0)
    const restored = await store.listNotes(res.vault.id)
    expect(restored.map((n) => [n.path, n.body])).toEqual([['a.md', 'one'], ['dir/b.md', 'two']])
    expect(restored.every((n) => !['n1', 'n2'].includes(n.id))).toBe(true)
    expect(restored[0].createdAt).toBe(notes[0].createdAt)
    expect(await store.listNotes(existing.id)).toEqual([keep])

    const again = await restoreBackup(store, payload)
    expect(again.vault.name).toBe('Acme (restored 2)')
  })

  it('survives a hostile payload', async () => {
    const store = createMemoryStore()
    const res = await restoreBackup(store, {
      vault: { name: 'X', kind: 'secret' },
      notes: [
        { path: '../x', body: 'a' },
        { path: 'ok', body: 5 },
        { path: 'A.md', body: '1' },
        { path: 'A', body: '2' },
        null,
        { path: 'good', body: 'g' },
      ],
    })
    expect(res.vault.kind).toBe('personal')
    expect(res.restored).toBe(2)
    expect(res.skipped).toBe(4)
    const stored = await store.listNotes(res.vault.id)
    expect(stored.map((n) => [n.path, n.body])).toEqual([['A.md', '1'], ['good.md', 'g']])
  })

  it('handles missing or malformed containers', async () => {
    const store = createMemoryStore()
    const a = await restoreBackup(store, { vault: { name: 'V' }, notes: 'nope' })
    expect(a.restored).toBe(0)
    expect(a.skipped).toBe(0)
    expect(await store.listNotes(a.vault.id)).toEqual([])
    const b = await restoreBackup(store, { vault: 'str' })
    expect(b.vault.name).toBe('Restored vault')
    const c = await restoreBackup(store, null)
    expect(c.restored).toBe(0)
  })

  it('uses the restore time for an invalid createdAt and keeps a valid one', async () => {
    const store = createMemoryStore()
    const res = await restoreBackup(store, {
      vault: { name: 'V', kind: 'ctf' },
      notes: [
        { path: 'bad', body: '', createdAt: 'not a date' },
        { path: 'good', body: '', createdAt: '2025-05-05T05:05:05.000Z' },
      ],
    })
    const byPath = Object.fromEntries((await store.listNotes(res.vault.id)).map((n) => [n.path, n]))
    expect(byPath['bad.md'].createdAt).not.toBe('not a date')
    expect(Number.isNaN(Date.parse(byPath['bad.md'].createdAt))).toBe(false)
    expect(byPath['good.md'].createdAt).toBe('2025-05-05T05:05:05.000Z')
  })
})

describe('restoreBackup, store failures', () => {
  it('counts a note as skipped when putNote rejects for another reason', async () => {
    const store = createMemoryStore()
    const realPut = store.putNote.bind(store)
    store.putNote = async (note) => {
      if (note.path === 'bad.md') throw new Error('disk full')
      return realPut(note)
    }
    const res = await restoreBackup(store, {
      vault: { name: 'V' },
      notes: [{ path: 'bad', body: '1' }, { path: 'good', body: '2' }],
    })
    expect(res.restored).toBe(1)
    expect(res.skipped).toBe(1)
  })

  it('rejects when createVault rejects', async () => {
    const store = createMemoryStore()
    store.createVault = async () => {
      throw new Error('no space')
    }
    await expect(restoreBackup(store, { vault: { name: 'V' }, notes: [] })).rejects.toThrow('no space')
  })
})
