import { describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { createIndexedDbStore, openVaultStore } from './indexedDbStore.js'
import { runStoreContract } from './storeContract.js'
import { createLock } from './lockCrypto.js'
import { createNote } from './note.js'
import { changePassphrase, newRecoveryKey } from './lockLifecycle.js'

runStoreContract('indexeddb', (options) =>
  createIndexedDbStore({ ...options, dbName: `t-${crypto.randomUUID()}`, indexedDB: new IDBFactory() }),
)

it('persists across reopen', async () => {
  const factory = new IDBFactory()
  const s1 = await createIndexedDbStore({ dbName: 'p', indexedDB: factory })
  const v = await s1.createVault({ name: 'a', kind: 'personal' })
  const s2 = await createIndexedDbStore({ dbName: 'p', indexedDB: factory })
  expect((await s2.listVaults())[0].id).toBe(v.id)
})

it('openVaultStore falls back to memory', async () => {
  const broken = {
    open() {
      throw new DOMException('denied', 'SecurityError')
    },
  }
  expect((await openVaultStore({ indexedDB: broken })).kind).toBe('memory')
  expect((await openVaultStore({ indexedDB: undefined })).kind).toBe('memory')
})

// ---- Vault lock --------------------------------------------------------------------------

const PW = 'correct horse battery staple'

function rawOpen(factory, dbName, version, onUpgrade) {
  return new Promise((resolve, reject) => {
    const req = version ? factory.open(dbName, version) : factory.open(dbName)
    if (onUpgrade) req.onupgradeneeded = () => onUpgrade(req.result)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function rawAll(db, name) {
  return new Promise((resolve, reject) => {
    const req = db.transaction(name, 'readonly').objectStore(name).getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function code(promise) {
  try {
    await promise
  } catch (err) {
    return err.code
  }
  return null
}

// Writes a fresh lock into the database, then opens an encrypted store on it.
async function encryptedStore(factory = new IDBFactory(), dbName = `t-${crypto.randomUUID()}`, options = {}) {
  const plain = await createIndexedDbStore({ dbName, indexedDB: factory })
  const { record, session, recoveryKey } = await createLock(PW, { iterations: 1000, autoLockMinutes: 7 })
  await plain.setMeta('lock', record)
  plain._db.close()
  const store = await createIndexedDbStore({ dbName, indexedDB: factory, session, ...options })
  return { store, factory, dbName, recoveryKey }
}

runStoreContract('indexeddb encrypted', async (options) => (await encryptedStore(undefined, undefined, options)).store)

describe('vault lock', () => {
  it('stores no plaintext names, paths or bodies when encrypted', async () => {
    const { store, factory, dbName } = await encryptedStore()
    const vault = await store.createVault({ name: 'Acme Corp', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: vault.id, path: 'Findings/SQLi on login.md', body: 'password=hunter2' }))
    const db = await rawOpen(factory, dbName)
    const raw = JSON.stringify([await rawAll(db, 'vaults'), await rawAll(db, 'notes'), await rawAll(db, 'meta')])
    db.close()
    for (const text of ['Acme Corp', 'Findings', 'SQLi on login', 'password=hunter2', 'hunter2']) {
      expect(raw).not.toContain(text)
    }
    expect(await store.listNotes(vault.id)).toMatchObject([{ path: 'Findings/SQLi on login.md', body: 'password=hunter2' }])
  })

  it('reports encrypted and lockInfo', async () => {
    const { store } = await encryptedStore()
    expect(store.kind).toBe('indexeddb')
    expect(store.encrypted).toBe(true)
    expect(await store.lockInfo()).toEqual({ autoLockMinutes: 7, unlockedBy: 'passphrase' })
    const plain = await createIndexedDbStore({ dbName: 'p2', indexedDB: new IDBFactory() })
    expect(plain.encrypted).toBe(false)
    expect(await plain.lockInfo()).toBeNull()
  })

  it('upgrades a version 1 database keeping its data', async () => {
    const factory = new IDBFactory()
    const v1 = await rawOpen(factory, 'old', 1, (db) => {
      db.createObjectStore('vaults', { keyPath: 'id' })
      const notes = db.createObjectStore('notes', { keyPath: 'id' })
      notes.createIndex('vault_path', ['vaultId', 'path'], { unique: true })
      notes.createIndex('vaultId', 'vaultId')
      db.createObjectStore('meta')
    })
    await new Promise((resolve) => {
      const tx = v1.transaction(['vaults', 'notes', 'meta'], 'readwrite')
      tx.objectStore('vaults').put({ id: 'v1', name: 'Old', kind: 'personal', createdAt: '2026-01-01T00:00:00.000Z' })
      tx.objectStore('notes').put({ ...createNote({ vaultId: 'v1', path: 'kept.md', body: 'still here' }), id: 'n1' })
      tx.objectStore('meta').put({ v: 1 }, 'migration')
      tx.oncomplete = resolve
    })
    v1.close()
    const store = await createIndexedDbStore({ dbName: 'old', indexedDB: factory })
    expect(store._db.version).toBe(4)
    expect([...store._db.transaction('notes').objectStore('notes').indexNames].sort()).toEqual([
      'vaultId',
      'vault_path',
      'vault_pathMac',
    ])
    expect((await store.listVaults()).map((v) => v.name)).toEqual(['Old'])
    expect(await store.getNote('n1')).toMatchObject({ path: 'kept.md', body: 'still here' })
    expect(await store.getMeta('migration')).toEqual({ v: 1 })
    await store.deleteNote('n1')
    expect((await store.listTrash('v1')).entries[0].note.body).toBe('still here')
  })

  it('openVaultStore gives a locked handle that unlocks to an encrypted store', async () => {
    const { store, factory, dbName, recoveryKey } = await encryptedStore()
    await store.createVault({ name: 'Acme Corp', kind: 'engagement' })
    const handle = await openVaultStore({ dbName, indexedDB: factory })
    expect(handle.kind).toBe('locked')
    expect(await code(handle.unlock('wrong passphrase here', 'passphrase'))).toBe('WRONG_PASSPHRASE')
    const unlocked = await handle.unlock(PW, 'passphrase')
    expect(unlocked.encrypted).toBe(true)
    expect((await unlocked.listVaults()).map((v) => v.name)).toEqual(['Acme Corp'])
    const byRecovery = await (await openVaultStore({ dbName, indexedDB: factory })).unlock(recoveryKey, 'recovery')
    expect(await byRecovery.lockInfo()).toEqual({ autoLockMinutes: 7, unlockedBy: 'recovery' })
  })

  it('a locked handle reads the lock again on unlock, so a secret changed in another tab is the only one that works', async () => {
    const { store, factory, dbName, recoveryKey } = await encryptedStore()
    await store.createVault({ name: 'Acme Corp', kind: 'engagement' })
    const handle = await openVaultStore({ dbName, indexedDB: factory })
    // Another tab changes the passphrase and makes a new recovery key while this one shows the unlock screen.
    const NEXT = 'a brand new passphrase here'
    await changePassphrase(store, { current: PW, next: NEXT })
    const newKey = await newRecoveryKey(store, NEXT)
    expect(await code(handle.unlock(PW, 'passphrase'))).toBe('WRONG_PASSPHRASE')
    expect(await code(handle.unlock(recoveryKey, 'recovery'))).toBe('WRONG_RECOVERY')
    expect((await (await handle.unlock(newKey, 'recovery')).listVaults()).map((v) => v.name)).toEqual(['Acme Corp'])
    const unlocked = await handle.unlock(NEXT, 'passphrase')
    expect(unlocked.encrypted).toBe(true)
  })

  it('a locked handle opens a plain store when another tab turned the lock off', async () => {
    const { factory, dbName } = await encryptedStore()
    const handle = await openVaultStore({ dbName, indexedDB: factory })
    const db = await rawOpen(factory, dbName)
    await new Promise((resolve) => {
      const tx = db.transaction('meta', 'readwrite')
      tx.objectStore('meta').delete('lock')
      tx.oncomplete = resolve
    })
    db.close()
    const store = await handle.unlock('anything at all', 'passphrase')
    expect(store.encrypted).toBe(false)
    const vault = await store.createVault({ name: 'plain again', kind: 'personal' })
    expect((await store.listVaults()).map((v) => v.id)).toContain(vault.id)
  })

  it('a plain store refuses writes once a lock exists', async () => {
    const factory = new IDBFactory()
    const plain = await createIndexedDbStore({ dbName: 'race', indexedDB: factory })
    const vault = await plain.createVault({ name: 'a', kind: 'personal' })
    const n = await plain.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))
    const { record } = await createLock(PW, { iterations: 1000 })
    await plain.setMeta('lock', record)
    expect(await code(plain.putNote({ ...n, body: 'secret' }))).toBe('LOCKED_ELSEWHERE')
    expect(await code(plain.createVault({ name: 'b', kind: 'personal' }))).toBe('LOCKED_ELSEWHERE')
    expect(await code(plain.deleteNote(n.id))).toBe('LOCKED_ELSEWHERE')
    expect((await plain.getNote(n.id)).body).toBe('')
  })

  it('an encrypted store refuses writes once the lock is gone', async () => {
    const { store, factory, dbName } = await encryptedStore()
    const vault = await store.createVault({ name: 'a', kind: 'personal' })
    const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md', body: 'before' }))
    // Another tab turned the lock off: meta 'lock' disappears.
    const db = await rawOpen(factory, dbName)
    await new Promise((resolve) => {
      const tx = db.transaction('meta', 'readwrite')
      tx.objectStore('meta').delete('lock')
      tx.oncomplete = resolve
    })
    db.close()
    const notesBefore = await rawAll(store._db, 'notes')
    const vaultsBefore = await rawAll(store._db, 'vaults')
    expect(await code(store.putNote({ ...n, body: 'secret' }))).toBe('LOCKED_ELSEWHERE')
    expect(await code(store.createVault({ name: 'b', kind: 'personal' }))).toBe('LOCKED_ELSEWHERE')
    expect(await code(store.deleteNote(n.id))).toBe('LOCKED_ELSEWHERE')
    expect(await rawAll(store._db, 'notes')).toEqual(notesBefore)
    expect(await rawAll(store._db, 'vaults')).toEqual(vaultsBefore)
  })

  it('skips records that will not open and counts them, without hiding the rest', async () => {
    const { store, factory, dbName } = await encryptedStore()
    const v1 = await store.createVault({ name: 'one', kind: 'personal' })
    const v2 = await store.createVault({ name: 'two', kind: 'personal' })
    const good = await store.putNote(createNote({ vaultId: v1.id, path: 'good.md', body: 'fine' }))
    const bad = await store.putNote(createNote({ vaultId: v1.id, path: 'bad.md', body: 'gone' }))
    expect(store.damagedCount()).toBe(0)
    // Corrupt one note and one vault record.
    const db = await rawOpen(factory, dbName)
    const notes = await rawAll(db, 'notes')
    const vaults = await rawAll(db, 'vaults')
    await new Promise((resolve) => {
      const tx = db.transaction(['notes', 'vaults'], 'readwrite')
      const flip = (rec) => ({ ...rec, blob: rec.blob.slice(0, -4) + (rec.blob.endsWith('AAAA') ? 'BBBB' : 'AAAA') })
      tx.objectStore('notes').put(flip(notes.find((n) => n.id === bad.id)))
      tx.objectStore('vaults').put(flip(vaults.find((v) => v.id === v2.id)))
      tx.oncomplete = resolve
    })
    db.close()

    expect((await store.listVaults()).map((v) => v.id)).toEqual([v1.id])
    expect((await store.listNotes(v1.id)).map((n) => n.id)).toEqual([good.id])
    expect(store.damagedCount()).toBe(2)
    // Listing again does not count the same records twice.
    await store.listNotes(v1.id)
    await store.listVaults()
    expect(store.damagedCount()).toBe(2)
    expect(store.damagedCount(v1.id)).toBe(1)
    expect(store.damagedCount(v2.id)).toBe(0)
  })

  it('a later listing forgets damaged notes that are gone', async () => {
    const { factory, dbName, store } = await encryptedStore()
    const vault = await store.createVault({ name: 'one', kind: 'personal' })
    const bad = await store.putNote(createNote({ vaultId: vault.id, path: 'bad.md', body: 'gone' }))
    const db = await rawOpen(factory, dbName)
    const [rec] = await rawAll(db, 'notes')
    await new Promise((resolve) => {
      const tx = db.transaction('notes', 'readwrite')
      tx.objectStore('notes').put({ ...rec, blob: rec.blob.slice(0, -4) + (rec.blob.endsWith('AAAA') ? 'BBBB' : 'AAAA') })
      tx.oncomplete = resolve
    })
    await store.listNotes(vault.id)
    expect(store.damagedCount(vault.id)).toBe(1)
    await new Promise((resolve) => {
      const tx = db.transaction('notes', 'readwrite')
      tx.objectStore('notes').delete(bad.id)
      tx.oncomplete = resolve
    })
    db.close()
    await store.listNotes(vault.id)
    expect(store.damagedCount(vault.id)).toBe(0)
    expect(store.damagedCount()).toBe(0)
  })

  it('a plain store reports no damaged records', async () => {
    const store = await createIndexedDbStore({ dbName: `t-${crypto.randomUUID()}`, indexedDB: new IDBFactory() })
    expect(store.damagedCount()).toBe(0)
  })

  it('an encrypted rename onto a taken path rejects PATH_TAKEN and keeps the note', async () => {
    const { store } = await encryptedStore()
    const vault = await store.createVault({ name: 'a', kind: 'personal' })
    const a = await store.putNote(createNote({ vaultId: vault.id, path: 'a.md', body: 'aaa' }))
    const b = await store.putNote(createNote({ vaultId: vault.id, path: 'b.md', body: 'bbb' }))
    expect(await code(store.putNote({ ...b, path: a.path }))).toBe('PATH_TAKEN')
    expect(await store.getNote(b.id)).toMatchObject({ path: 'b.md', body: 'bbb' })
    expect(await store.getNote(a.id)).toMatchObject({ path: 'a.md', body: 'aaa' })
  })

  it('openVaultStore without a lock gives a plain IndexedDB store', async () => {
    const store = await openVaultStore({ dbName: 'nolock', indexedDB: new IDBFactory() })
    expect(store.kind).toBe('indexeddb')
    expect(store.encrypted).toBe(false)
  })

  it('rejects with DB_BLOCKED when the open is blocked', async () => {
    const blocked = {
      open() {
        const request = {}
        setTimeout(() => request.onblocked?.({}), 0)
        return request
      },
    }
    const err = await openVaultStore({ indexedDB: blocked }).catch((e) => e)
    expect(err.code).toBe('DB_BLOCKED')
    expect(err.message).toBe('Rootbook is open in another tab with an older version. Close it and reload.')
  })

  it('closes its connection when a newer version opens', async () => {
    const factory = new IDBFactory()
    await createIndexedDbStore({ dbName: 'vc', indexedDB: factory })
    const newer = await rawOpen(factory, 'vc', 5)
    expect(newer.version).toBe(5)
    newer.close()
  })
})

describe('note revisions', () => {
  it('accepts a save without rev over a record written before revisions', async () => {
    const factory = new IDBFactory()
    const store = await createIndexedDbStore({ dbName: 'legacy', indexedDB: factory })
    const vault = await store.createVault({ name: 'a', kind: 'personal' })
    const legacy = { ...createNote({ vaultId: vault.id, path: 'old.md', body: 'v0' }) }
    await new Promise((resolve) => {
      const tx = store._db.transaction('notes', 'readwrite')
      tx.objectStore('notes').put(legacy)
      tx.oncomplete = resolve
    })
    const loaded = await store.getNote(legacy.id)
    expect(loaded.rev).toBeUndefined()
    expect((await store.putNote({ ...loaded, body: 'v1' })).rev).toBe(1)
  })

  it('keeps rev in plain text beside the sealed blob', async () => {
    const { store, factory, dbName } = await encryptedStore()
    const vault = await store.createVault({ name: 'a', kind: 'personal' })
    const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md', body: 'secret' }))
    await store.putNote({ ...n, body: 'secret 2' })
    const db = await rawOpen(factory, dbName)
    const [rec] = await rawAll(db, 'notes')
    db.close()
    expect(rec.rev).toBe(2)
    expect(rec.body).toBeUndefined()
  })

  for (const [name, make] of [
    ['plain', () => createIndexedDbStore({ dbName: `t-${crypto.randomUUID()}`, indexedDB: new IDBFactory() })],
    ['encrypted', async () => (await encryptedStore()).store],
  ]) {
    it(`lets only one of two saves from the same revision through (${name})`, async () => {
      const store = await make()
      const vault = await store.createVault({ name: 'a', kind: 'personal' })
      const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md', body: 'base' }))
      const results = await Promise.allSettled([
        store.putNote({ ...n, body: 'tab A' }),
        store.putNote({ ...n, body: 'tab B' }),
      ])
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
      expect(results.find((r) => r.status === 'rejected').reason.code).toBe('CONFLICT')
      expect((await store.getNote(n.id)).rev).toBe(2)
    })
  }
})
