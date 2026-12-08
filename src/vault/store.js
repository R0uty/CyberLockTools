import { normalizePath } from './note.js'

/**
 * @typedef {import('./note.js').Note} Note
 *
 * @typedef {Object} Vault
 * @property {string} id
 * @property {string} name
 * @property {'engagement' | 'ctf' | 'personal'} kind
 * @property {string} createdAt ISO timestamp
 *
 * @typedef {Object} VaultStore
 * @property {'memory' | 'indexeddb'} kind
 * @property {() => Promise<Vault[]>} listVaults sorted by createdAt
 * @property {(input: { name: string, kind: Vault['kind'], id?: string }) => Promise<Vault>} createVault
 * @property {(vaultId: string) => Promise<Note[]>} listNotes sorted by path (locale compare)
 * @property {(id: string) => Promise<Note | null>} getNote
 * @property {(note: Note) => Promise<Note>} putNote upsert; normalizes path, sets updatedAt,
 *   keeps createdAt of an existing record; rejects with code 'PATH_TAKEN' on a path clash in the vault
 * @property {(id: string) => Promise<void>} deleteNote
 * @property {(key: string) => Promise<any>} getMeta
 * @property {(key: string, value: any) => Promise<void>} setMeta
 */

/** @returns {VaultStore} */
export function createMemoryStore() {
  const vaults = new Map()
  const notes = new Map()
  const meta = new Map()

  return {
    kind: 'memory',

    async listVaults() {
      return [...vaults.values()]
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
        .map((v) => structuredClone(v))
    },

    async createVault({ name, kind, id }) {
      const vault = {
        id: id ?? crypto.randomUUID(),
        name,
        kind,
        createdAt: new Date().toISOString(),
      }
      vaults.set(vault.id, vault)
      return structuredClone(vault)
    },

    async listNotes(vaultId) {
      return [...notes.values()]
        .filter((n) => n.vaultId === vaultId)
        .sort((a, b) => a.path.localeCompare(b.path))
        .map((n) => structuredClone(n))
    },

    async getNote(id) {
      const note = notes.get(id)
      return note ? structuredClone(note) : null
    },

    async putNote(note) {
      const path = normalizePath(note.path)
      for (const other of notes.values()) {
        if (other.id !== note.id && other.vaultId === note.vaultId && other.path === path) {
          const err = new Error(`Path already exists: ${path}`)
          err.code = 'PATH_TAKEN'
          throw err
        }
      }
      const existing = notes.get(note.id)
      const stored = {
        ...structuredClone(note),
        path,
        createdAt: existing ? existing.createdAt : note.createdAt,
        updatedAt: new Date().toISOString(),
      }
      notes.set(stored.id, stored)
      return structuredClone(stored)
    },

    async deleteNote(id) {
      notes.delete(id)
    },

    async getMeta(key) {
      return meta.has(key) ? structuredClone(meta.get(key)) : undefined
    },

    async setMeta(key, value) {
      meta.set(key, structuredClone(value))
    },
  }
}
