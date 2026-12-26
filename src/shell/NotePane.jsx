import React, { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { relocate } from '../search/relocate.js'
import { sanitizeFileName, titleFromPath } from '../vault/note.js'
import { findEngagements, noteType } from '../vault/engagement.js'
import { IMAGE_ACCEPT, addImage, imageMarkdown, imageNamesIn, imageNearLine } from '../vault/images.js'
import { KEEP_DAYS } from '../vault/kept.js'
import { isAway, outlivesPage } from '../vault/serverStore.js'
import { useNoteImages } from './useNoteImages.js'
import '../styles/shell/shell.css'

const NoteEditor = React.lazy(() => import('../editor/NoteEditor.jsx'))
const ImageEditor = React.lazy(() => import('../image/ImageEditor.jsx'))
const HistoryDialog = React.lazy(() => import('./HistoryDialog.jsx'))

// Kept at module level so a remounted pane does not flash "Loading preview…" once loaded.
let loadedRenderer = null

const loadPreview = () => import('./previewHtml.js').then((mod) => {
  loadedRenderer = mod.renderPreview
  return mod
})

const SAVED = 'Saved'
const SAVING = 'Saving…'
const RESTORED = 'Unsaved changes restored'

function folderOf(path) {
  const index = path.lastIndexOf('/')
  return index === -1 ? '' : path.slice(0, index + 1)
}

const revOf = (note) => (Number.isInteger(note?.rev) ? note.rev : 0)

// `rev` is the revision the opened text is based on: a restored draft's own, else the note's.
function openNote(note, draft, draftRev) {
  const restored = draft !== undefined
  return { id: note.id, body: restored ? draft : note.body, restored, rev: restored && draftRev !== undefined ? draftRev : revOf(note) }
}

// Short: the notice names the copy, and a long status would crowd the Edit/Preview switch.
const CONFLICT_SAVED = 'Conflict copy saved'

const ORIGINAL_KEPT = 'Image edited, but the original is still stored: another note or unsaved text uses it, or a note could not be read. If it shows something secret, remove it there too, then run “Remove unused images”.'

// Only a restored version needs options.
const saveOptions = (pending) => (pending.keep ? [{ keepVersion: true }] : [])

function notSaved(err) {
  return `Not saved: ${err?.message || 'unknown error'}`
}

export default function NotePane({
  note, store, draft, draftRev, onSave, onRename, onDelete, onUnsaved, editorApiRef, onOpenTool, onOpenLink, onOpenReport, linkExists, linkNotes, autosaveMs = 400, reveal, onRevealed, onCursorLine,
  // Above 0 for notes kept on a server: how often text it did not take is sent again.
  retryMs = 0,
  // Deletes an image this note no longer uses; resolves true once it is gone, false when kept.
  onDropImage,
  // Shows a message outside this pane, for when its note is no longer open.
  onNotice,
  // Shell's handle to save now before locking: set to `() => Promise<void>` while mounted.
  flushRef: lockFlushRef,
}) {
  const title = titleFromPath(note.path)
  const [opened, setOpened] = useState(() => openNote(note, draft, draftRev))
  const [syncedPath, setSyncedPath] = useState(note.path)
  const [body, setBody] = useState(opened.body)
  const [name, setName] = useState(title)
  const [mode, setMode] = useState('edit')
  // Only the note a report would be built from: not a root-level one, nor a second in its folder.
  const isEngagementNote = useMemo(
    () => noteType(note) === 'engagement' && findEngagements(linkNotes ?? [note]).some((item) => item.note.id === note.id),
    [note, linkNotes],
  )
  const [status, setStatus] = useState(opened.restored ? RESTORED : SAVED)
  const [renameError, setRenameError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [imageError, setImageError] = useState('')
  // The stored image open in the image editor, if any.
  const [editing, setEditing] = useState(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  // The preview renderer loads on first use; `false` means the load failed.
  const [renderer, setRenderer] = useState(() => loadedRenderer)

  // Reset per-note state while rendering so a new note never flashes the old one.
  if (syncedPath !== note.path) {
    setSyncedPath(note.path)
    setName(title)
  }
  if (opened.id !== note.id) {
    const next = openNote(note, draft, draftRev)
    setOpened(next)
    setBody(next.body)
    setMode('edit')
    setStatus(next.restored ? RESTORED : SAVED)
    setRenameError('')
    setConfirming(false)
    setDeleteError('')
    setImageError('')
    setEditing(null)
    setHistoryOpen(false)
  }

  // The editor handle is shared with Shell when given; the pane needs one either way.
  const localApiRef = useRef(null)
  const apiRef = editorApiRef ?? localApiRef
  const [editorTick, setEditorTick] = useState(0)
  const appliedNonceRef = useRef(null)
  const onRevealedRef = useRef(onRevealed)

  const timerRef = useRef(null)
  const pendingRef = useRef(null)
  const bodyRef = useRef(opened.body)
  const noteRef = useRef(note)
  const onSaveRef = useRef(onSave)
  const onUnsavedRef = useRef(onUnsaved)
  const autosaveRef = useRef(autosaveMs)
  const retryRef = useRef(retryMs)
  const busyRef = useRef(false)
  // The open note's session. Work that started under another session must not touch this one.
  const sessionRef = useRef(null)
  const savingRef = useRef(null)
  // Whether the last save of the open note failed.
  const failedRef = useRef(false)
  const renamingRef = useRef(null)

  useEffect(() => {
    onRevealedRef.current = onRevealed
  })

  // Apply a search hit once: Edit mode first, then the editor handle, then the relocated range.
  useEffect(() => {
    if (!reveal || reveal.noteId !== note.id || appliedNonceRef.current === reveal.nonce) return
    if (mode !== 'edit') {
      // Reveal needs the editor mounted: switch to Edit, and this effect runs again.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMode('edit')
      return
    }
    const api = apiRef.current
    if (!api) return
    appliedNonceRef.current = reveal.nonce
    const text = bodyRef.current.replace(/\r\n?/g, '\n')
    const { from, to } = relocate(text, reveal)
    // A caret on the fence line would drop the tool card for raw YAML: park it just above.
    if (reveal.block) {
      // Back-to-back blocks: the line above is a closing fence, so stay on this block's own start.
      const above = text.slice(text.lastIndexOf('\n', from - 2) + 1, Math.max(from - 1, 0))
      const at = from > 0 && !/^\s*(`{3,}|~{3,})\s*$/.test(above) ? from - 1 : from
      api.selectRange(at, at, { scrollTo: from })
    } else if (reveal.caret) api.selectRange(to, to)
    else api.selectRange(from, to)
    onRevealedRef.current?.(reveal.nonce)
  }, [reveal, note.id, mode, editorTick, apiRef])

  useEffect(() => {
    noteRef.current = note
    onSaveRef.current = onSave
    onUnsavedRef.current = onUnsaved
    autosaveRef.current = autosaveMs
    retryRef.current = retryMs
  })

  const reportUnsaved = (target, text, err) => {
    if (onUnsavedRef.current) onUnsavedRef.current(target, text, err)
    else console.error('Rootbook: could not save note', err)
  }

  // Saves the latest pending body. Held back while a rename or delete is in flight.
  const flush = () => {
    const pending = pendingRef.current
    const session = sessionRef.current
    if (!pending || !session || busyRef.current) return
    pendingRef.current = null
    setStatus(SAVING)
    const prior = savingRef.current
    // `let`, because a save that throws synchronously reaches `finally` before the assignment.
    let saving
    saving = (async () => {
      // One save at a time, each based on the revision the one before it wrote.
      if (prior) await prior
      const target = noteRef.current
      try {
        const saved = await onSaveRef.current({ ...target, body: pending.body, rev: session.rev }, ...saveOptions(pending))
        failedRef.current = false
        if (saved?.conflict) {
          // Kept as a copy; the stored version is shown once nothing else is pending.
          if (sessionRef.current === session) setStatus(CONFLICT_SAVED)
        } else {
          if (Number.isInteger(saved?.rev)) session.rev = saved.rev
          if (sessionRef.current === session && !pendingRef.current) setStatus(SAVED)
        }
      } catch (err) {
        if (sessionRef.current === session) {
          failedRef.current = true
          if (!pendingRef.current) pendingRef.current = pending
          setStatus(notSaved(err))
          if (retryRef.current > 0 && isAway(err)) {
            clearTimeout(timerRef.current)
            timerRef.current = setTimeout(() => flushRef.current(), retryRef.current)
          }
        } else if (!session.handedOff) {
          // The note was closed while this save ran, and no newer text was handed off after it.
          reportUnsaved({ ...target, rev: session.rev }, pending.body, err)
        }
      } finally {
        if (savingRef.current === saving) savingRef.current = null
        if (sessionRef.current === session) adoptRef.current()
      }
    })()
    savingRef.current = saving
  }

  const flushRef = useRef(flush)
  useEffect(() => {
    flushRef.current = flush
  })

  // Shows a newer stored version (saved in another tab) when no text of ours is waiting.
  const adopt = () => {
    const session = sessionRef.current
    const current = noteRef.current
    if (!session || current.id !== session.noteId) return
    if (pendingRef.current || savingRef.current || busyRef.current) return
    if (revOf(current) <= session.rev) return
    session.rev = revOf(current)
    bodyRef.current = current.body
    setBody(current.body)
  }
  const adoptRef = useRef(adopt)
  useEffect(() => {
    adoptRef.current = adopt
  })
  useEffect(() => {
    adoptRef.current()
  }, [note])

  const schedule = () => {
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => flushRef.current(), autosaveRef.current)
  }
  const scheduleRef = useRef(schedule)
  useEffect(() => {
    scheduleRef.current = schedule
  })

  // A layout effect, so the session ends in the same commit that shows the next note.
  // Its cleanup runs on note change or unmount, before the refs above update.
  useLayoutEffect(() => {
    const session = { handedOff: false, noteId: opened.id, rev: opened.rev }
    sessionRef.current = session
    bodyRef.current = opened.body
    busyRef.current = false
    savingRef.current = null
    renamingRef.current = null
    pendingRef.current = opened.restored ? { body: opened.body } : null
    if (opened.restored) scheduleRef.current()
    return () => {
      sessionRef.current = null
      clearTimeout(timerRef.current)
      const pending = pendingRef.current
      pendingRef.current = null
      if (!pending) return
      session.handedOff = true
      const save = onSaveRef.current
      const unsaved = onUnsavedRef.current
      const prior = savingRef.current
      // Against the session's revision, read once the save in flight has written its own.
      const write = (target) => {
        const based = { ...target, rev: session.rev }
        let result
        try {
          result = Promise.resolve(save({ ...based, body: pending.body }, ...saveOptions(pending)))
        } catch (err) {
          result = Promise.reject(err)
        }
        result.catch((err) => {
          if (unsaved) unsaved(based, pending.body, err)
          else console.error('Rootbook: could not save note on close', err)
        })
      }
      // A rename in flight decides the path the text is saved under.
      const renaming = renamingRef.current
      const target = noteRef.current
      if (renaming) renaming.then(write)
      else if (prior) prior.then(() => write(target))
      else write(target)
    }
  }, [opened])

  // Before a lock reloads the page: save any pending text and wait for the save in flight.
  // Resolves true when nothing is left unsaved, false when a save failed (the text stays pending
  // and the note stays marked unsaved). Never rejects.
  const settleRef = useRef(null)
  useEffect(() => {
    const flushForLock = async () => {
      const session = sessionRef.current
      const earlier = savingRef.current
      // A rename holds saves back and decides the path the text lands under.
      if (renamingRef.current) await renamingRef.current
      if (pendingRef.current) {
        clearTimeout(timerRef.current)
        flushRef.current()
      }
      await earlier
      await savingRef.current
      // A note closed meanwhile handed its text to Shell, which tracks that save itself.
      return sessionRef.current !== session || !pendingRef.current
    }
    settleRef.current = flushForLock
    if (!lockFlushRef) return undefined
    lockFlushRef.current = flushForLock
    return () => {
      if (lockFlushRef.current === flushForLock) lockFlushRef.current = null
    }
  }, [lockFlushRef])

  // React does not unmount on reload or tab close, so save the pending body as the page goes away.
  useEffect(() => {
    const flushNow = () => {
      if (!pendingRef.current) return
      clearTimeout(timerRef.current)
      flushRef.current()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow()
    }
    // A server may not get the text before the page is gone: ask first when that is likely.
    const onBeforeUnload = (event) => {
      if (retryRef.current === 0) return
      const behind = pendingRef.current && (savingRef.current || failedRef.current)
      const large = (pendingRef.current || savingRef.current) && !outlivesPage(bodyRef.current)
      if (behind || large) event.preventDefault()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flushNow)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flushNow)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [])

  const handleBodyChange = (next) => {
    bodyRef.current = next
    setBody(next)
    setStatus(SAVING)
    // `keep`, from restoring a version, lasts until a save has gone through.
    pendingRef.current = { ...pendingRef.current, body: next }
    schedule()
  }

  const images = useNoteImages(store, note.vaultId, body)
  const fileInputRef = useRef(null)

  // Stores the images first, then writes their Markdown where the cursor is.
  const addImages = async (files) => {
    const api = apiRef.current
    const { vaultId } = note
    setImageError('')
    const added = []
    let problem = ''
    for (const file of files) {
      try {
        const name = await addImage(store, vaultId, file)
        added.push({ name, text: imageMarkdown(name, file.name) })
      } catch (err) {
        problem = `Could not add image: ${err?.name === 'QuotaExceededError' ? 'this browser is out of storage space' : err?.message || 'unknown error'}`
      }
    }
    if (added.length > 0) {
      if (api && apiRef.current === api) {
        api.insertText(added.map((image) => image.text).join('\n\n'))
        api.focus()
      } else {
        // The editor closed meanwhile: nothing would point at them.
        await store.deleteImages(vaultId, added.map((image) => image.name)).catch(() => {})
        problem = 'Image not added: the editor closed before it was stored. Add it again.'
      }
    }
    if (problem) setImageError(problem)
  }

  const cursorLineRef = useRef(1)
  const hasImages = useMemo(() => imageNamesIn(body).size > 0, [body])

  // Stores the edited image under a new name, points the note at it, saves the note, and only
  // then deletes the original. Any failure before that leaves the note and the original alone.
  const saveEdited = async (blob) => {
    const api = apiRef.current
    const { vaultId } = note
    const original = editing
    const session = sessionRef.current
    let name
    try {
      name = await addImage(store, vaultId, blob)
    } catch (err) {
      throw err?.name === 'QuotaExceededError' ? new Error('This browser is out of storage space.') : err
    }
    if (!api || apiRef.current !== api || api.replaceAll(original, name) === 0) {
      await store.deleteImages(vaultId, [name]).catch(() => {})
      throw new Error('The note no longer shows this image, so nothing was changed.')
    }
    setEditing(null)
    setImageError('')
    const saved = await settleRef.current?.()
    const gone = saved !== false && await onDropImage?.(vaultId, original)
    if (gone) images.forget(original)
    // Never lost: this may be the only word that something secret is still stored.
    else if (sessionRef.current === session) setImageError(ORIGINAL_KEPT)
    else onNotice?.(`“${title}”: ${ORIGINAL_KEPT}`)
  }

  // Saved at once, asking the store to keep the text it replaces as a version.
  const restoreVersion = async (text) => {
    const session = sessionRef.current
    if ((await settleRef.current?.()) === false) return false
    if (sessionRef.current !== session) return true
    setHistoryOpen(false)
    handleBodyChange(text)
    pendingRef.current = { body: text, keep: true }
    clearTimeout(timerRef.current)
    flushRef.current()
    return true
  }

  // Saved first, so the list includes the version that save may keep.
  const openHistory = async () => {
    const session = sessionRef.current
    await settleRef.current?.()
    if (sessionRef.current === session) setHistoryOpen(true)
  }

  const commitRename = () => {
    const value = name.trim()
    if (busyRef.current || !value || value === title) {
      setName(title)
      return
    }
    const session = sessionRef.current
    const isOpen = () => sessionRef.current === session
    const before = noteRef.current
    const startBody = bodyRef.current
    const newPath = `${folderOf(note.path)}${sanitizeFileName(value)}.md`
    clearTimeout(timerRef.current)
    busyRef.current = true
    setRenameError('')
    // Resolves with the note to save under: renamed on success, unchanged on failure. Never rejects.
    const run = async () => {
      // A save still running would land after the rename and write the old path back.
      if (savingRef.current) await savingRef.current
      const latestBody = isOpen() ? bodyRef.current : startBody
      try {
        const renamed = await onRename({ ...before, body: latestBody, rev: session.rev }, newPath)
        if (Number.isInteger(renamed?.rev)) session.rev = renamed.rev
        const after = { ...before, ...(renamed || {}), path: newPath }
        if (isOpen()) noteRef.current = after
        return after
      } catch (err) {
        if (isOpen()) {
          setName(title)
          setRenameError(
            err?.code === 'PATH_TAKEN'
              ? 'A note with that name already exists'
              : `Could not rename: ${err?.message || 'unknown error'}`,
          )
        }
        return before
      } finally {
        if (isOpen()) {
          busyRef.current = false
          if (pendingRef.current) schedule()
        }
      }
    }
    const renaming = run()
    renamingRef.current = renaming
    renaming.then(() => {
      if (renamingRef.current === renaming) renamingRef.current = null
    })
  }

  const confirmDelete = async () => {
    const session = sessionRef.current
    const isOpen = () => sessionRef.current === session
    setDeleteError('')
    // Saved first, so the trash holds the latest text.
    const saved = await settleRef.current?.()
    if (!isOpen()) return
    if (saved === false) {
      setDeleteError('Not deleted: your latest text could not be saved, and the trash would hold an older copy.')
      setConfirming(false)
      return
    }
    clearTimeout(timerRef.current)
    busyRef.current = true
    try {
      await onDelete(note)
      if (isOpen()) pendingRef.current = null
    } catch (err) {
      if (!isOpen()) return
      setDeleteError(`Could not delete: ${err?.message || 'unknown error'}`)
      setConfirming(false)
      if (pendingRef.current) {
        setStatus(SAVING)
        schedule()
      }
    } finally {
      if (isOpen()) busyRef.current = false
    }
  }

  useEffect(() => {
    if (mode !== 'preview' || renderer) return undefined
    let live = true
    loadPreview().then(
      (mod) => { if (live) setRenderer(() => mod.renderPreview) },
      () => { if (live) setRenderer(false) },
    )
    return () => { live = false }
  }, [mode, renderer])

  const previewHtml = useMemo(
    () => (mode === 'preview' && renderer ? renderer(body, { resolve: linkExists, imageUrl: images.urlFor }) : ''),
    [mode, body, renderer, linkExists, images.urlFor],
  )

  const openPreviewLink = (event) => {
    const link = event.target.closest?.('.rb-wikilink')
    if (!link || !onOpenLink) return
    event.preventDefault()
    onOpenLink(link.dataset.link)
  }
  const onPreviewKeyDown = (event) => {
    if (event.key === 'Enter') openPreviewLink(event)
  }

  return (
    <section className="rb-note" aria-label="Note">
      <header className="rb-note__header">
        <input
          className="rb-note__title"
          aria-label="Note name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={commitRename}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitRename()
            else if (event.key === 'Escape') setName(title)
          }}
        />
        <div className="rb-note__toolbar">
          <div className="rb-note__modes">
            <button type="button" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>
              Edit
            </button>
            <button type="button" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>
              Preview
            </button>
          </div>
          {store && mode === 'edit' && (
            <>
              <button type="button" onClick={() => fileInputRef.current?.click()}>Add image</button>
              {hasImages && (
                <button type="button" onClick={() => setEditing(imageNearLine(body, cursorLineRef.current))}>Edit image</button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept={IMAGE_ACCEPT}
                multiple
                hidden
                aria-label="Image files"
                onChange={(event) => {
                  const files = [...event.target.files]
                  // So the same file can be picked again.
                  event.target.value = ''
                  if (files.length > 0) addImages(files)
                }}
              />
            </>
          )}
          {store && <button type="button" onClick={openHistory}>History</button>}
          {isEngagementNote && (
            <button type="button" onClick={() => onOpenReport?.(note.id)}>Open report</button>
          )}
          <span className="rb-note__status" aria-live="polite">{status}</span>
          {confirming ? (
            <span className="rb-note__confirm" role="group" aria-label="Confirm delete">
              <span>{`Move ${title} to the trash? It stays there for ${KEEP_DAYS} days.`}</span>
              <button type="button" onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="rb-note__danger" onClick={confirmDelete}>Delete</button>
            </span>
          ) : (
            <button type="button" className="rb-note__delete" onClick={() => setConfirming(true)}>
              Delete note
            </button>
          )}
        </div>
        {renameError && <p className="rb-note__error" role="alert">{renameError}</p>}
        {imageError && <p className="rb-note__error" role="alert">{imageError}</p>}
        {deleteError && <p className="rb-note__error" role="alert">{deleteError}</p>}
      </header>
      {mode === 'edit' ? (
        <Suspense fallback={<p className="rb-note__loading">Loading editor…</p>}>
          <NoteEditor
            key={note.id}
            value={body}
            onChange={handleBodyChange}
            apiRef={apiRef}
            onReady={() => setEditorTick((n) => n + 1)}
            onOpenTool={onOpenTool}
            onOpenLink={onOpenLink}
            onCursorLine={(line, text) => {
              cursorLineRef.current = line
              onCursorLine?.(note.id, line, text)
            }}
            linkNotes={linkNotes}
            onImages={store ? addImages : undefined}
            imageUrl={images.urlFor}
            label="Note text"
          />
        </Suspense>
      ) : renderer === false ? (
        <p className="rb-note__error" role="alert">Preview could not be loaded</p>
      ) : !renderer ? (
        <p className="rb-note__loading">Loading preview…</p>
      ) : (
        <div className="rb-note__preview" onClick={openPreviewLink} onKeyDown={onPreviewKeyDown} dangerouslySetInnerHTML={{ __html: previewHtml }} />
      )}
      {historyOpen && (
        <Suspense fallback={null}>
          <HistoryDialog store={store} note={note} title={title} settle={() => settleRef.current?.()} onRestore={restoreVersion} onClose={() => setHistoryOpen(false)} />
        </Suspense>
      )}
      {editing && (
        <Suspense fallback={null}>
          <ImageEditor store={store} vaultId={note.vaultId} name={editing} onSave={saveEdited} onClose={() => setEditing(null)} />
        </Suspense>
      )}
    </section>
  )
}
