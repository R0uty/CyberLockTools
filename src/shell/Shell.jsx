import React, { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
// Legacy styles and tokens first: the components below pull in shell.css, which must come after App.css.
import '../styles/app/App.css'
import '../styles/shell/tokens.css'
import FileTree from './FileTree.jsx'
import NotePane from './NotePane.jsx'
import SidePane from './SidePane.jsx'
import TabBar from './TabBar.jsx'
import LegacyView from './LegacyView.jsx'
import TabErrorBoundary from './TabErrorBoundary.jsx'
import CommandPalette from './CommandPalette.jsx'
import ThemeSwitch from './ThemeSwitch.jsx'
import { setTheme } from './theme.js'
import { flowTemplate, flowToolSlugs } from '../vault/flowTemplates.js'
import { blockTextFor, buildCommands, LIBRARY, VIEW_LABELS } from './palette.js'
import { useVault } from './useVault.js'
import { loadWorkspace, saveWorkspace, tabKey, workspaceReducer } from './workspace.js'
import { parseFrontmatter, sanitizeFileName, titleFromPath } from '../vault/note.js'
import { resolveLink } from '../vault/links.js'
import { engagementFolderName, engagementFor, engagementTemplate, findEngagements, findingTemplate } from '../vault/engagement.js'
import { titleForSlug } from '../blocks/toolSlugs.js'
import { announceLockChange, notSavedMessage, onLockChange, onLockSettings, startAutoLock } from '../vault/lockSession.js'
import { showFeedback } from '../utils/feedback'
import { conflictPath } from '../vault/conflict.js'
import '../styles/shell/shell.css'

const ReportView = lazy(() => import('../report/ReportView.jsx'))
const SearchPanel = lazy(() => import('./SearchPanel.jsx'))
const GraphView = lazy(() => import('../graph/GraphView.jsx'))
const BackupDialog = lazy(() => import('../backup/BackupDialog.jsx'))
const LockDialog = lazy(() => import('../vault/LockDialog.jsx'))

const NEW_VAULT = '__new_vault__'

const byCreatedAt = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)

function errorText(err, fallback) {
  return err?.message || fallback
}

// Reloading drops every decrypted copy: React state, the editor, search and graph caches.
const reloadPage = () => window.location.reload()

// How long locking waits for saves before it gives up.
const LOCK_WAIT_MS = 5000
const NOT_LOCKED = 'Could not save your changes, so Rootbook did not lock. Try again.'
const DAMAGED = 'Some notes could not be decrypted and are hidden.'
const KEY_UNSAVED = 'Save your new recovery key first, so Rootbook did not lock.'

export default function Shell({ store, storageKind, reload = reloadPage, initialLockMode = null }) {
  const encrypted = Boolean(store.encrypted)
  // Only the IndexedDB store can be locked; the memory store has no lockInfo.
  const canLock = typeof store.lockInfo === 'function'
  const [workspace, dispatch] = useReducer(workspaceReducer, undefined, () => loadWorkspace())
  const [vaults, setVaults] = useState(null)
  const [vaultsError, setVaultsError] = useState(null)
  // Which lock dialog is open: null, 'setup', 'manage', or 'change' (after a recovery-key
  // unlock, so the dialog opens at once and asks for a new passphrase).
  const [lockMode, setLockMode] = useState(canLock ? initialLockMode : null)
  // Bumped when this tab or another changes a lock setting, so the auto-lock timer restarts with it.
  const [lockInfoNonce, setLockInfoNonce] = useState(0)
  // Set by the open note: saves pending text and waits for the save in flight.
  const flushRef = useRef(null)
  // Saves and renames still running, including those of notes already closed.
  const writesRef = useRef(new Set())
  const lockingRef = useRef(false)
  // True while the lock dialog shows a new recovery key not yet marked saved (the old key no
  // longer works): auto-lock pauses and Lock now refuses, so a reload cannot lose it.
  const [lockHeld, setLockHeld] = useState(false)
  const lockHeldRef = useRef(false)
  // null, 'backup' or 'restore': which backup dialog is open.
  const [backupMode, setBackupMode] = useState(null)
  const [newVaultOpen, setNewVaultOpen] = useState(false)
  const [newVaultName, setNewVaultName] = useState('')
  const [shellError, setShellError] = useState(null)
  // Inline form under the vault picker: `{ kind: 'engagement' }` asks for a client name,
  // `{ kind: 'finding' | 'report' }` asks which engagement. Null when closed.
  const [formState, setEngagementForm] = useState(null)
  const [clientName, setClientName] = useState('')
  const [chosenEngagement, setChosenEngagement] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  // Text of notes whose save failed after they were closed, by note id. Restored when the note opens again.
  const [drafts, setDrafts] = useState({})
  const draftsRef = useRef(drafts)
  const conflictCopiesRef = useRef(new Map())
  // `{ canInsert }` while the command palette is open, else null.
  const [palette, setPalette] = useState(null)
  const paletteOpenRef = useRef(false)
  // True while the lock or backup dialog is open.
  const modalOpenRef = useRef(false)
  const returnFocusRef = useRef(null)
  // Set by the open note's editor: `{ insertText, focus }`.
  const editorApiRef = useRef(null)
  // Search lives here for the session: it survives vault switches, not reloads.
  const [search, setSearch] = useState({ open: false, query: '', matchCase: false, focusNonce: 0 })
  const searchOpenerRef = useRef(null)
  const leftRef = useRef(null)
  // The hit to select in a note: `{ noteId, from, to, text, line, nonce }`; cleared once applied.
  const [reveal, setReveal] = useState(null)
  const revealNonceRef = useRef(0)

  const loadVaults = useCallback(() => (
    Promise.resolve()
      .then(() => store.listVaults())
      .then(
        (list) => {
          setVaults([...list].sort(byCreatedAt))
          setVaultsError(null)
        },
        (err) => {
          setVaults([])
          setVaultsError(errorText(err, 'Could not load vaults'))
        },
      )
  ), [store])

  useEffect(() => {
    loadVaults()
  }, [loadVaults])

  const openVault = vaults
    ? vaults.find((vault) => vault.id === workspace.vaultId) ?? vaults[0] ?? null
    : null
  const vaultId = openVault?.id ?? null

  useEffect(() => {
    if (vaultId && vaultId !== workspace.vaultId) dispatch({ type: 'setVault', vaultId })
  }, [vaultId, workspace.vaultId])

  const vault = useVault(store, vaultId)
  const { notes, loading: notesLoading, error: notesError } = vault

  // Prune only once notes are loaded for the vault the workspace points at.
  useEffect(() => {
    if (!vaultId || vaultId !== workspace.vaultId || notesLoading || notesError) return
    dispatch({ type: 'pruneNotes', existingIds: notes.map((note) => note.id) })
  }, [notes, notesLoading, notesError, vaultId, workspace.vaultId])

  useEffect(() => {
    saveWorkspace(workspace)
  }, [workspace])

  // An encrypted store skips records that will not open; say so once per page.
  const damagedShownRef = useRef(false)
  useEffect(() => {
    if (damagedShownRef.current || typeof store.damagedCount !== 'function' || !(store.damagedCount() > 0)) return
    damagedShownRef.current = true
    showFeedback(DAMAGED, 'error')
  }, [store, vaults, notes])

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
      const results = await Promise.allSettled([...earlier, ...writesRef.current])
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
          updateDrafts(withoutDraft(id))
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

  // Saves what was just typed, tells other tabs, then reloads into the unlock screen.
  // Lock now stays open when a save fails or takes too long, so no text is dropped;
  // auto-lock (`force`) locks after the bounded wait whatever happened.
  const lockNow = async ({ force = false } = {}) => {
    if (lockingRef.current) return
    if (lockHeldRef.current) {
      if (!force) showFeedback(KEY_UNSAVED, 'error')
      return
    }
    lockingRef.current = true
    const saved = await settleSaves()
    if (saved !== true && !force) {
      lockingRef.current = false
      showFeedback(saved?.unsaved ? notSavedMessage(saved.unsaved, 'lock') : NOT_LOCKED, 'error')
      return
    }
    announceLockChange()
    reload()
  }

  // "Back up vault first" in the lock dialog: close it and open the backup dialog.
  const openBackupFromLock = () => {
    setLockMode(null)
    setBackupMode('backup')
  }

  const reloadRef = useRef(reload)
  const lockNowRef = useRef(null)
  useEffect(() => {
    reloadRef.current = reload
    lockNowRef.current = lockNow
    lockHeldRef.current = lockHeld
    modalOpenRef.current = Boolean(lockMode || backupMode)
  })

  // Another tab locked, or turned the lock on or off: reload so this tab never writes in the old
  // mode. Its own pending saves get the bounded wait first; it reloads whatever happened, and
  // never announces again (that would bounce between tabs).
  // While a new recovery key is unsaved the reload waits (pendingFollowRef) until it is released:
  // the old key no longer works, so reloading now would lose the only copy of the new one.
  const followRef = useRef(null)
  const followingRef = useRef(false)
  const pendingFollowRef = useRef(false)
  useEffect(() => {
    followRef.current = async () => {
      if (lockHeldRef.current) {
        pendingFollowRef.current = true
        return
      }
      if (followingRef.current) return
      followingRef.current = true
      lockingRef.current = true
      try {
        await settleSaves()
      } catch {
        // Reload anyway: the lock changed under this tab.
      }
      reloadRef.current()
    }
  })
  useEffect(() => onLockChange(() => followRef.current?.()), [])
  useEffect(() => {
    if (lockHeld || !pendingFollowRef.current) return
    pendingFollowRef.current = false
    followRef.current?.()
  }, [lockHeld])
  // Another tab changed the passphrase, recovery key or auto-lock time: the vault secret is the
  // same, so keep running and only restart the auto-lock timer with the stored time.
  useEffect(() => onLockSettings(() => setLockInfoNonce((n) => n + 1)), [])

  useEffect(() => {
    // Paused while a new recovery key is unsaved; a fresh timer starts once it is released.
    if (!encrypted || typeof store.lockInfo !== 'function' || lockHeld) return undefined
    let live = true
    let stop = () => {}
    store.lockInfo().then(
      (info) => {
        if (!live) return
        stop = startAutoLock({
          minutes: info?.autoLockMinutes ?? 0,
          onIdle: () => {
            if (!lockHeldRef.current) lockNowRef.current?.({ force: true })
          },
        })
      },
      () => {},
    )
    return () => {
      live = false
      stop()
    }
  }, [store, encrypted, lockInfoNonce, lockHeld])

  const notesById = useMemo(() => new Map(notes.map((note) => [note.id, note])), [notes])

  const titles = useMemo(() => {
    const result = {}
    for (const tab of workspace.tabs) {
      const key = tabKey(tab)
      if (tab.kind === 'note') {
        const note = notesById.get(tab.noteId)
        result[key] = note ? titleFromPath(note.path) : 'Note'
      } else if (tab.kind === 'report') {
        const note = notesById.get(tab.engagementId)
        const client = note ? String(parseFrontmatter(note.body).data.client ?? '').trim() : ''
        const folder = note?.path.includes('/') ? note.path.slice(0, note.path.lastIndexOf('/')).split('/').pop() : ''
        result[key] = `Report: ${client || folder || 'Engagement'}`
      } else if (tab.kind === 'tool') {
        result[key] = tab.title
      } else if (tab.kind === 'graph') {
        result[key] = 'Graph'
      } else {
        result[key] = VIEW_LABELS[tab.view] ?? tab.view
      }
    }
    return result
  }, [workspace.tabs, notesById])

  const activeTab = workspace.tabs.find((tab) => tabKey(tab) === workspace.activeKey) ?? null
  const activeNote = activeTab?.kind === 'note' ? notesById.get(activeTab.noteId) ?? null : null
  const activeNoteIdRef = useRef(null)
  useEffect(() => {
    activeNoteIdRef.current = activeNote?.id ?? null
  })

  const openTab = useCallback((tab) => {
    dispatch({ type: 'open', tab })
    setDrawerOpen(false)
  }, [])

  const openNote = (noteId) => openTab({ kind: 'note', noteId })
  const openGraph = () => {
    // Already on the Graph tab: leave its focus alone.
    if (activeTab?.kind === 'graph') return openTab(activeTab)
    openTab({ kind: 'graph', focusId: activeTab?.kind === 'note' ? activeTab.noteId : null })
  }

  const openToolBySlug = useCallback((slug) => {
    const title = titleForSlug(slug)
    if (title) openTab({ kind: 'tool', title })
  }, [openTab])

  const closePalette = useCallback(() => {
    paletteOpenRef.current = false
    setPalette(null)
    const previous = returnFocusRef.current
    returnFocusRef.current = null
    if (previous?.isConnected) previous.focus()
  }, [])

  const openSearch = () => {
    if (!vaultId) return
    if (window.matchMedia?.('(max-width: 699px)').matches) setDrawerOpen(true)
    const active = document.activeElement
    // A one-line selection in the focused editor becomes the query (also when already open).
    const inEditor = Boolean(active?.closest?.('.cm-editor'))
    const seed = inEditor ? (editorApiRef.current?.selectedText?.() ?? '').trim() : ''
    if (!search.open) searchOpenerRef.current = active
    // The panel focuses its field from focusNonce once it is visible (the drawer opens in the same commit).
    setSearch((current) => ({
      ...current, open: true, query: seed || current.query, focusNonce: current.focusNonce + 1,
    }))
  }
  const openSearchRef = useRef(openSearch)
  useEffect(() => {
    openSearchRef.current = openSearch
  })

  const closeSearch = () => {
    const opener = searchOpenerRef.current
    searchOpenerRef.current = null
    setSearch((current) => ({ ...current, open: false }))
    if (opener?.isConnected) opener.focus()
  }

  const openHit = (noteId, hit) => {
    if (!notesById.has(noteId)) return
    revealNonceRef.current += 1
    setReveal({ noteId, from: hit.from, to: hit.to, text: hit.text, line: hit.line, block: Boolean(hit.block), nonce: revealNonceRef.current })
    openTab({ kind: 'note', noteId })
  }

  // A pending reveal never outlives its note being the open one.
  if (reveal && !(activeTab?.kind === 'note' && activeTab.noteId === reveal.noteId)) setReveal(null)

  const onRevealed = useCallback((nonce) => {
    setReveal((current) => (current?.nonce === nonce ? null : current))
  }, [])

  // Capture phase, so Ctrl/Cmd+K reaches the palette before the editor or the browser handles it.
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && String(event.key ?? '').toLowerCase() === 'f') {
        event.preventDefault()
        if (!paletteOpenRef.current) openSearchRef.current()
        return
      }
      // Ctrl+Shift+K and Ctrl+Alt+K belong to the editor and the browser.
      if (event.shiftKey || event.altKey) return
      if (!(event.ctrlKey || event.metaKey) || String(event.key ?? '').toLowerCase() !== 'k') return
      // Never over a modal dialog: its own steps must finish first (e.g. saving a recovery key).
      if (modalOpenRef.current && !paletteOpenRef.current) return
      event.preventDefault()
      if (paletteOpenRef.current) {
        closePalette()
        return
      }
      paletteOpenRef.current = true
      returnFocusRef.current = document.activeElement
      setPalette({ canInsert: Boolean(editorApiRef.current) })
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [closePalette])

  // A form opened in another vault is not shown.
  const engagementForm = formState?.vaultId === vaultId ? formState : null
  const engagements = useMemo(() => findEngagements(notes), [notes])
  const activeEngagement = useMemo(() => {
    if (activeTab?.kind === 'report') return engagements.find((item) => item.note.id === activeTab.engagementId) ?? null
    return activeNote ? engagementFor(activeNote.id, notes) : null
  }, [activeNote, activeTab, engagements, notes])

  // The inline form closes on its own; focus goes back to whatever opened it.
  const formOpenerRef = useRef(null)
  const showForm = (form) => {
    if (!formOpenerRef.current) formOpenerRef.current = document.activeElement
    setEngagementForm({ ...form, vaultId })
  }
  const closeForm = () => {
    const opener = formOpenerRef.current
    formOpenerRef.current = null
    setEngagementForm(null)
    if (opener?.isConnected) opener.focus()
  }


  // The first free `<folder>/<name>.md`, then `<name> 2.md`, and so on; creates and opens it.
  const createFree = async (folderFor, name, body) => {
    const taken = new Set((await vault.refresh()).map((n) => n.path.toLowerCase()))
    for (let n = 1; ; n += 1) {
      const path = folderFor(n) + `${name}.md`
      if (taken.has(path.toLowerCase())) continue
      try {
        const note = await vault.createNoteAt(path, body)
        openNote(note.id)
        return
      } catch (err) {
        if (err?.code !== 'PATH_TAKEN') throw err
        taken.add(path.toLowerCase())
      }
    }
  }

  const createEngagement = async (client) => {
    setShellError(null)
    try {
      const date = new Date()
      const folder = engagementFolderName(client, date)
      await createFree((n) => `${n === 1 ? folder : `${folder} ${n}`}/`, 'Engagement', engagementTemplate({ client, date }))
    } catch (err) {
      setShellError(`Could not create engagement: ${errorText(err, 'unknown error')}`)
    }
  }

  const createFinding = async (engagement) => {
    setShellError(null)
    try {
      await createFree(() => `${engagement.folder}/`, 'New finding', findingTemplate())
    } catch (err) {
      setShellError(`Could not create finding: ${errorText(err, 'unknown error')}`)
    }
  }

  const openEngagementTarget = (kind, engagement) => {
    if (kind === 'finding') createFinding(engagement)
    else openTab({ kind: 'report', engagementId: engagement.note.id })
  }

  // New finding and Open report share a target rule: the open note's engagement, the only one, or a pick.
  const targetEngagement = (kind) => {
    if (!vaultId) return
    setShellError(null)
    const target = activeEngagement ?? (engagements.length === 1 ? engagements[0] : null)
    if (target) {
      closeForm()
      openEngagementTarget(kind, target)
    } else if (engagements.length === 0) {
      closeForm()
      setShellError('Create an engagement first: New engagement')
    } else {
      setChosenEngagement(engagements[0].note.id)
      showForm({ kind })
    }
  }

  const startEngagement = () => {
    if (!vaultId) return
    setShellError(null)
    setClientName('')
    showForm({ kind: 'engagement' })
  }

  const submitEngagementForm = (event) => {
    event.preventDefault()
    if (engagementForm?.kind === 'engagement') {
      const client = clientName.trim()
      if (!client) return
      closeForm()
      createEngagement(client)
    } else if (engagementForm) {
      const engagement = engagements.find((item) => item.note.id === chosenEngagement)
      const kind = engagementForm.kind
      closeForm()
      if (engagement) openEngagementTarget(kind, engagement)
    }
  }

  const createNoteIn = async (folderPath) => {
    if (!vaultId) return
    setShellError(null)
    try {
      const note = await vault.createNote(folderPath)
      openTab({ kind: 'note', noteId: note.id })
    } catch (err) {
      setShellError(`Could not create note: ${errorText(err, 'unknown error')}`)
    }
  }

  const linkExists = useCallback((target) => resolveLink(target, vault.notes) !== null, [vault.notes])

  const openLink = async (target) => {
    if (!vaultId) return
    setShellError(null)
    const match = resolveLink(target, vault.notes)
    if (match) {
      openNote(match.id)
      return
    }
    const parts = String(target)
      .trim()
      .replace(/\\/g, '/')
      .replace(/\.md$/i, '')
      .split('/')
      .filter((part) => part.trim())
      .map(sanitizeFileName)
    const path = `${parts.length ? parts.join('/') : 'Untitled'}.md`
    try {
      const note = await vault.createNoteAt(path)
      openNote(note.id)
    } catch (err) {
      if (err?.code === 'PATH_TAKEN') {
        const notes = await vault.refresh()
        const existing = resolveLink(target, notes)
          ?? notes.find((note) => note.path.toLowerCase() === path.toLowerCase())
        if (existing) {
          openNote(existing.id)
          return
        }
      }
      setShellError(`Could not create note: ${errorText(err, 'unknown error')}`)
    }
  }

  // Creates a note named after the flow at the vault root, with tool blocks filled from a run on the defaults.
  const createFlowNote = async (key) => {
    if (!vaultId) return
    setShellError(null)
    try {
      // Fetch the block texts first, so a failure leaves no half-made note.
      const slugs = flowToolSlugs(key)
      const texts = await Promise.all(slugs.map((slug) => blockTextFor(slug).catch(() => null)))
      const blocks = {}
      slugs.forEach((slug, i) => {
        if (typeof texts[i] === 'string') blocks[slug] = texts[i]
      })
      const template = flowTemplate(key, blocks)
      if (!template) return
      const base = sanitizeFileName(template.name)
      const taken = new Set((await vault.refresh()).map((n) => n.path.toLowerCase()))
      for (let n = 1; ; n += 1) {
        const path = `${n === 1 ? base : `${base} ${n}`}.md`
        if (taken.has(path.toLowerCase())) continue
        try {
          const note = await vault.createNoteAt(path, template.body)
          openNote(note.id)
          return
        } catch (err) {
          if (err?.code !== 'PATH_TAKEN') throw err
        }
      }
    } catch (err) {
      setShellError(`Could not create note: ${errorText(err, 'unknown error')}`)
    }
  }

  const insertBlock = async (slug) => {
    const api = editorApiRef.current
    if (!api) return
    try {
      const text = await blockTextFor(slug)
      // Skip if the note changed while the block text loaded.
      if (editorApiRef.current !== api) return
      api.insertText(text)
      api.focus()
    } catch (err) {
      setShellError(`Could not insert block: ${errorText(err, 'unknown error')}`)
    }
  }

  const runCommand = (command) => {
    closePalette()
    const { run } = command
    if (run.type === 'note') openNote(run.noteId)
    else if (run.type === 'tool') openTab({ kind: 'tool', title: run.title })
    else if (run.type === 'view') openTab({ kind: 'view', view: run.view })
    else if (run.type === 'insert') insertBlock(run.slug)
    else if (run.type === 'newNote') createNoteIn('')
    else if (run.type === 'flowNote') createFlowNote(run.key)
    else if (run.type === 'newEngagement') startEngagement()
    else if (run.type === 'newFinding') targetEngagement('finding')
    else if (run.type === 'openReport') targetEngagement('report')
    else if (run.type === 'theme') setTheme(run.theme)
    else if (run.type === 'search') openSearch()
    else if (run.type === 'graph') openGraph()
    else if (run.type === 'backup') setBackupMode('backup')
    else if (run.type === 'restore') setBackupMode('restore')
    else if (run.type === 'export') setBackupMode('export')
    else if (run.type === 'lockNow') lockNow()
    else if (run.type === 'lock') setLockMode(encrypted ? 'manage' : 'setup')
  }

  const paletteCommands = useMemo(
    () => (palette ? buildCommands({ notes, canInsert: palette.canInsert, hasVault: Boolean(vaultId), encrypted, canLock }) : []),
    [palette, notes, vaultId, encrypted, canLock],
  )

  const updateDrafts = (change) => {
    draftsRef.current = change(draftsRef.current)
    setDrafts(draftsRef.current)
  }

  const withoutDraft = (noteId) => (current) => {
    if (!(noteId in current)) return current
    const { [noteId]: _dropped, ...rest } = current
    return rest
  }

  // A draft remembers the revision its text is based on.
  const keepUnsaved = (note, body) => {
    updateDrafts((current) => ({ ...current, [note.id]: { body, rev: note.rev } }))
  }

  // Lock now waits for these before it reloads.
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
  // it updates the copy already made for that version (`noteId:rev` → copy), with no new notice.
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
    showFeedback(`“${titleFromPath(note.path)}” was ${what} in another tab. Your version was saved as “${copyTitle}”.`, 'error', 8000)
    return result(copyTitle)
  }

  // A save clears the draft only if no newer draft was kept while it ran.
  const saveNote = async (note) => {
    const draftAtStart = draftsRef.current[note.id]
    const saved = await track(Promise.resolve().then(() => vault.saveNote(note)).catch((err) => {
      if (err?.code !== 'CONFLICT') throw err
      return keepConflictCopy(note)
    }))
    if (draftAtStart !== undefined && draftsRef.current[note.id] === draftAtStart) {
      updateDrafts(withoutDraft(note.id))
    }
    return saved
  }

  const renameNote = async (note, path) => {
    setShellError(null)
    const { saved, failed } = await track(
      Promise.resolve().then(() => vault.renameNote(note, path, new Set(Object.keys(draftsRef.current)))),
    )
    if (failed > 0) setShellError(`Renamed, but links in ${failed} notes could not be updated`)
    return saved
  }

  const deleteNote = async (note) => {
    await vault.deleteNote(note)
    updateDrafts(withoutDraft(note.id))
    dispatch({ type: 'close', key: tabKey({ kind: 'note', noteId: note.id }) })
  }

  const handleVaultChange = (event) => {
    const value = event.target.value
    if (value === NEW_VAULT) {
      setNewVaultOpen(true)
      return
    }
    setNewVaultOpen(false)
    dispatch({ type: 'setVault', vaultId: value })
  }

  const onRestored = async (restoredId) => {
    await loadVaults()
    dispatch({ type: 'setVault', vaultId: restoredId })
  }

  const submitNewVault = async (event) => {
    event.preventDefault()
    const name = newVaultName.trim()
    if (!name) return
    setShellError(null)
    try {
      const created = await store.createVault({ name, kind: 'personal' })
      await loadVaults()
      dispatch({ type: 'setVault', vaultId: created.id })
      setNewVaultOpen(false)
      setNewVaultName('')
    } catch (err) {
      setShellError(`Could not create vault: ${errorText(err, 'unknown error')}`)
    }
  }

  const showSide = Boolean(activeNote)
  const shellClass = [
    'rb-shell',
    showSide ? '' : 'rb-shell--no-side',
    drawerOpen ? 'is-drawer-open' : '',
  ].filter(Boolean).join(' ')

  return (
    <div className={shellClass} data-lock-mode={lockMode ?? undefined}>
      <nav className="rb-left" id="rb-left-pane" ref={leftRef} aria-label="Files and library">
        <div className="rb-left__brand">
          Rootbook
          <button type="button" className="rb-button rb-left__close" onClick={() => setDrawerOpen(false)}>
            Close
          </button>
        </div>

        <div className="rb-vault">
          <select
            className="rb-vault__select"
            aria-label="Vault"
            value={newVaultOpen ? NEW_VAULT : vaultId ?? ''}
            onChange={handleVaultChange}
            disabled={vaults === null}
          >
            {vaults !== null && !vaultId && !newVaultOpen && <option value="">No vault</option>}
            {(vaults ?? []).map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
            <option value={NEW_VAULT}>New vault…</option>
          </select>
          {newVaultOpen && (
            <form className="rb-vault__form" onSubmit={submitNewVault}>
              <input
                className="rb-vault__name"
                aria-label="Vault name"
                placeholder="Vault name"
                value={newVaultName}
                onChange={(event) => setNewVaultName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setNewVaultOpen(false)
                }}
                autoFocus
              />
              <button type="submit" className="rb-button">Create</button>
              <button type="button" className="rb-button" onClick={() => setNewVaultOpen(false)}>Cancel</button>
            </form>
          )}
          <div className="rb-vault__backup">
            {vaultId && (
              <button type="button" className="rb-button" onClick={() => setBackupMode('backup')}>Back up vault</button>
            )}
            {vaultId && (
              <button type="button" className="rb-button" onClick={() => setBackupMode('export')}>Export as Markdown</button>
            )}
            <button type="button" className="rb-button" onClick={() => setBackupMode('restore')}>Restore backup</button>
            {canLock && (
              <button type="button" className="rb-button" onClick={() => setLockMode(encrypted ? 'manage' : 'setup')}>
                {encrypted ? 'Lock settings' : 'Lock notes…'}
              </button>
            )}
            {encrypted && (
              <button type="button" className="rb-button" onClick={() => lockNow()}>Lock now</button>
            )}
          </div>
          {vaultsError && <p className="rb-error" role="alert">{vaultsError}</p>}
        </div>

        {vaultId && (
          <div className="rb-left__actions">
            <button type="button" className="rb-button" onClick={startEngagement}>New engagement</button>
            <button type="button" className="rb-button" onClick={() => targetEngagement('finding')}>New finding</button>
            <button
              type="button"
              className="rb-button"
              aria-pressed={search.open}
              onClick={() => (search.open ? closeSearch() : openSearch())}
            >
              Search
            </button>
          </div>
        )}
        {engagementForm && (
          <form className="rb-vault__form rb-left__engagement" onSubmit={submitEngagementForm}>
            {engagementForm.kind === 'engagement' ? (
              <input
                className="rb-vault__name"
                aria-label="Client name"
                placeholder="Client name"
                value={clientName}
                onChange={(event) => setClientName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') closeForm()
                }}
                autoFocus
              />
            ) : (
              <select
                className="rb-vault__select"
                aria-label="Engagement"
                value={chosenEngagement}
                onChange={(event) => setChosenEngagement(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') closeForm()
                }}
                autoFocus
              >
                {engagements.map((item) => (
                  <option key={item.note.id} value={item.note.id}>{item.folder}</option>
                ))}
              </select>
            )}
            <button type="submit" className="rb-button">
              {engagementForm.kind === 'report' ? 'Open report' : engagementForm.kind === 'finding' ? 'New finding' : 'Create'}
            </button>
            <button type="button" className="rb-button" onClick={closeForm}>Cancel</button>
          </form>
        )}

        {search.open && vaultId && (
          <Suspense fallback={<p className="rb-left__hint" role="status">Loading search…</p>}>
            <SearchPanel
              notes={notes}
              loading={notesLoading}
              query={search.query}
              matchCase={search.matchCase}
              focusNonce={search.focusNonce}
              onQueryChange={(query) => setSearch((current) => ({ ...current, query }))}
              onMatchCaseChange={(matchCase) => setSearch((current) => ({ ...current, matchCase }))}
              onOpenHit={openHit}
              onOpenNote={openNote}
              onClose={closeSearch}
            />
          </Suspense>
        )}
        <div className="rb-left__tree" hidden={search.open && Boolean(vaultId)}>
          <h2 className="rb-left__heading">Notes</h2>
          {notesError ? (
            <p className="rb-error" role="alert">{`Could not load notes: ${notesError}`}</p>
          ) : vaultId ? (
            <FileTree
              notes={notes}
              activeNoteId={activeTab?.kind === 'note' ? activeTab.noteId : null}
              onOpen={openNote}
              onCreate={createNoteIn}
            />
          ) : (
            vaults !== null && <p className="rb-left__hint">Create a vault to start writing notes</p>
          )}
        </div>

        <section className="rb-library" aria-labelledby="rb-library-heading">
          <h2 className="rb-library__heading" id="rb-library-heading">Library</h2>
          <ul className="rb-library__list">
            <li>
              <button
                type="button"
                className={`rb-library__item${activeTab?.kind === 'graph' ? ' is-active' : ''}`}
                disabled={!vaultId}
                onClick={openGraph}
              >
                Graph
              </button>
            </li>
            {LIBRARY.map((view) => (
              <li key={view}>
                <button
                  type="button"
                  className={`rb-library__item${activeTab?.kind === 'view' && activeTab.view === view ? ' is-active' : ''}`}
                  onClick={() => openTab({ kind: 'view', view })}
                >
                  {VIEW_LABELS[view]}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <ThemeSwitch />

        <p className="rb-left__storage">
          {storageKind === 'indexeddb'
            ? 'Notes are stored in this browser'
            : 'Notes are kept in memory only and are lost on reload'}
        </p>
      </nav>

      <main className="rb-main">
        <div className="rb-main__bar">
          <button
            type="button"
            className="rb-button rb-main__files"
            aria-expanded={drawerOpen}
            aria-controls="rb-left-pane"
            onClick={() => setDrawerOpen((open) => !open)}
          >
            Files
          </button>
          <TabBar
            tabs={workspace.tabs}
            activeKey={workspace.activeKey}
            titles={titles}
            onActivate={(key) => dispatch({ type: 'activate', key })}
            onClose={(key) => dispatch({ type: 'close', key })}
          />
        </div>
        {shellError && <p className="rb-error rb-main__error" role="alert">{shellError}</p>}
        <div
          className={`rb-main__content${activeTab ? '' : ' rb-main__content--empty'}`}
          role={activeTab ? 'tabpanel' : undefined}
          aria-label={activeTab ? titles[workspace.activeKey] : undefined}
        >
          {activeTab ? (
            <TabErrorBoundary
              tabKey={workspace.activeKey}
              onClose={() => dispatch({ type: 'close', key: workspace.activeKey })}
            >
              {activeNote ? (
                <NotePane
                  note={activeNote}
                  draft={drafts[activeNote.id]?.body}
                  draftRev={drafts[activeNote.id]?.rev}
                  onSave={saveNote}
                  onRename={renameNote}
                  onDelete={deleteNote}
                  onUnsaved={keepUnsaved}
                  editorApiRef={editorApiRef}
                  flushRef={flushRef}
                  onOpenTool={openToolBySlug}
                  onOpenLink={openLink}
                  onOpenReport={(id) => openTab({ kind: 'report', engagementId: id })}
                  linkExists={linkExists}
                  linkNotes={notes}
                  reveal={reveal}
                  onRevealed={onRevealed}
                />
              ) : null}
              {activeTab.kind === 'note' && !activeNote ? (
                <p className="rb-main__placeholder">{vaults === null || notesLoading ? 'Loading note…' : 'This note is not in the open vault'}</p>
              ) : null}
              {activeTab.kind === 'report' ? (
                vaults === null || notesLoading ? (
                  <p className="rb-main__placeholder" role="status">Loading report…</p>
                ) : (
                  <Suspense fallback={<p className="rb-main__placeholder" role="status">Loading report…</p>}>
                    <ReportView engagementNote={notesById.get(activeTab.engagementId) ?? null} notes={notes} />
                  </Suspense>
                )
              ) : null}
              {activeTab.kind === 'graph' ? (
                vaults === null || notesLoading ? (
                  <p className="rb-main__placeholder" role="status">Loading graph…</p>
                ) : (
                  <Suspense fallback={<p className="rb-main__placeholder" role="status">Loading graph…</p>}>
                    <GraphView
                      key={activeTab.focusId ?? 'none'}
                      notes={notes}
                      focusId={activeTab.focusId}
                      scope={activeTab.scope}
                      onScopeChange={(scope) => dispatch({ type: 'setGraphScope', scope })}
                      onOpenNote={openNote}
                    />
                  </Suspense>
                )
              ) : null}
              {activeTab.kind !== 'note' && activeTab.kind !== 'report' && activeTab.kind !== 'graph' ? (
                <LegacyView tab={activeTab} onOpenTab={openTab} />
              ) : null}
            </TabErrorBoundary>
          ) : null}
          {!activeTab ? (
            <div className="rb-empty">
              <p className="rb-empty__text">Open a note or a tool from the left</p>
              <div className="rb-empty__actions">
                <button type="button" className="rb-button" onClick={() => createNoteIn('')} disabled={!vaultId}>
                  New note
                </button>
                <button type="button" className="rb-button" onClick={() => openTab({ kind: 'view', view: 'tools' })}>
                  Open Tools
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </main>

      {showSide && (
        <div className="rb-right">
          <SidePane note={activeNote} notes={notes} onOpenNote={openNote} />
        </div>
      )}

      {backupMode && (
        <Suspense fallback={null}>
          <BackupDialog
            key={backupMode}
            mode={backupMode}
            vault={openVault}
            store={store}
            onClose={() => setBackupMode(null)}
            onRestored={onRestored}
            beforeChange={settleSaves}
          />
        </Suspense>
      )}

      {lockMode && (
        <Suspense fallback={null}>
          <LockDialog
            key={lockMode}
            mode={lockMode}
            store={store}
            onClose={() => setLockMode(null)}
            onBackup={vaultId ? openBackupFromLock : undefined}
            onLockInfoChange={() => setLockInfoNonce((n) => n + 1)}
            onRecordsRemoved={loadVaults}
            beforeChange={settleSaves}
            onHoldLock={setLockHeld}
            reload={reload}
          />
        </Suspense>
      )}

      <CommandPalette
        open={palette !== null}
        commands={paletteCommands}
        onRun={runCommand}
        onClose={closePalette}
      />
    </div>
  )
}
