import { restoreImage } from '../vault/images.js'
import { createNote, normalizePath } from '../vault/note.js'

const KINDS = ['engagement', 'ctf', 'personal']
const FALLBACK_NAME = 'Restored vault'

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isValidDate = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v))

export function buildBackupPayload(vault, notes, images = []) {
  return {
    vault: { name: vault.name, kind: vault.kind, createdAt: vault.createdAt },
    notes: notes.map((n) => ({
      path: n.path,
      body: n.body,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    })),
    ...(images.length > 0 ? { images: images.map(({ name, data }) => ({ name, data })) } : {}),
    exportedAt: new Date().toISOString(),
  }
}

// The name carries only the date: a vault name often names the client.
export function backupFileName(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return `Rootbook backup ${day}.rootbook`
}

export function restoredVaultName(name, existingNames, word = 'restored') {
  const base = typeof name === 'string' ? name.trim() : ''
  if (!base) return FALLBACK_NAME
  const taken = new Set(existingNames)
  if (!taken.has(base)) return base
  let candidate = `${base} (${word})`
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${base} (${word} ${n})`
  return candidate
}

export async function restoreBackup(store, payload, { word } = {}) {
  const source = isObject(payload) ? payload : {}
  const meta = isObject(source.vault) ? source.vault : {}
  const existing = await store.listVaults()
  const vault = await store.createVault({
    name: restoredVaultName(meta.name, existing.map((v) => v.name), word),
    kind: KINDS.includes(meta.kind) ? meta.kind : 'personal',
  })

  const entries = Array.isArray(source.notes) ? source.notes : []
  let restored = 0
  let skipped = 0
  for (const entry of entries) {
    if (!isObject(entry) || typeof entry.path !== 'string' || typeof entry.body !== 'string') {
      skipped += 1
      continue
    }
    try {
      const note = createNote({ vaultId: vault.id, path: normalizePath(entry.path), body: entry.body })
      if (isValidDate(entry.createdAt)) note.createdAt = new Date(entry.createdAt).toISOString()
      await store.putNote(note)
      restored += 1
    } catch {
      skipped += 1
    }
  }
  // A new vault, so images keep their names and the notes need no rewriting.
  let images = 0
  let imagesSkipped = 0
  for (const image of Array.isArray(source.images) ? source.images : []) {
    try {
      await restoreImage(store, vault.id, image)
      images += 1
    } catch {
      imagesSkipped += 1
    }
  }
  return { vault, restored, skipped, images, imagesSkipped }
}
