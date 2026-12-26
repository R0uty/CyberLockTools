import { keepCutoff, keptEntry, MAX_VERSIONS, restoredNote, worthKeeping } from './kept.js'
import { normalizePath } from './note.js'
import { newId } from '../utils/browserCrypto.js'

const CONFLICT_MESSAGE = 'This note was changed in another tab.'

/** A save based on an old revision, or of a note deleted since it was loaded. */
export function conflictError() {
  const err = new Error(CONFLICT_MESSAGE)
  err.code = 'CONFLICT'
  return err
}

/** The order the trash and a note's versions are listed in. */
export const newestFirst = (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : (b.note.rev ?? 0) - (a.note.rev ?? 0))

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
 * @typedef {{ id: string, vaultId: string, noteId: string, kind: 'deleted' | 'version', at: string, note: Note }} Kept
 *
 * @typedef {Object} VaultStore
 * @property {'memory' | 'indexeddb'} kind
 * @property {() => Promise<Vault[]>} listVaults sorted by createdAt
 * @property {(input: { name: string, kind: Vault['kind'], id?: string }) => Promise<Vault>} createVault
 * @property {(id: string, name: string) => Promise<Vault>} renameVault rejects with 'VAULT_GONE' when it is not stored
 * @property {(id: string) => Promise<void>} deleteVault for good, with its notes, images, trash,
 *   history and backup time; later writes to it (putNote, putImage) reject with 'VAULT_GONE'
 * @property {(vaultId: string) => Promise<Note[]>} listNotes sorted by path (locale compare)
 * @property {(id: string) => Promise<Note | null>} getNote
 * @property {(note: Note, options?: { keepVersion?: boolean }) => Promise<Note>} putNote upsert; normalizes path, sets updatedAt,
 *   keeps createdAt of an existing record, writes `rev` one above the stored one (1 when new);
 *   rejects with code 'CONFLICT' when `note.rev` (missing = 0) is not the stored rev, or is above 0
 *   for a note that is no longer stored, and with 'PATH_TAKEN' on a path clash in the vault
 *   keeps the text it replaces as a version when `worthKeeping` (kept.js) says so, or always
 *   with `keepVersion`
 * @property {(id: string) => Promise<void>} deleteNote moves the stored note to the trash
 * @property {(vaultId: string) => Promise<{ entries: Kept[], unreadable: number }>} listTrash newest first
 * @property {(entryId: string) => Promise<Note | null>} restoreNote puts a trashed note back under
 *   its id, at `name 2` when its path is taken; null when the entry is gone
 * @property {(entryIds: string[]) => Promise<void>} deleteFromTrash for good, with their versions
 * @property {(noteId: string) => Promise<{ entries: Kept[], unreadable: number }>} listVersions newest first
 * @property {(noteId: string) => Promise<void>} clearVersions
 * @property {(cutoff: string) => Promise<void>} expireVersions deletes versions kept before `cutoff`
 * @property {(image: StoredImage) => Promise<void>} putImage adds; an image is never changed, so
 *   a name already in the vault rejects
 * @property {(vaultId: string, name: string) => Promise<StoredImage | null>} getImage
 * @property {(vaultId: string) => Promise<string[]>} listImageNames
 * @property {(vaultId: string, names: string[]) => Promise<void>} deleteImages
 * @property {(key: string) => Promise<any>} getMeta
 * @property {(key: string, value: any) => Promise<void>} setMeta
 */

/** A write to a vault that was deleted, perhaps in another tab: it would be stored where nobody can see it. */
export function vaultGone() {
  const err = new Error('This vault was deleted.')
  err.code = 'VAULT_GONE'
  return err
}

/** @returns {VaultStore} */
export function createMemoryStore({ now = Date.now } = {}) {
  const vaults = new Map()
  const notes = new Map()
  const kept = new Map()
  const listKept = (match) => ({
    entries: [...kept.values()].filter(match).sort(newestFirst).map((entry) => structuredClone(entry)),
    unreadable: 0,
  })
  const dropKept = (match) => {
    for (const entry of [...kept.values()]) if (match(entry)) kept.delete(entry.id)
  }
  const versionsOf = (noteId) => (entry) => entry.noteId === noteId && entry.kind === 'version'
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
        id: id ?? newId(),
        name,
        kind,
        createdAt: new Date().toISOString(),
      }
      vaults.set(vault.id, vault)
      return structuredClone(vault)
    },

    async renameVault(id, name) {
      const vault = vaults.get(id)
      if (!vault) throw vaultGone()
      vault.name = name
      return structuredClone(vault)
    },

    async deleteVault(id) {
      vaults.delete(id)
      for (const note of [...notes.values()]) if (note.vaultId === id) notes.delete(note.id)
      for (const [key, image] of [...images]) if (image.vaultId === id) images.delete(key)
      dropKept((entry) => entry.vaultId === id)
      meta.delete(`backup:${id}`)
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

    async putNote(note, { keepVersion = false } = {}) {
      if (!vaults.has(note.vaultId)) throw vaultGone()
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
      const time = now()
      const lastAt = listKept(versionsOf(note.id)).entries[0]?.at
      if (existing && worthKeeping(existing, stored, { lastAt, force: keepVersion, now: time })) {
        const entry = keptEntry(existing, 'version', time)
        kept.set(entry.id, entry)
        const over = new Set(listKept(versionsOf(note.id)).entries.slice(MAX_VERSIONS).map((e) => e.id))
        dropKept((e) => versionsOf(note.id)(e) && (over.has(e.id) || e.at < keepCutoff(time)))
      }
      notes.set(stored.id, stored)
      return structuredClone(stored)
    },

    async deleteNote(id) {
      const note = notes.get(id)
      if (!note) return
      const entry = keptEntry(note, 'deleted', now())
      kept.set(entry.id, entry)
      notes.delete(id)
    },

    async listTrash(vaultId) {
      return listKept((entry) => entry.vaultId === vaultId && entry.kind === 'deleted')
    },

    async restoreNote(entryId) {
      const entry = kept.get(entryId)
      if (entry?.kind !== 'deleted') return null
      const taken = new Set([...notes.values()].filter((n) => n.vaultId === entry.vaultId).map((n) => n.path))
      let n = 1
      while (taken.has(restoredNote(entry.note, n, now()).path)) n += 1
      const note = restoredNote(entry.note, n, now())
      notes.set(note.id, note)
      kept.delete(entryId)
      return structuredClone(note)
    },

    async deleteFromTrash(entryIds) {
      for (const id of entryIds) {
        const entry = kept.get(id)
        if (entry?.kind !== 'deleted') continue
        kept.delete(id)
        dropKept(versionsOf(entry.noteId))
      }
    },

    async listVersions(noteId) {
      return listKept(versionsOf(noteId))
    },

    async clearVersions(noteId) {
      dropKept(versionsOf(noteId))
    },

    async expireVersions(cutoff) {
      dropKept((entry) => entry.kind === 'version' && entry.at < cutoff)
    },

    async putImage({ vaultId, name, type, data }) {
      if (!vaults.has(vaultId)) throw vaultGone()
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
