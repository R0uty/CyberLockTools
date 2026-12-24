import { normalizePath } from './note.js'

const CONFLICT_MESSAGE = 'This note was changed in another tab.'

/** A save based on an old revision, or of a note deleted since it was loaded. */
export function conflictError() {
  const err = new Error(CONFLICT_MESSAGE)
  err.code = 'CONFLICT'
  return err
}

/** The order every store lists notes in, and the order a list patched in place keeps. */
export const byPath = (a, b) => a.path.localeCompare(b.path)

const revOf = (record) => (Number.isInteger(record?.rev) ? record.rev : 0)

/**
 * The revision a save of `note` over `existing` (the stored record, or undefined) is written
 * at, or null when `note` is based on another revision than the stored one.
 */
export function nextRevision(existing, note) {
  if (revOf(note) !== revOf(existing)) return null
  return revOf(existing) + 1
}

/**
 * @typedef {import('./note.js').Note} Note
 *
 * @typedef {Object} Vault
 * @property {string} id
 * @property {string} name
 * @property {'engagement' | 'ctf' | 'personal'} kind
 * @property {string} createdAt ISO timestamp
 *
 * @typedef {{ vaultId: string, name: string, type: string, data: Uint8Array }} StoredImage
 *
 * @typedef {Object} VaultStore
 * @property {'memory' | 'indexeddb'} kind
 * @property {() => Promise<Vault[]>} listVaults sorted by createdAt
 * @property {(input: { name: string, kind: Vault['kind'], id?: string }) => Promise<Vault>} createVault
 * @property {(vaultId: string) => Promise<Note[]>} listNotes sorted by path (locale compare)
 * @property {(id: string) => Promise<Note | null>} getNote
 * @property {(note: Note) => Promise<Note>} putNote upsert; normalizes path, sets updatedAt,
 *   keeps createdAt of an existing record, writes `rev` one above the stored one (1 when new);
 *   rejects with code 'CONFLICT' when `note.rev` (missing = 0) is not the stored rev, or is above 0
 *   for a note that is no longer stored, and with 'PATH_TAKEN' on a path clash in the vault
 * @property {(id: string) => Promise<void>} deleteNote
 * @property {(image: StoredImage) => Promise<void>} putImage adds; an image is never changed, so
 *   a name already in the vault rejects
 * @property {(vaultId: string, name: string) => Promise<StoredImage | null>} getImage
 * @property {(vaultId: string) => Promise<string[]>} listImageNames
 * @property {(vaultId: string, names: string[]) => Promise<void>} deleteImages
 * @property {(key: string) => Promise<any>} getMeta
 * @property {(key: string, value: any) => Promise<void>} setMeta
 */

/** @returns {VaultStore} */
export function createMemoryStore() {
  const vaults = new Map()
  const notes = new Map()
  const images = new Map()
  const imageKey = (vaultId, name) => `${vaultId}/${name}`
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
        .sort(byPath)
        .map((n) => structuredClone(n))
    },

    async getNote(id) {
      const note = notes.get(id)
      return note ? structuredClone(note) : null
    },

    async putNote(note) {
      const path = normalizePath(note.path)
      const rev = nextRevision(notes.get(note.id), note)
      if (rev === null) throw conflictError()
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
        rev,
      }
      notes.set(stored.id, stored)
      return structuredClone(stored)
    },

    async deleteNote(id) {
      notes.delete(id)
    },

    async putImage({ vaultId, name, type, data }) {
      const key = imageKey(vaultId, name)
      if (images.has(key)) throw new Error('This image is already stored.')
      images.set(key, { vaultId, name, type, data: data.slice() })
    },

    async getImage(vaultId, name) {
      const image = images.get(imageKey(vaultId, name))
      return image ? { ...image, data: image.data.slice() } : null
    },

    async listImageNames(vaultId) {
      return [...images.values()].filter((i) => i.vaultId === vaultId).map((i) => i.name)
    },

    async deleteImages(vaultId, names) {
      for (const name of names) images.delete(imageKey(vaultId, name))
    },

    async getMeta(key) {
      return meta.has(key) ? structuredClone(meta.get(key)) : undefined
    },

    async setMeta(key, value) {
      meta.set(key, structuredClone(value))
    },
  }
}
