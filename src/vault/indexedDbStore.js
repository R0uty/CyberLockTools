import { normalizePath } from './note.js'
import { byPath, conflictError, createMemoryStore, nextRevision } from './store.js'
import { openImage, openNote, openVault, sealImage, sealNote, sealVault, unlock as unlockLock } from './lockCrypto.js'

/** @typedef {import('./store.js').VaultStore} VaultStore */

const DB_VERSION = 3

const BLOCKED_MESSAGE = 'Rootbook is open in another tab with an older version. Close it and reload.'

function coded(code, message) {
  const err = new Error(message)
  err.code = code
  return err
}

const pathTaken = (path) => coded('PATH_TAKEN', `Path already exists: ${path}`)
const LOCKED_ELSEWHERE = {
  on: 'The vault lock was turned on in another tab. Reload to continue.',
  off: 'The vault lock was turned off in another tab. Reload to continue.',
  changed: 'The vault lock was changed in another tab. Reload to continue.',
}
const lockedElsewhere = (reason) => coded('LOCKED_ELSEWHERE', LOCKED_ELSEWHERE[reason])

function openDb(factory, dbName) {
  return new Promise((resolve, reject) => {
    let settled = false
    const request = factory.open(dbName, DB_VERSION)
    request.onupgradeneeded = (event) => {
      const db = request.result
      if (event.oldVersion < 1) {
        db.createObjectStore('vaults', { keyPath: 'id' })
        const notes = db.createObjectStore('notes', { keyPath: 'id' })
        notes.createIndex('vault_path', ['vaultId', 'path'], { unique: true })
        notes.createIndex('vaultId', 'vaultId')
        db.createObjectStore('meta')
      }
      if (event.oldVersion < 2) {
        // Encrypted notes carry pathMac instead of path; each unique index skips the other kind.
        request.transaction.objectStore('notes').createIndex('vault_pathMac', ['vaultId', 'pathMac'], { unique: true })
      }
      if (event.oldVersion < 3) {
        db.createObjectStore('images', { keyPath: ['vaultId', 'name'] }).createIndex('vaultId', 'vaultId')
      }
    }
    request.onsuccess = () => {
      const db = request.result
      if (settled) {
        // Already rejected as blocked: do not keep a connection nobody uses.
        db.close()
        return
      }
      settled = true
      // Let a newer version in another tab upgrade.
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onerror = () => {
      if (settled) return
      settled = true
      reject(request.error)
    }
    request.onblocked = () => {
      if (settled) return
      settled = true
      reject(coded('DB_BLOCKED', BLOCKED_MESSAGE))
    }
  })
}

/**
 * Runs `work(tx)` in one transaction and resolves with its return value
 * once the transaction has committed. `work` may return a request, whose
 * result is used, or a plain value.
 */
export function runTransaction(db, storeNames, mode, work) {
  return new Promise((resolve, reject) => {
    let result
    const tx = db.transaction(storeNames, mode)
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'))
    const out = work(tx)
    if (out && typeof out === 'object' && 'onsuccess' in out) {
      out.onsuccess = () => {
        result = out.result
      }
    }
  })
}

const run = runTransaction

/**
 * Guarded write: a readwrite transaction over `storeNames` plus `meta` that first reads
 * `meta['lock']` and aborts with LOCKED_ELSEWHERE unless it matches `lockId`: null means no
 * lock may be stored, a string means the stored lock's check value must be exactly that one.
 * So a tab still in plain mode never writes plaintext after another tab turned the lock on,
 * and a tab still in encrypted mode never writes sealed records after another tab turned it
 * off, or turned it off and on again with a new secret (records sealed under the old secret
 * would never open again). A plain read, no crypto. `write(tx, flags)` may set `flags.taken`
 * on a path clash, or `flags.conflict` (and abort) when the stored revision moved on.
 */
function lockMismatch(stored, lockId) {
  if (lockId === null) return stored === undefined ? null : 'on'
  if (stored === undefined) return 'off'
  return stored?.check?.data === lockId ? null : 'changed'
}

async function guardedWrite(db, storeNames, lockId, write) {
  const flags = { mismatch: null, taken: false, conflict: false }
  try {
    await run(db, [...storeNames, 'meta'], 'readwrite', (tx) => {
      const check = tx.objectStore('meta').get('lock')
      check.onsuccess = () => {
        flags.mismatch = lockMismatch(check.result, lockId)
        if (flags.mismatch) {
          tx.abort()
          return
        }
        write(tx, flags)
      }
    })
  } catch (err) {
    if (flags.mismatch) throw lockedElsewhere(flags.mismatch)
    if (flags.conflict) throw conflictError()
    throw err
  }
  return flags
}

// A put whose unique-index clash marks the write as taken instead of aborting it.
function putOrFlag(store, record, flags) {
  const write = store.put(record)
  write.onerror = (event) => {
    if (write.error?.name === 'ConstraintError') {
      event.preventDefault()
      flags.taken = true
    }
  }
  return write
}

const byCreatedAt = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)

/**
 * @param {IDBDatabase} db
 * @param {object | null} session vault-lock session from lockCrypto.unlock / createLock
 * @returns {VaultStore}
 */
function makeStore(db, session) {
  const encrypted = Boolean(session)
  // The lock this session belongs to; every encrypted write checks it is still the stored one.
  const lockId = session?.lockId ?? null
  const getMeta = (key) => run(db, 'meta', 'readonly', (tx) => tx.objectStore('meta').get(key))
  // Sealed records that would not open, so listings skip them instead of failing whole:
  // `kind:id` → the vault the record belongs to (a vault record's own id).
  const damaged = new Map()

  // Opens each record; one that fails is left out and remembered, the rest are returned.
  // `scope` is the vault id a note listing covers: what the last listing of the same scope
  // remembered is replaced, so a record removed or repaired since is no longer counted.
  async function openEach(kind, records, openOne, scope) {
    const results = await Promise.allSettled(records.map((rec) => openOne(session, rec)))
    for (const [key, vaultId] of damaged) {
      if (key.startsWith(`${kind}:`) && (kind === 'vault' || vaultId === scope)) damaged.delete(key)
    }
    const opened = []
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') opened.push(result.value)
      else damaged.set(`${kind}:${records[i]?.id}`, kind === 'vault' ? records[i]?.id : records[i]?.vaultId)
    })
    return opened
  }

  const common = {
    kind: 'indexeddb',
    encrypted,
    _db: db,
    _session: session ?? null,

    async lockInfo() {
      if (!encrypted) return null
      const lock = await getMeta('lock')
      return { autoLockMinutes: lock?.autoLockMinutes, unlockedBy: session.unlockedBy }
    },

    getMeta,

    /**
     * How many sealed records the latest listings skipped because they would not open;
     * with `vaultId`, only that vault's notes.
     */
    damagedCount(vaultId) {
      if (vaultId === undefined) return damaged.size
      let n = 0
      for (const [key, owner] of damaged) if (key.startsWith('note:') && owner === vaultId) n += 1
      return n
    },

    async setMeta(key, value) {
      await run(db, 'meta', 'readwrite', (tx) => tx.objectStore('meta').put(value, key))
    },

    // `add`, never `put`: an image is not changed once stored.
    async putImage({ vaultId, name, type, data }) {
      const image = { vaultId, name, type, data }
      const record = encrypted ? await sealImage(session, image) : image
      await guardedWrite(db, ['images'], lockId, (tx) => tx.objectStore('images').add(record))
    },

    async getImage(vaultId, name) {
      const rec = await run(db, 'images', 'readonly', (tx) => tx.objectStore('images').get([vaultId, name]))
      if (!rec) return null
      return encrypted ? openImage(session, rec) : rec
    },

    async listImageNames(vaultId) {
      const keys = await run(db, 'images', 'readonly', (tx) => tx.objectStore('images').index('vaultId').getAllKeys(vaultId))
      return keys.map(([, name]) => name)
    },

    async deleteImages(vaultId, names) {
      if (names.length === 0) return
      await guardedWrite(db, ['images'], lockId, (tx) => {
        for (const name of names) tx.objectStore('images').delete([vaultId, name])
      })
    },
  }

  if (!encrypted) {
    return {
      ...common,

      async listVaults() {
        const all = await run(db, 'vaults', 'readonly', (tx) => tx.objectStore('vaults').getAll())
        return all.sort(byCreatedAt)
      },

      async createVault({ name, kind, id }) {
        const vault = { id: id ?? crypto.randomUUID(), name, kind, createdAt: new Date().toISOString() }
        await guardedWrite(db, ['vaults'], null, (tx) => tx.objectStore('vaults').put(vault))
        return structuredClone(vault)
      },

      async listNotes(vaultId) {
        const all = await run(db, 'notes', 'readonly', (tx) =>
          tx.objectStore('notes').index('vaultId').getAll(vaultId),
        )
        return all.sort(byPath)
      },

      async getNote(id) {
        const note = await run(db, 'notes', 'readonly', (tx) => tx.objectStore('notes').get(id))
        return note ?? null
      },

      async putNote(note) {
        const path = normalizePath(note.path)
        let stored
        const flags = await guardedWrite(db, ['notes'], null, (tx, flags) => {
          const store = tx.objectStore('notes')
          const read = store.get(note.id)
          read.onsuccess = () => {
            const existing = read.result
            const rev = nextRevision(existing, note)
            if (rev === null) {
              flags.conflict = true
              tx.abort()
              return
            }
            const candidate = {
              ...structuredClone(note),
              path,
              createdAt: existing ? existing.createdAt : note.createdAt,
              updatedAt: new Date().toISOString(),
              rev,
            }
            // Unique vault_path index: a clash means a different note owns this path.
            putOrFlag(store, candidate, flags).onsuccess = () => {
              stored = candidate
            }
          }
        })
        if (flags.taken) throw pathTaken(path)
        return stored
      },

      async deleteNote(id) {
        await guardedWrite(db, ['notes'], null, (tx) => tx.objectStore('notes').delete(id))
      },
    }
  }

  // Encrypted: every seal, open and pathMac happens outside a transaction, since awaiting
  // WebCrypto inside one would let it auto-commit.
  return {
    ...common,

    async listVaults() {
      const all = await run(db, 'vaults', 'readonly', (tx) => tx.objectStore('vaults').getAll())
      const vaults = await openEach('vault', all, openVault)
      return vaults.sort(byCreatedAt)
    },

    async createVault({ name, kind, id }) {
      const vault = { id: id ?? crypto.randomUUID(), name, kind, createdAt: new Date().toISOString() }
      const sealed = await sealVault(session, vault)
      await guardedWrite(db, ['vaults'], lockId, (tx) => tx.objectStore('vaults').put(sealed))
      return structuredClone(vault)
    },

    async listNotes(vaultId) {
      const all = await run(db, 'notes', 'readonly', (tx) =>
        tx.objectStore('notes').index('vaultId').getAll(vaultId),
      )
      const notes = await openEach('note', all, openNote, vaultId)
      return notes.sort(byPath)
    },

    async getNote(id) {
      const rec = await run(db, 'notes', 'readonly', (tx) => tx.objectStore('notes').get(id))
      return rec ? openNote(session, rec) : null
    },

    async putNote(note) {
      const path = normalizePath(note.path)
      const existingRec = await run(db, 'notes', 'readonly', (tx) => tx.objectStore('notes').get(note.id))
      let existing = null
      try {
        existing = existingRec ? await openNote(session, existingRec) : null
      } catch (err) {
        // A record that will not open may mean the lock was replaced in another tab: say so.
        const why = lockMismatch(await getMeta('lock'), lockId)
        throw why ? lockedElsewhere(why) : err
      }
      // Checked early to skip the sealing, and again inside the write transaction.
      const rev = nextRevision(existingRec, note)
      if (rev === null) throw conflictError()
      const candidate = {
        ...structuredClone(note),
        path,
        createdAt: existing ? existing.createdAt : note.createdAt,
        updatedAt: new Date().toISOString(),
        rev,
      }
      const sealed = await sealNote(session, candidate)
      // Unique vault_pathMac index: a clash means a different note owns this path.
      const flags = await guardedWrite(db, ['notes'], lockId, (tx, flags) => {
        const store = tx.objectStore('notes')
        const read = store.get(note.id)
        read.onsuccess = () => {
          // `rev` sits beside the sealed blob, so this check needs no decryption.
          if (nextRevision(read.result, note) !== rev) {
            flags.conflict = true
            tx.abort()
            return
          }
          putOrFlag(store, sealed, flags)
        }
      })
      if (flags.taken) throw pathTaken(path)
      return candidate
    },

    async deleteNote(id) {
      await guardedWrite(db, ['notes'], lockId, (tx) => tx.objectStore('notes').delete(id))
    },
  }
}

/**
 * Opens the IndexedDB store. With `session`, every record is read and written sealed.
 *
 * @param {{ dbName?: string, indexedDB?: IDBFactory, session?: object }} [options]
 * @returns {Promise<VaultStore & { encrypted: boolean, lockInfo: () => Promise<null | { autoLockMinutes: number, unlockedBy: string }> }>}
 */
export async function createIndexedDbStore({ dbName = 'rootbook', indexedDB = globalThis.indexedDB, session } = {}) {
  const db = await openDb(indexedDB, dbName)
  return makeStore(db, session ?? null)
}

/**
 * Opens the vault store. Resolves to a plain store, or to a locked handle
 * `{ kind: 'locked', locked: true, unlock(text, method) }` when the vault lock is on;
 * `unlock` resolves to an encrypted store on the same connection.
 *
 * Falls back to the in-memory store when IndexedDB is missing or fails to open, except
 * that a blocked open (an older tab holds the database) rejects with code DB_BLOCKED.
 *
 * @param {{ dbName?: string, indexedDB?: IDBFactory }} [options]
 */
export async function openVaultStore(options) {
  const factory = options && 'indexedDB' in options ? options.indexedDB : globalThis.indexedDB
  if (!factory) return createMemoryStore()
  let db
  let lock
  try {
    db = await openDb(factory, options?.dbName ?? 'rootbook')
    lock = await run(db, 'meta', 'readonly', (tx) => tx.objectStore('meta').get('lock'))
  } catch (err) {
    if (err?.code === 'DB_BLOCKED') throw err
    db?.close()
    return createMemoryStore()
  }
  if (lock === undefined) return makeStore(db, null)
  return {
    kind: 'locked',
    locked: true,
    // Reads the lock again on every try: another tab may have changed the passphrase, made a new
    // recovery key (the old ones must stop working), or turned the lock off (open plain).
    async unlock(text, method) {
      const current = await run(db, 'meta', 'readonly', (tx) => tx.objectStore('meta').get('lock'))
      if (current === undefined) return makeStore(db, null)
      const session = await unlockLock(current, text, method)
      return makeStore(db, session)
    },
  }
}
