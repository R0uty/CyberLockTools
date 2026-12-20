import { afterEach, describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { createIndexedDbStore, openVaultStore } from './indexedDbStore.js'
import { createMemoryStore } from './store.js'
import { createNote } from './note.js'
import { LAB_NOTES_VAULT_ID, MIGRATION_KEY } from './migrateLabNotes.js'
import { LAB_WORKSPACE_STORAGE_KEY, readWorkspaceCases } from '../utils/labWorkspace.js'
import {
  changePassphrase,
  disableLock,
  findDamaged,
  importRemainingLabNotes,
  newRecoveryKey,
  prepareLock,
  removeDamaged,
  setAutoLock,
} from './lockLifecycle.js'

const PW = 'correct horse battery staple'
const PW2 = 'another long passphrase here'
const IT = { iterations: 1000 }
const noCases = () => []

async function code(promise) {
  try {
    await promise
  } catch (err) {
    return err.code ?? err.name
  }
  return null
}

function rawAll(db, name) {
  return new Promise((resolve, reject) => {
    const req = db.transaction(name, 'readonly').objectStore(name).getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function rawMeta(db, key) {
  return new Promise((resolve, reject) => {
    const req = db.transaction('meta', 'readonly').objectStore('meta').get(key)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

// Two vaults, three notes, in a plain store.
async function seeded() {
  const factory = new IDBFactory()
  const dbName = `l-${crypto.randomUUID()}`
  const store = await createIndexedDbStore({ dbName, indexedDB: factory })
  const v1 = await store.createVault({ name: 'Secret vault', kind: 'personal' })
  const v2 = await store.createVault({ name: 'Client vault', kind: 'engagement' })
  await store.putNote(createNote({ vaultId: v1.id, path: 'alpha.md', body: 'alpha body text' }))
  await store.putNote(createNote({ vaultId: v1.id, path: 'Dir/beta.md', body: 'beta body text' }))
  await store.putNote(createNote({ vaultId: v2.id, path: 'gamma.md', body: 'gamma body text' }))
  return { factory, dbName, store }
}

async function snapshot(store) {
  const vaults = await store.listVaults()
  const notes = []
  for (const v of vaults) notes.push(...(await store.listNotes(v.id)))
  return {
    vaults,
    notes: notes.map(({ id, vaultId, path, body, createdAt, rev }) => ({ id, vaultId, path, body, createdAt, rev })),
  }
}

async function lockedStore() {
  const ctx = await seeded()
  const before = await snapshot(ctx.store)
  const prepared = await prepareLock(ctx.store, PW, { ...IT, readCases: noCases })
  await prepared.commit()
  const handle = await openVaultStore({ dbName: ctx.dbName, indexedDB: ctx.factory })
  const store = await handle.unlock(PW, 'passphrase')
  return { ...ctx, before, store, recoveryKey: prepared.recoveryKey }
}

// Flips the end of a sealed record's blob so it no longer opens.
function damage(db, name, rec) {
  return new Promise((resolve) => {
    const tx = db.transaction(name, 'readwrite')
    tx.objectStore(name).put({ ...rec, blob: rec.blob.slice(0, -4) + (rec.blob.endsWith('AAAA') ? 'BBBB' : 'AAAA') })
    tx.oncomplete = resolve
  })
}

const reopen = ({ dbName, factory }) => openVaultStore({ dbName, indexedDB: factory })

describe('prepareLock / commit', () => {
  it('turns the lock on, keeping every vault and note and leaving no plain text', async () => {
    const { factory, dbName, store } = await seeded()
    const before = await snapshot(store)
    const prepared = await prepareLock(store, PW, { ...IT, readCases: noCases })
    expect(typeof prepared.recoveryKey).toBe('string')
    // Nothing changes before commit.
    expect((await reopen({ dbName, factory })).kind).toBe('indexeddb')
    await prepared.commit()

    const handle = await reopen({ dbName, factory })
    expect(handle.locked).toBe(true)
    const unlocked = await handle.unlock(PW, 'passphrase')
    expect(await snapshot(unlocked)).toEqual(before)

    const raw = JSON.stringify([...(await rawAll(store._db, 'vaults')), ...(await rawAll(store._db, 'notes'))])
    for (const word of ['Secret vault', 'Client vault', 'alpha', 'beta', 'gamma', 'Dir/', '.md', 'engagement']) {
      expect(raw).not.toContain(word)
    }
    for (const n of await rawAll(store._db, 'notes')) {
      expect(n.path).toBeUndefined()
      expect(n.body).toBeUndefined()
    }
  })

  it('leaves everything plain when the transaction fails part way', async () => {
    const { factory, dbName, store } = await seeded()
    const before = await snapshot(store)
    const prepared = await prepareLock(store, PW, { ...IT, readCases: noCases })
    expect(await code(prepared.commit({ failAt: 2 }))).toBe('COMMIT_FAILED')

    const again = await reopen({ dbName, factory })
    expect(again.kind).toBe('indexeddb')
    expect(again.encrypted).toBe(false)
    expect(await snapshot(again)).toEqual(before)
    expect(await rawMeta(store._db, 'lock')).toBeUndefined()
  })

  it('rejects ALREADY_LOCKED on an encrypted store and WEAK_PASSPHRASE on a short one', async () => {
    const { store } = await lockedStore()
    expect(await code(prepareLock(store, PW, IT))).toBe('ALREADY_LOCKED')
    const plain = (await seeded()).store
    expect(await code(prepareLock(plain, 'short', IT))).toBe('WEAK_PASSPHRASE')
  })

  it('aborts with ALREADY_LOCKED when another tab turned the lock on first', async () => {
    const { factory, dbName, store } = await seeded()
    const other = await createIndexedDbStore({ dbName, indexedDB: factory })
    const first = await prepareLock(store, PW, { ...IT, readCases: noCases })
    const second = await prepareLock(other, PW2, { ...IT, readCases: noCases })
    await first.commit()
    expect(await code(second.commit())).toBe('ALREADY_LOCKED')
    const unlocked = await (await reopen({ dbName, factory })).unlock(PW, 'passphrase')
    expect((await unlocked.listVaults()).length).toBe(2)
  })

  it('rejects DATA_CHANGED and keeps an edit saved between the read and the write', async () => {
    const { factory, dbName, store } = await seeded()
    const other = await createIndexedDbStore({ dbName, indexedDB: factory })
    const [vault] = await store.listVaults()
    const [note] = await store.listNotes(vault.id)
    const prepared = await prepareLock(store, PW, { ...IT, readCases: noCases })
    const beforeWrite = () => other.putNote({ ...note, body: 'edited meanwhile' })
    expect(await code(prepared.commit({ beforeWrite }))).toBe('DATA_CHANGED')
    const again = await reopen({ dbName, factory })
    expect(again.encrypted).toBe(false)
    expect((await again.getNote(note.id)).body).toBe('edited meanwhile')
    expect(await rawMeta(store._db, 'lock')).toBeUndefined()
  })

  it('imports a Lab Notes case not yet in the vault and clears the old cases', async () => {
    const data = new Map()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => data.set(k, String(v)),
        removeItem: (k) => data.delete(k),
      },
    })
    data.set(LAB_WORKSPACE_STORAGE_KEY, JSON.stringify([{ id: 'late', title: 'Late case', notes: 'found it', snapshot: {} }]))
    expect(readWorkspaceCases()).toHaveLength(1)

    const { factory, dbName, store } = await seeded()
    const prepared = await prepareLock(store, PW, IT)
    await prepared.commit()

    expect(readWorkspaceCases()).toEqual([])
    expect(data.has(LAB_WORKSPACE_STORAGE_KEY)).toBe(false)
    const unlocked = await (await reopen({ dbName, factory })).unlock(PW, 'passphrase')
    const note = await unlocked.getNote('case:late')
    expect(note.vaultId).toBe(LAB_NOTES_VAULT_ID)
    expect(note.path).toBe('Cases/Late case.md')
    expect(note.body).toContain('found it')
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('disableLock', () => {
  it('rejects a wrong passphrase and changes nothing', async () => {
    const ctx = await lockedStore()
    expect(await code(disableLock(ctx.store, 'wrong passphrase!!'))).toBe('WRONG_PASSPHRASE')
    const handle = await reopen(ctx)
    expect(handle.locked).toBe(true)
    expect(await snapshot(await handle.unlock(PW, 'passphrase'))).toEqual(ctx.before)
  })

  it('turns the lock off, reopening plain with identical data', async () => {
    const ctx = await lockedStore()
    await disableLock(ctx.store, PW)
    const handle = await reopen(ctx)
    expect(handle.kind).toBe('indexeddb')
    expect(handle.encrypted).toBe(false)
    expect(await snapshot(handle)).toEqual(ctx.before)
    expect(await rawMeta(ctx.store._db, 'lock')).toBeUndefined()
  })

  it('stays locked and intact when the transaction fails part way', async () => {
    const ctx = await lockedStore()
    expect(await code(disableLock(ctx.store, PW, { failAt: 1 }))).toBe('COMMIT_FAILED')
    const handle = await reopen(ctx)
    expect(handle.locked).toBe(true)
    expect(await snapshot(await handle.unlock(PW, 'passphrase'))).toEqual(ctx.before)
  })

  it('rejects DATA_CHANGED and keeps an edit saved between the read and the write', async () => {
    const ctx = await lockedStore()
    const other = await (await reopen(ctx)).unlock(PW, 'passphrase')
    const [vault] = await ctx.store.listVaults()
    const [note] = await ctx.store.listNotes(vault.id)
    const beforeWrite = () => other.putNote({ ...note, body: 'edited meanwhile' })
    expect(await code(disableLock(ctx.store, PW, { beforeWrite }))).toBe('DATA_CHANGED')
    const handle = await reopen(ctx)
    expect(handle.locked).toBe(true)
    const unlocked = await handle.unlock(PW, 'passphrase')
    expect((await unlocked.getNote(note.id)).body).toBe('edited meanwhile')
    expect((await unlocked.listVaults()).length).toBe(2)
  })

  it('rejects DATA_CHANGED when a vault is added between the read and the write', async () => {
    const ctx = await lockedStore()
    const other = await (await reopen(ctx)).unlock(PW, 'passphrase')
    const beforeWrite = () => other.createVault({ name: 'late', kind: 'personal' })
    expect(await code(disableLock(ctx.store, PW, { beforeWrite }))).toBe('DATA_CHANGED')
    expect((await reopen(ctx)).locked).toBe(true)
  })

  it('refuses with RECORDS_DAMAGED while any record will not open, so turning off drops nothing', async () => {
    const ctx = await lockedStore()
    const [rec] = await rawAll(ctx.store._db, 'notes')
    await damage(ctx.store._db, 'notes', rec)
    const notesBefore = await rawAll(ctx.store._db, 'notes')
    const err = await disableLock(ctx.store, PW).catch((e) => e)
    expect(err.code).toBe('RECORDS_DAMAGED')
    expect(err.message).toBe('Some notes cannot be decrypted. Remove them in Lock settings, then turn the lock off.')
    expect(await rawMeta(ctx.store._db, 'lock')).toBeDefined()
    expect(await rawAll(ctx.store._db, 'notes')).toEqual(notesBefore)
  })

  it('rejects NOT_LOCKED on a plain or memory store', async () => {
    const { store } = await seeded()
    expect(await code(disableLock(store, PW))).toBe('NOT_LOCKED')
    expect(await code(disableLock(createMemoryStore(), PW))).toBe('NOT_LOCKED')
  })
})

describe('changePassphrase', () => {
  it('the new passphrase unlocks and the old one fails', async () => {
    const ctx = await lockedStore()
    await changePassphrase(ctx.store, { current: PW, next: PW2, ...IT })
    expect(await code((await reopen(ctx)).unlock(PW, 'passphrase'))).toBe('WRONG_PASSPHRASE')
    const unlocked = await (await reopen(ctx)).unlock(PW2, 'passphrase')
    expect(await snapshot(unlocked)).toEqual(ctx.before)
    // The recovery key still works.
    await (await reopen(ctx)).unlock(ctx.recoveryKey, 'recovery')
  })

  it('needs the current passphrase after a passphrase unlock', async () => {
    const ctx = await lockedStore()
    expect(await code(changePassphrase(ctx.store, { next: PW2 }))).toBe('WRONG_PASSPHRASE')
    expect(await code(changePassphrase(ctx.store, { current: 'nope nope nope', next: PW2 }))).toBe('WRONG_PASSPHRASE')
    await (await reopen(ctx)).unlock(PW, 'passphrase')
  })

  it('does not need it after a recovery unlock', async () => {
    const ctx = await lockedStore()
    const byRecovery = await (await reopen(ctx)).unlock(ctx.recoveryKey, 'recovery')
    await changePassphrase(byRecovery, { next: PW2 })
    await (await reopen(ctx)).unlock(PW2, 'passphrase')
  })

  it('rejects a weak new passphrase with its message', async () => {
    const ctx = await lockedStore()
    await expect(changePassphrase(ctx.store, { current: PW, next: 'short' })).rejects.toMatchObject({
      code: 'WEAK_PASSPHRASE',
      message: 'Use at least 12 characters.',
    })
  })

  it('rejects NOT_LOCKED on a plain store', async () => {
    const { store } = await seeded()
    expect(await code(changePassphrase(store, { current: PW, next: PW2 }))).toBe('NOT_LOCKED')
  })

  it('rejects LOCK_CHANGED and writes no lock when another tab turned the lock off', async () => {
    const ctx = await lockedStore()
    const other = await (await reopen(ctx)).unlock(PW, 'passphrase')
    await disableLock(other, PW)
    expect(await code(changePassphrase(ctx.store, { current: PW, next: PW2 }))).toBe('LOCK_CHANGED')
    expect(await rawMeta(ctx.store._db, 'lock')).toBeUndefined()
  })
})

describe('a lock replaced in another tab', () => {
  it('a stale recovery session cannot rewrap into the new lock', async () => {
    const ctx = await lockedStore()
    const byRecovery = await (await reopen(ctx)).unlock(ctx.recoveryKey, 'recovery')
    // Another tab turns the lock off and on again with a new secret.
    await disableLock(ctx.store, PW)
    const plain = await reopen(ctx)
    await (await prepareLock(plain, PW2, { ...IT, readCases: noCases })).commit()
    expect(await code(changePassphrase(byRecovery, { next: 'hijacked passphrase' }))).toBe('LOCK_CHANGED')
    expect(await code(newRecoveryKey(byRecovery))).toBe('LOCK_CHANGED')
    const unlocked = await (await reopen(ctx)).unlock(PW2, 'passphrase')
    expect(await snapshot(unlocked)).toEqual(ctx.before)
  })

  it('a stale tab cannot write sealed records under the old secret into the new lock', async () => {
    const ctx = await lockedStore()
    const tabA = await (await reopen(ctx)).unlock(PW, 'passphrase')
    const [vault] = await tabA.listVaults()
    const [note] = await tabA.listNotes(vault.id)
    // Tab B turns the lock off and on again with a new secret; tab A misses the reload.
    await disableLock(ctx.store, PW)
    const plain = await reopen(ctx)
    await (await prepareLock(plain, PW2, { ...IT, readCases: noCases })).commit()

    expect(await code(tabA.createVault({ name: 'Stale', kind: 'personal' }))).toBe('LOCKED_ELSEWHERE')
    expect(await code(tabA.putNote({ ...note, body: 'stale text' }))).toBe('LOCKED_ELSEWHERE')
    expect(await code(tabA.deleteNote(note.id))).toBe('LOCKED_ELSEWHERE')

    const fresh = await (await reopen(ctx)).unlock(PW2, 'passphrase')
    expect(await snapshot(fresh)).toEqual(ctx.before)
    await disableLock(fresh, PW2)
    expect(await snapshot(await reopen(ctx))).toEqual(ctx.before)
  })

  it('a passphrase change, new recovery key or auto-lock change in another tab does not stop writes', async () => {
    const ctx = await lockedStore()
    const tabA = await (await reopen(ctx)).unlock(PW, 'passphrase')
    await changePassphrase(ctx.store, { current: PW, next: PW2 })
    await newRecoveryKey(ctx.store, PW2)
    await setAutoLock(ctx.store, 5)
    const created = await tabA.createVault({ name: 'Still writable', kind: 'personal' })
    expect((await tabA.listVaults()).map((v) => v.id)).toContain(created.id)
  })
})

describe('newRecoveryKey and setAutoLock', () => {
  it('the old recovery key fails and the new one unlocks', async () => {
    const ctx = await lockedStore()
    const fresh = await newRecoveryKey(ctx.store, PW, IT)
    expect(fresh).not.toBe(ctx.recoveryKey)
    expect(await code((await reopen(ctx)).unlock(ctx.recoveryKey, 'recovery'))).toBe('WRONG_RECOVERY')
    await (await reopen(ctx)).unlock(fresh, 'recovery')
    await (await reopen(ctx)).unlock(PW, 'passphrase')
  })

  it('needs the current passphrase after a passphrase unlock', async () => {
    const ctx = await lockedStore()
    expect(await code(newRecoveryKey(ctx.store, 'wrong passphrase!!'))).toBe('WRONG_PASSPHRASE')
    await (await reopen(ctx)).unlock(ctx.recoveryKey, 'recovery')
  })

  it('sets the auto-lock time', async () => {
    const ctx = await lockedStore()
    await setAutoLock(ctx.store, 5)
    expect((await ctx.store.lockInfo()).autoLockMinutes).toBe(5)
    await setAutoLock(ctx.store, 0)
    expect((await ctx.store.lockInfo()).autoLockMinutes).toBe(0)
    // Only autoLockMinutes changed: the passphrase still unlocks.
    await (await reopen(ctx)).unlock(PW, 'passphrase')
  })

  it('rejects other auto-lock times and plain stores', async () => {
    const ctx = await lockedStore()
    await expect(setAutoLock(ctx.store, 10)).rejects.toBeInstanceOf(RangeError)
    expect((await ctx.store.lockInfo()).autoLockMinutes).toBe(15)
    const { store } = await seeded()
    expect(await code(setAutoLock(store, 5))).toBe('NOT_LOCKED')
  })
})

describe('importRemainingLabNotes', () => {
  it('imports only missing cases, with free paths, and sets the migration marker', async () => {
    const store = createMemoryStore()
    await store.createVault({ id: LAB_NOTES_VAULT_ID, name: 'Lab Notes (imported)', kind: 'personal' })
    await store.putNote(createNote({ id: 'case:a', vaultId: LAB_NOTES_VAULT_ID, path: 'Cases/Same.md', body: 'old' }))
    const cases = [
      { id: 'a', title: 'Same', snapshot: {} },
      { id: 'b', title: 'Same', snapshot: {} },
    ]
    expect(await importRemainingLabNotes(store, () => cases)).toBe(1)
    expect((await store.getNote('case:a')).body).toBe('old')
    expect((await store.getNote('case:b')).path).toBe('Cases/Same (2).md')
    expect(await store.getMeta(MIGRATION_KEY)).toBeTruthy()
  })

  it('creates the Lab Notes vault when missing and keeps an existing marker', async () => {
    const store = createMemoryStore()
    await store.setMeta(MIGRATION_KEY, { at: 'then', migrated: 4 })
    expect(await importRemainingLabNotes(store, () => [{ id: 'x', title: 'X', snapshot: {} }])).toBe(1)
    expect((await store.listVaults()).map((v) => v.id)).toContain(LAB_NOTES_VAULT_ID)
    expect(await store.getMeta(MIGRATION_KEY)).toEqual({ at: 'then', migrated: 4 })
  })

  it('does nothing with no cases', async () => {
    const store = createMemoryStore()
    expect(await importRemainingLabNotes(store, () => [])).toBe(0)
    expect(await store.listVaults()).toEqual([])
  })
})

describe('findDamaged / removeDamaged', () => {
  it('finds nothing in a healthy locked store', async () => {
    const ctx = await lockedStore()
    expect(await findDamaged(ctx.store)).toEqual({ vaults: [], notes: [] })
  })

  it('lists every record that will not open, across all vaults', async () => {
    const ctx = await lockedStore()
    const notes = await rawAll(ctx.store._db, 'notes')
    await damage(ctx.store._db, 'notes', notes[0])
    await damage(ctx.store._db, 'notes', notes[2])
    const found = await findDamaged(ctx.store)
    expect(found.vaults).toEqual([])
    expect(found.notes.map((n) => n.id).sort()).toEqual([notes[0].id, notes[2].id].sort())
    expect(found.notes.every((n) => typeof n.vaultId === 'string')).toBe(true)
  })

  it('removes damaged notes, keeps the rest, and lets the lock be turned off', async () => {
    const ctx = await lockedStore()
    const notes = await rawAll(ctx.store._db, 'notes')
    await damage(ctx.store._db, 'notes', notes[0])
    expect(await removeDamaged(ctx.store)).toEqual({ notes: 1, vaults: 0, recovered: 0 })
    expect((await rawAll(ctx.store._db, 'notes')).map((n) => n.id)).not.toContain(notes[0].id)
    expect(await findDamaged(ctx.store)).toEqual({ vaults: [], notes: [] })
    await disableLock(ctx.store, PW)
    const plain = await reopen(ctx)
    expect(plain.encrypted).toBe(false)
    const left = await snapshot(plain)
    expect(left.notes.length).toBe(2)
    expect(left.vaults.length).toBe(2)
  })

  it('replaces a damaged vault that still has readable notes with "Recovered notes", keeping its notes', async () => {
    const ctx = await lockedStore()
    const vaults = await rawAll(ctx.store._db, 'vaults')
    const notes = await rawAll(ctx.store._db, 'notes')
    const target = vaults.find((v) => notes.some((n) => n.vaultId === v.id))
    await damage(ctx.store._db, 'vaults', target)
    expect((await findDamaged(ctx.store)).vaults).toEqual([target.id])
    expect(await removeDamaged(ctx.store)).toEqual({ notes: 0, vaults: 0, recovered: 1 })
    const recovered = (await ctx.store.listVaults()).find((v) => v.id === target.id)
    expect(recovered).toMatchObject({ name: 'Recovered notes', kind: 'personal' })
    const kept = await ctx.store.listNotes(target.id)
    expect(kept.length).toBe(notes.filter((n) => n.vaultId === target.id).length)
  })

  it('deletes a damaged vault that has no readable notes', async () => {
    const ctx = await lockedStore()
    const vaults = await rawAll(ctx.store._db, 'vaults')
    const notes = await rawAll(ctx.store._db, 'notes')
    const target = vaults.find((v) => notes.some((n) => n.vaultId === v.id))
    await damage(ctx.store._db, 'vaults', target)
    for (const n of notes.filter((n) => n.vaultId === target.id)) await damage(ctx.store._db, 'notes', n)
    const result = await removeDamaged(ctx.store)
    expect(result.vaults).toBe(1)
    expect(result.recovered).toBe(0)
    expect((await rawAll(ctx.store._db, 'vaults')).map((v) => v.id)).not.toContain(target.id)
    expect(await findDamaged(ctx.store)).toEqual({ vaults: [], notes: [] })
  })

  it('leaves a record alone if it was rewritten between the scan and the delete', async () => {
    const ctx = await lockedStore()
    const notes = await rawAll(ctx.store._db, 'notes')
    const restored = notes[0]
    await damage(ctx.store._db, 'notes', restored)
    const beforeWrite = () => new Promise((resolve) => {
      const tx = ctx.store._db.transaction('notes', 'readwrite')
      tx.objectStore('notes').put(restored)
      tx.oncomplete = resolve
    })
    expect((await removeDamaged(ctx.store, { beforeWrite })).notes).toBe(0)
    expect((await rawAll(ctx.store._db, 'notes')).find((n) => n.id === restored.id)).toEqual(restored)
  })

  it('refuses with LOCK_CHANGED, deleting nothing, when the lock was removed in another tab', async () => {
    const ctx = await lockedStore()
    const notes = await rawAll(ctx.store._db, 'notes')
    await damage(ctx.store._db, 'notes', notes[0])
    await new Promise((resolve) => {
      const tx = ctx.store._db.transaction('meta', 'readwrite')
      tx.objectStore('meta').delete('lock')
      tx.oncomplete = resolve
    })
    expect(await code(removeDamaged(ctx.store))).toBe('LOCK_CHANGED')
    expect((await rawAll(ctx.store._db, 'notes')).length).toBe(3)
  })

  it('a tab whose lock was replaced elsewhere gets LOCK_CHANGED, not a damage count', async () => {
    const ctx = await lockedStore()
    const other = await (await reopen(ctx)).unlock(PW, 'passphrase')
    await disableLock(other, PW)
    const plain = await reopen(ctx)
    await (await prepareLock(plain, PW2, { ...IT, readCases: noCases })).commit()
    const notesBefore = await rawAll(ctx.store._db, 'notes')
    expect(await code(findDamaged(ctx.store))).toBe('LOCK_CHANGED')
    expect(await code(removeDamaged(ctx.store))).toBe('LOCK_CHANGED')
    expect(await rawAll(ctx.store._db, 'notes')).toEqual(notesBefore)
  })

  it('rejects NOT_LOCKED on a plain store', async () => {
    const { store } = await seeded()
    expect(await code(findDamaged(store))).toBe('NOT_LOCKED')
    expect(await code(removeDamaged(store))).toBe('NOT_LOCKED')
  })
})
