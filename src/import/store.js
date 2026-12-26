// Stores what the readers found. Whatever does not go in is counted, so the dialog can say so.
import { addImage, imageMarkdown } from '../vault/images.js'
import { numberedPath } from '../vault/kept.js'
import { createNote, sanitizeFileName } from '../vault/note.js'
import { freePath } from './markdownFolder.js'

/** Puts a folder read by `readFolder` into a new vault. `onProgress(done, total)` counts files. */
export async function importFolder(store, folder, onProgress = () => {}) {
  const names = new Set((await store.listVaults()).map((v) => v.name))
  let n = 1
  while (names.has(numberedPath(folder.name, n))) n += 1
  const vault = await store.createVault({ name: numberedPath(folder.name, n), kind: 'personal' })
  const total = folder.images.size + folder.notes.length
  let done = 0
  const result = { vault, notes: 0, images: 0, failed: 0 }
  const attempt = async (kind, work) => {
    try {
      await work()
      result[kind] += 1
    } catch {
      result.failed += 1
    }
    done += 1
    onProgress(done, total)
  }

  const stored = new Map()
  for (const [path, file] of folder.images) {
    await attempt('images', async () => stored.set(path, await addImage(store, vault.id, file)))
  }
  for (const { path, body, links } of folder.notes) {
    let text = ''
    let at = 0
    for (const link of links) {
      const name = stored.get(link.path)
      if (!name) continue
      text += body.slice(at, link.from) + imageMarkdown(name, link.caption)
      at = link.to
    }
    await attempt('notes', () => store.putNote(createNote({ vaultId: vault.id, path, body: text + body.slice(at) })))
  }
  return result
}

/** Adds a scan's notes to `folder` ('' is the top) of a vault. Resolves `{ notes, failed }`. */
export async function importScan(store, vaultId, folder, scan) {
  const taken = new Set((await store.listNotes(vaultId)).map((note) => note.path.toLowerCase()))
  const result = { notes: [], failed: 0 }
  for (const { name, body } of scan.notes) {
    const path = `${folder ? `${folder}/` : ''}${sanitizeFileName(name)}.md`
    for (let again = true; again;) {
      again = false
      try {
        result.notes.push(await store.putNote(createNote({ vaultId, path: freePath(path, taken), body })))
      } catch (err) {
        // Taken by a note that is not in the list: a damaged one, or one another tab just made.
        if (err?.code === 'PATH_TAKEN') again = true
        else result.failed += 1
      }
    }
  }
  return result
}
