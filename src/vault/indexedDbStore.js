import { normalizePath } from './note.js'
import { createMemoryStore } from './store.js'

/** @typedef {import('./store.js').VaultStore} VaultStore */

const DB_VERSION = 1

function openDb(factory, dbName) {
  return new Promise((resolve, reject) => {
    const request = factory.open(dbName, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('vaults', { keyPath: 'id' })
      const notes = db.createObjectStore('notes', { keyPath: 'id' })
      notes.createIndex('vault_path', ['vaultId', 'path'], { unique: true })
      notes.createIndex('vaultId', 'vaultId')
      db.createObjectStore('meta')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('IndexedDB open blocked'))
  })
}

/**
 * Runs `work(stores)` in one transaction and resolves with its return value
 * once the transaction has committed. `work` may return a request, whose
 * result is used, or a plain value.
 */
function run(db, storeNames, mode, work) {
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

/**
 * @param {{ dbName?: string, indexedDB?: IDBFactory }} [options]
 * @returns {Promise<VaultStore>}
 */
export async function createIndexedDbStore({ dbName = 'rootbook', indexedDB = globalThis.indexedDB } = {}) {
  const db = await openDb(indexedDB, dbName)

  return {
    kind: 'indexeddb',

    async listVaults() {
      const all = await run(db, 'vaults', 'readonly', (tx) => tx.objectStore('vaults').getAll())
      return all.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
    },

    async createVault({ name, kind, id }) {
      const vault = {
        id: id ?? crypto.randomUUID(),
        name,
        kind,
        createdAt: new Date().toISOString(),
      }
      await run(db, 'vaults', 'readwrite', (tx) => tx.objectStore('vaults').put(vault))
      return structuredClone(vault)
    },

    async listNotes(vaultId) {
      const all = await run(db, 'notes', 'readonly', (tx) =>
        tx.objectStore('notes').index('vaultId').getAll(vaultId),
      )
      return all.sort((a, b) => a.path.localeCompare(b.path))
    },

    async getNote(id) {
      const note = await run(db, 'notes', 'readonly', (tx) => tx.objectStore('notes').get(id))
      return note ?? null
    },

    async putNote(note) {
      const path = normalizePath(note.path)
      let stored
      let taken = false
      await run(db, 'notes', 'readwrite', (tx) => {
        const store = tx.objectStore('notes')
        const read = store.get(note.id)
        read.onsuccess = () => {
          const existing = read.result
          const candidate = {
            ...structuredClone(note),
            path,
            createdAt: existing ? existing.createdAt : note.createdAt,
            updatedAt: new Date().toISOString(),
          }
          const write = store.put(candidate)
          write.onsuccess = () => {
            stored = candidate
          }
          write.onerror = (event) => {
            if (write.error?.name === 'ConstraintError') {
              // Unique vault_path index: a different note owns this path.
              event.preventDefault()
              taken = true
            }
          }
        }
      })
      if (taken) {
        const err = new Error(`Path already exists: ${path}`)
        err.code = 'PATH_TAKEN'
        throw err
      }
      return stored
    },

    async deleteNote(id) {
      await run(db, 'notes', 'readwrite', (tx) => tx.objectStore('notes').delete(id))
    },

    async getMeta(key) {
      return run(db, 'meta', 'readonly', (tx) => tx.objectStore('meta').get(key))
    },

    async setMeta(key, value) {
      await run(db, 'meta', 'readwrite', (tx) => tx.objectStore('meta').put(value, key))
    },
  }
}

/**
 * Opens the IndexedDB store, falling back to the in-memory store when
 * IndexedDB is unavailable or fails to open. Never rejects.
 *
 * @param {{ dbName?: string, indexedDB?: IDBFactory }} [options]
 * @returns {Promise<VaultStore>}
 */
export async function openVaultStore(options) {
  const factory = options && 'indexedDB' in options ? options.indexedDB : globalThis.indexedDB
  if (!factory) return createMemoryStore()
  try {
    return await createIndexedDbStore({ ...options, indexedDB: factory })
  } catch {
    return createMemoryStore()
  }
}
