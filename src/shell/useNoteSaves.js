import { useRef, useState } from 'react'
import { titleFromPath } from '../vault/note.js'
import { conflictPath } from '../vault/conflict.js'
import { showFeedback } from '../utils/feedback'

// How long settleSaves waits for saves before it gives up.
export const LOCK_WAIT_MS = 5000

const withoutDraft = (noteId) => (current) => {
  if (!(noteId in current)) return current
  const { [noteId]: _dropped, ...rest } = current
  return rest
}

// The saves of the shell: what the open note is saving, saves still running for notes already
// closed, drafts of closed notes whose save failed, and copies kept when a save clashes with
// another tab. `activeNoteIdRef` holds the id of the note open in the pane.
export function useNoteSaves({ store, vault, activeNoteIdRef }) {
  // Text of notes whose save failed after they were closed, by note id, as `{ body, rev }`:
  // the revision the text is based on. Restored when the note opens again.
  const [drafts, setDrafts] = useState({})
  const draftsRef = useRef(drafts)
  // Set by the open note: saves pending text and waits for the save in flight.
  const flushRef = useRef(null)
  // Saves and renames still running, including those of notes already closed.
  const writesRef = useRef(new Set())
  // The last of the edits made by editNote, which run one after another; never rejects.
  const editsRef = useRef(Promise.resolve())
  // `noteId:rev` (or `noteId:deleted`) → the conflict copy made for that stored version.
  const conflictCopiesRef = useRef(new Map())

  // Who else may have changed a note.
  const elsewhere = store.kind === 'server' ? 'on another device or tab' : 'in another tab'

  const updateDrafts = (change) => {
    draftsRef.current = change(draftsRef.current)
    setDrafts(draftsRef.current)
  }

  const keepUnsaved = (note, body) => {
    updateDrafts((current) => ({ ...current, [note.id]: { body, rev: note.rev } }))
  }

  const forgetDraft = (noteId) => updateDrafts(withoutDraft(noteId))

  // settleSaves waits for these.
  const track = (promise) => {
    const writes = writesRef.current
    writes.add(promise)
    const done = () => writes.delete(promise)
    promise.then(done, done)
    return promise
  }

  // Text that clashed with a newer version (or a deletion) in another tab is kept as a new
  // note next to it. Resolves with the stored note (or the given one, if deleted) marked
  // `conflict: { copyTitle, deleted }`.
  // Text typed on while a clashing save ran clashes again with the same stored version:
  // it updates the copy already made for that version, with no new notice.
  const keepConflictCopy = async (note) => {
    const stored = await store.getNote(note.id)
    const key = `${note.id}:${stored ? stored.rev : 'deleted'}`
    const earlier = conflictCopiesRef.current.get(key)
    const result = (copyTitle) => ({ ...(stored ?? note), conflict: { copyTitle, deleted: !stored } })
    if (earlier) {
      try {
        const updated = await vault.saveNote({ ...earlier, body: note.body })
        conflictCopiesRef.current.set(key, updated)
        return result(titleFromPath(updated.path))
      } catch {
        // The copy changed or went away meanwhile: make a new one.
      }
    }
    const now = new Date()
    let copy = null
    for (let n = 1; !copy; n += 1) {
      try {
        copy = await vault.createNoteAt(conflictPath(note.path, now, n), note.body, note.vaultId)
      } catch (err) {
        if (err?.code !== 'PATH_TAKEN' || n >= 50) throw err
      }
    }
    conflictCopiesRef.current.set(key, copy)
    const copyTitle = titleFromPath(copy.path)
    const what = stored ? 'changed' : 'deleted'
    showFeedback(`“${titleFromPath(note.path)}” was ${what} ${elsewhere}. Your version was saved as “${copyTitle}”.`, 'error', 8000)
    return result(copyTitle)
  }

  // A save clears the draft only if no newer draft was kept while it ran.
  const saveNote = async (note, options) => {
    const draftAtStart = draftsRef.current[note.id]
    const saved = await track(Promise.resolve().then(() => vault.saveNote(note, options)).catch((err) => {
      if (err?.code !== 'CONFLICT') throw err
      return keepConflictCopy(note)
    }))
    if (draftAtStart !== undefined && draftsRef.current[note.id] === draftAtStart) {
      forgetDraft(note.id)
    }
    return saved
  }

  // Resolves to `{ saved, failed }` as useVault's renameNote does; notes with drafts keep their links.
  const renameNote = (note, path) => track(
    Promise.resolve().then(() => vault.renameNote(note, path, new Set(Object.keys(draftsRef.current)))),
  )

  // Waits until no save is running. A note closed in the middle of a save starts its last one
  // only after that, hence the second look.
  const savesDone = async () => {
    const until = Date.now() + LOCK_WAIT_MS
    let timer
    const timeout = new Promise((resolve) => { timer = setTimeout(resolve, LOCK_WAIT_MS) })
    try {
      do {
        await Promise.race([Promise.allSettled([...writesRef.current]), timeout])
        await new Promise((resolve) => { setTimeout(resolve, 0) })
        if (Date.now() >= until) throw new Error('other changes are still being saved. Try again in a moment.')
      } while (writesRef.current.size > 0)
    } finally {
      clearTimeout(timer)
    }
  }

  // Changes the stored text of a note that is not open: `change(body)` returns the new text, or
  // null when it cannot. One edit at a time, after every running save. A newer version from
  // another tab is read again and changed instead, so this never makes a conflict copy.
  const editNote = (noteId, change) => {
    const edit = editsRef.current.then(async () => {
      await savesDone()
      if (noteId in draftsRef.current) throw new Error('it has text that is not saved yet. Open it first.')
      for (let tries = 1; ; tries += 1) {
        const note = await store.getNote(noteId)
        if (!note) throw new Error('the note was deleted.')
        const body = change(note.body)
        if (body === null) throw new Error('its fields are written in a way Rootbook cannot change safely. Open the note and edit them there.')
        if (body === note.body) return note
        try {
          return await vault.saveNote({ ...note, body })
        } catch (err) {
          if (err?.code !== 'CONFLICT' || tries >= 5) throw err
        }
      }
    })
    editsRef.current = edit.catch(() => {})
    return edit
  }

  // Saves each closed note's draft once; resolves to the titles of those that would not save.
  // The open note's draft is left to its pane, whose text may be newer.
  const saveDrafts = async () => {
    const openId = flushRef.current ? activeNoteIdRef.current : null
    const ids = Object.keys(draftsRef.current).filter((id) => id !== openId)
    const titles = await Promise.all(ids.map(async (id) => {
      const draft = draftsRef.current[id]
      if (draft === undefined) return null
      let note = null
      try {
        note = await store.getNote(id)
        if (!note) {
          // Deleted meanwhile: there is nothing left to restore the draft into.
          forgetDraft(id)
          return null
        }
        // Against the revision the draft was typed on: a newer one makes it a conflict copy.
        await saveNote({ ...note, body: draft.body, rev: draft.rev })
        return null
      } catch {
        return note ? titleFromPath(note.path) : 'Note'
      }
    }))
    return titles.filter((title) => title !== null)
  }

  // Saves pending text, waits for every save in flight, then tries once more to save the
  // drafts of closed notes whose save failed (a reload would drop them), all within
  // LOCK_WAIT_MS. Resolves true when everything saved, `{ unsaved: [titles] }` when only
  // closed-note drafts would not save, else false.
  const settleSaves = async () => {
    const earlier = [...writesRef.current]
    let timer
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), LOCK_WAIT_MS)
    })
    const work = (async () => {
      let flushed
      try {
        flushed = (await flushRef.current?.()) !== false
      } catch {
        flushed = false
      }
      const results = await Promise.allSettled([...earlier, ...writesRef.current, editsRef.current])
      if (!flushed) return false
      // A save that failed just now hands its text over as a draft a moment later.
      await new Promise((resolve) => setTimeout(resolve, 0))
      const unsaved = await saveDrafts()
      if (unsaved.length > 0) return { unsaved }
      return results.every((result) => result.status === 'fulfilled')
    })()
    try {
      return await Promise.race([work, timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  return { drafts, flushRef, keepUnsaved, forgetDraft, saveNote, renameNote, editNote, settleSaves, saveDrafts }
}
