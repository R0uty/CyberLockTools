// Emptying the trash, and which images may go with it. Shell and the trash dialog share these.
import { imageNamesIn } from './images.js'
import { keepCutoff } from './kept.js'

/** Text of every note in the vault and its trash, or null when some of it cannot be read. */
export async function allTexts(store, vaultId) {
  const notes = await store.listNotes(vaultId)
  const trash = await store.listTrash(vaultId)
  if (store.damagedCount?.(vaultId) > 0 || trash.unreadable > 0) return null
  return [...notes, ...trash.entries.map((entry) => entry.note)].map((note) => note.body)
}

/**
 * Deletes trash entries for good, with their notes' versions and the images nothing else uses:
 * no note, nothing left in the trash, none of `texts` (unsaved text). Images stay when anything
 * is unreadable, since it might use them; resolves true in that case.
 */
export async function deleteForever(store, vaultId, entries, { texts = [] } = {}) {
  if (entries.length === 0) return false
  const images = imageNamesIn(entries.map((entry) => entry.note.body).join('\n'))
  await store.deleteFromTrash(entries.map((entry) => entry.id))
  if (images.size === 0) return false
  const left = await allTexts(store, vaultId)
  if (left === null) return true
  const used = imageNamesIn([...left, ...texts].join('\n'))
  await store.deleteImages(vaultId, [...images].filter((name) => !used.has(name)))
  return false
}

/** Removes what is past its 30 days in every vault. */
export async function expireKept(store, { now = Date.now(), texts = [] } = {}) {
  const cutoff = keepCutoff(now)
  await store.expireVersions(cutoff)
  for (const vault of await store.listVaults()) {
    const { entries } = await store.listTrash(vault.id)
    await deleteForever(store, vault.id, entries.filter((entry) => entry.at < cutoff), { texts })
  }
}
