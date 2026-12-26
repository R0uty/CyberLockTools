import { keepCutoff, keptEntry, MAX_VERSIONS, restoredNote, worthKeeping } from './kept.js'
import { normalizePath } from './note.js'
import { newId } from '../utils/browserCrypto.js'
import { byPath, conflictError, createMemoryStore, newestFirst, nextRevision, vaultGone } from './store.js'
import { openImage, openKept, openNote, openVault, sealImage, sealKept, sealNote, sealVault, unlock as unlockLock } from './lockCrypto.js'

/** @typedef {import('./store.js').VaultStore} VaultStore */

const DB_VERSION = 4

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
      if (event.oldVersion < 4) {
        const kept = db.createObjectStore('kept', { keyPath: 'id' })
        kept.createIndex('vault_kind_at', ['vaultId', 'kind', 'at'])
        kept.createIndex('note_kind_at', ['noteId', 'kind', 'at'])
        kept.createIndex('kind_at', ['kind', 'at'])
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
  const flags = { mismatch: null, taken: false, conflict: false, gone: false }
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
    if (flags.gone) throw vaultGone()
    throw err
  }
  return flags
}

// Aborts the write when its vault is no longer stored. Asked before the write's own requests, so
// it answers first; `vaults` must be among the transaction's stores.
function requireVault(tx, vaultId, flags, then = () => {}) {
  const read = tx.objectStore('vaults').get(vaultId)
  read.onsuccess = () => {
    if (read.result) {
      then(read.result)
      return
    }
    flags.gone = true
    tx.abort()
  }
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

// Every time under an index key that starts with `parts`.
const everyTime = (...parts) => IDBKeyRange.bound([...parts, ''], [...parts, '\uffff'])

// Reads the time of the note's newest version, keys only: this runs on every save.
function readLastVersion(tx, noteId, done) {
  const request = tx.objectStore('kept').index('note_kind_at').openKeyCursor(everyTime(noteId, 'version'), 'prev')
  request.onsuccess = () => done(request.result?.key[2])
}

// Deletes what `index` holds in `range`, newest first, where `test(at, position)` says so.
function deleteKeptWhere(tx, index, range, test = () => true) {
  const store = tx.objectStore('kept')
  const request = store.index(index).openKeyCursor(range, 'prev')
  let position = 0
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) return
    if (test(cursor.key.at(-1), position)) store.delete(cursor.primaryKey)
    position += 1
    cursor.continue()
  }
}

function addVersion(tx, record) {
  tx.objectStore('kept').add(record).onsuccess = () => {
    const cutoff = keepCutoff(Date.parse(record.at))
    deleteKeptWhere(tx, 'note_kind_at', everyTime(record.noteId, 'version'), (at, i) => i >= MAX_VERSIONS || at < cutoff)
  }
}

const byCreatedAt = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)

/**
 * @param {IDBDatabase} db
 * @param {object | null} session vault-lock session from lockCrypto.unlock / createLock
 * @param {() => number} now the clock kept entries are timed by
 * @returns {VaultStore}
 */
function makeStore(db, session, now = Date.now) {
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

  // A record sealed under this session that will not open may mean the lock was replaced in
  // another tab: say so.
  async function openOwn(open, rec) {
    try {
      return await open(session, rec)
    } catch (err) {
      const why = lockMismatch(await getMeta('lock'), lockId)
      throw why ? lockedElsewhere(why) : err
    }
  }

  const readKept = (entryId) => run(db, 'kept', 'readonly', (tx) => tx.objectStore('kept').get(entryId))

  async function listKept(index, range) {
    const records = await run(db, 'kept', 'readonly', (tx) => tx.objectStore('kept').index(index).getAll(range))
    if (!encrypted) return { entries: records.sort(newestFirst), unreadable: 0 }
    const results = await Promise.allSettled(records.map((rec) => openKept(session, rec)))
    const entries = results.filter((r) => r.status === 'fulfilled').map((r) => r.value)
    return { entries: entries.sort(newestFirst), unreadable: records.length - entries.length }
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

    async renameVault(id, name) {
      for (;;) {
        const rec = await run(db, 'vaults', 'readonly', (tx) => tx.objectStore('vaults').get(id))
        if (!rec) throw vaultGone()
        const vault = { ...(encrypted ? await openOwn(openVault, rec) : rec), name }
        const record = encrypted ? await sealVault(session, vault) : vault
        let moved = false
        await guardedWrite(db, ['vaults'], lockId, (tx, flags) => requireVault(tx, id, flags, (current) => {
          // Renamed in another tab since it was read: start over.
          if (current.iv !== rec.iv) moved = true
          else tx.objectStore('vaults').put(record)
        }))
        if (!moved) return structuredClone(vault)
      }
    },

    // One transaction, so a vault never loses only part of what it holds. Needs no decryption:
    // a damaged vault can go too.
    async deleteVault(id) {
      await guardedWrite(db, ['vaults', 'notes', 'images', 'kept'], lockId, (tx) => {
        for (const name of ['notes', 'images']) {
          const store = tx.objectStore(name)
          store.index('vaultId').getAllKeys(id).onsuccess = (event) => {
            for (const key of event.target.result) store.delete(key)
          }
        }
        for (const kind of ['deleted', 'version']) deleteKeptWhere(tx, 'vault_kind_at', everyTime(id, kind))
        tx.objectStore('vaults').delete(id)
        tx.objectStore('meta').delete(`backup:${id}`)
      })
      for (const [key, owner] of damaged) if (owner === id) damaged.delete(key)
    },

    // `add`, never `put`: an image is not changed once stored.
    async putImage({ vaultId, name, type, data }) {
      const image = { vaultId, name, type, data }
      const record = encrypted ? await sealImage(session, image) : image
      await guardedWrite(db, ['vaults', 'images'], lockId, (tx, flags) => {
        requireVault(tx, vaultId, flags, () => tx.objectStore('images').add(record))
      })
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

    listTrash: (vaultId) => listKept('vault_kind_at', everyTime(vaultId, 'deleted')),

    listVersions: (noteId) => listKept('note_kind_at', everyTime(noteId, 'version')),

    async restoreNote(entryId) {
      const rec = await readKept(entryId)
      if (rec?.kind !== 'deleted') return null
      const entry = encrypted ? await openOwn(openKept, rec) : rec
      for (let n = 1; ; n += 1) {
        const note = restoredNote(entry.note, n, now())
        const record = encrypted ? await sealNote(session, note) : note
        let gone = false
        const flags = await guardedWrite(db, ['notes', 'kept'], lockId, (tx, flags) => {
          const kept = tx.objectStore('kept')
          const still = kept.get(entryId)
          still.onsuccess = () => {
            // Another tab may have restored or deleted it meanwhile.
            if (still.result === undefined) {
              gone = true
              return
            }
            // It leaves the trash only once the note is written: a path clash must not lose it.
            putOrFlag(tx.objectStore('notes'), record, flags).onsuccess = () => kept.delete(entryId)
          }
        })
        if (gone) return null
        if (!flags.taken) return structuredClone(note)
      }
    },

    async deleteFromTrash(entryIds) {
      await guardedWrite(db, ['kept'], lockId, (tx) => {
        const kept = tx.objectStore('kept')
        for (const id of entryIds) {
          const read = kept.get(id)
          read.onsuccess = () => {
            if (read.result?.kind !== 'deleted') return
            kept.delete(id)
            deleteKeptWhere(tx, 'note_kind_at', everyTime(read.result.noteId, 'version'))
          }
        }
      })
    },

    async clearVersions(noteId) {
      await guardedWrite(db, ['kept'], lockId, (tx) => deleteKeptWhere(tx, 'note_kind_at', everyTime(noteId, 'version')))
    },

    async expireVersions(cutoff) {
      await guardedWrite(db, ['kept'], lockId, (tx) => {
        deleteKeptWhere(tx, 'kind_at', IDBKeyRange.bound(['version', ''], ['version', cutoff], false, true))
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
        const vault = { id: id ?? newId(), name, kind, createdAt: new Date().toISOString() }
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

      async putNote(note, { keepVersion = false } = {}) {
        const path = normalizePath(note.path)
        let stored
        const flags = await guardedWrite(db, ['vaults', 'notes', 'kept'], null, (tx, flags) => {
          requireVault(tx, note.vaultId, flags)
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
              if (!existing) return
              // After the put is queued, so the last save of a closing tab waits for nothing.
              readLastVersion(tx, note.id, (lastAt) => {
                const time = now()
                if (worthKeeping(existing, candidate, { lastAt, force: keepVersion, now: time })) {
                  addVersion(tx, keptEntry(existing, 'version', time))
                }
              })
            }
          }
        })
        if (flags.taken) throw pathTaken(path)
        return stored
      },

      async deleteNote(id) {
        await guardedWrite(db, ['notes', 'kept'], null, (tx) => {
          const store = tx.objectStore('notes')
          const read = store.get(id)
          read.onsuccess = () => {
            if (!read.result) return
            tx.objectStore('kept').add(keptEntry(read.result, 'deleted', now()))
            store.delete(id)
          }
        })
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
      const vault = { id: id ?? newId(), name, kind, createdAt: new Date().toISOString() }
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

    async putNote(note, { keepVersion = false } = {}) {
      const path = normalizePath(note.path)
      let existingRec
      let lastAt
      await run(db, ['notes', 'kept'], 'readonly', (tx) => {
        tx.objectStore('notes').get(note.id).onsuccess = (event) => {
          existingRec = event.target.result
        }
        readLastVersion(tx, note.id, (at) => {
          lastAt = at
        })
      })
      const existing = existingRec ? await openOwn(openNote, existingRec) : null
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
      const time = now()
      const version = existing && worthKeeping(existing, candidate, { lastAt, force: keepVersion, now: time })
        ? await sealKept(session, keptEntry(existing, 'version', time))
        : null
      // Unique vault_pathMac index: a clash means a different note owns this path.
      const flags = await guardedWrite(db, ['vaults', 'notes', 'kept'], lockId, (tx, flags) => {
        requireVault(tx, note.vaultId, flags)
        const store = tx.objectStore('notes')
        const read = store.get(note.id)
        read.onsuccess = () => {
          // `rev` sits beside the sealed blob, so this check needs no decryption.
          if (nextRevision(read.result, note) !== rev) {
            flags.conflict = true
            tx.abort()
            return
          }
          putOrFlag(store, sealed, flags).onsuccess = () => {
            if (version) addVersion(tx, version)
          }
        }
      })
      if (flags.taken) throw pathTaken(path)
      return candidate
    },

    async deleteNote(id) {
      // Sealed again as a trash entry, so the note is opened first; a save in between starts over.
      for (let tries = 0; tries < 5; tries += 1) {
        const rec = await run(db, 'notes', 'readonly', (tx) => tx.objectStore('notes').get(id))
        if (!rec) return
        const entry = await sealKept(session, keptEntry(await openOwn(openNote, rec), 'deleted', now()))
        let moved = false
        await guardedWrite(db, ['notes', 'kept'], lockId, (tx) => {
          const store = tx.objectStore('notes')
          const read = store.get(id)
          read.onsuccess = () => {
            if (!read.result) return
            if (read.result.iv !== rec.iv) {
              moved = true
              return
            }
            tx.objectStore('kept').add(entry)
            store.delete(id)
          }
        })
        if (!moved) return
      }
      throw conflictError()
    },
  }
}

/**
 * Opens the IndexedDB store. With `session`, every record is read and written sealed.
 *
 * @param {{ dbName?: string, indexedDB?: IDBFactory, session?: object, now?: () => number }} [options]
 * @returns {Promise<VaultStore & { encrypted: boolean, lockInfo: () => Promise<null | { autoLockMinutes: number, unlockedBy: string }> }>}
 */
export async function createIndexedDbStore({ dbName = 'rootbook', indexedDB = globalThis.indexedDB, session, now } = {}) {
  const db = await openDb(indexedDB, dbName)
  return makeStore(db, session ?? null, now)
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
