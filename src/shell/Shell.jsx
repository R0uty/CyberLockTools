import React, { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
// Legacy styles and tokens first: the components below pull in shell.css, which must come after App.css.
import '../styles/app/App.css'
import '../styles/shell/tokens.css'
import { nextCursor } from './cursorState.js'
import FileTree from './FileTree.jsx'
import NotePane from './NotePane.jsx'
import SidePane from './SidePane.jsx'
import TabBar from './TabBar.jsx'
import KeptPage from './KeptPage.jsx'
import TabErrorBoundary from './TabErrorBoundary.jsx'
import CommandPalette from './CommandPalette.jsx'
import ThemeSwitch from './ThemeSwitch.jsx'
import { setTheme } from './theme.js'
import { flowTemplate, flowToolSlugs } from '../flows/flowTemplates.js'
import { blockTextFor, buildCommands, LIBRARY, VIEW_LABELS } from './palette.js'
import { useVault } from './useVault.js'
import { useNoteSaves } from './useNoteSaves.js'
import { useLock } from './useLock.js'
import { useBackupReminder } from './useBackupReminder.js'
import { usePersistentStorage } from './usePersistentStorage.js'
import { useTabHistory } from './useTabHistory.js'
import { loadWorkspace, saveWorkspace, tabKey, workspaceReducer } from './workspace.js'
import { parseFrontmatter, sanitizeFileName, titleFromPath } from '../vault/note.js'
import { resolveLink } from '../vault/links.js'
import { imageNamesIn } from '../vault/images.js'
import { expireKept } from '../vault/trash.js'
import { sharedNoteChannel } from '../vault/noteChannel.js'
import { engagementFolderName, engagementFor, engagementTemplate, findEngagements, findingTemplate, setFindingStatus } from '../vault/engagement.js'
import { titleForSlug } from '../blocks/toolSlugs.js'
import { showFeedback } from '../utils/feedback'
import { canEncrypt } from '../utils/browserCrypto.js'
import { reloadPage } from '../utils/reloadPage.js'
import { isAway } from '../vault/serverStore.js'
import NotesPlace from './NotesPlace.jsx'
import '../styles/shell/shell.css'
import '../styles/shell/safety.css'

const ReportView = lazy(() => import('../report/ReportView.jsx'))
const SearchPanel = lazy(() => import('./SearchPanel.jsx'))
const FindingsView = lazy(() => import('../report/FindingsView.jsx'))
const GraphView = lazy(() => import('../graph/GraphView.jsx'))
const BackupDialog = lazy(() => import('../backup/BackupDialog.jsx'))
const ImportDialog = lazy(() => import('../import/ImportDialog.jsx'))
const VaultDialog = lazy(() => import('./VaultDialog.jsx'))
const TrashDialog = lazy(() => import('./TrashDialog.jsx'))
const LockDialog = lazy(() => import('./LockDialog.jsx'))

const NEW_VAULT = '__new_vault__'

// Tool and library pages: they hold no notes and stay in place while another tab is shown.
const isPage = (tab) => tab?.kind === 'tool' || tab?.kind === 'view'

const byCreatedAt = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)

function errorText(err, fallback) {
  return err?.message || fallback
}

// Reloading drops every decrypted copy: React state, the editor, search and graph caches.

// How long locking waits for saves before it gives up.
const DAMAGED = 'Some notes could not be decrypted and are hidden.'

// How often text the home server did not take is sent again.
const RETRY_MS = 3000

export default function Shell({ store, storageKind, reload = reloadPage, initialLockMode = null }) {
  const [workspace, dispatch] = useReducer(workspaceReducer, undefined, () => loadWorkspace())
  const [vaults, setVaults] = useState(null)
  const [vaultsError, setVaultsError] = useState(null)
  // null, 'backup', 'restore', 'export' or 'images': which backup dialog is open.
  const [backupMode, setBackupMode] = useState(null)
  const [trashOpen, setTrashOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [manageOpen, setManageOpen] = useState(false)
  // The Findings tab's filters, kept here so they survive opening a finding and coming back.
  // Never stored, since an engagement's folder names the client. Undefined: none chosen.
  const [findingFilters, setFindingFilters] = useState(undefined)
  const [newVaultOpen, setNewVaultOpen] = useState(false)
  const [newVaultName, setNewVaultName] = useState('')
  const [shellError, setShellError] = useState(null)
  // Inline form under the vault picker: `{ kind: 'engagement' }` asks for a client name,
  // `{ kind: 'finding' | 'report' }` asks which engagement. Null when closed.
  const [formState, setEngagementForm] = useState(null)
  const [clientName, setClientName] = useState('')
  const [chosenEngagement, setChosenEngagement] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  // `{ canInsert }` while the command palette is open, else null.
  const [palette, setPalette] = useState(null)
  const paletteOpenRef = useRef(false)
  const panelRef = useRef(null)
  const filesRef = useRef(null)
  const drawerCloseRef = useRef(null)
  const focusPanelRef = useRef(false)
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
  const [cursor, setCursor] = useState(null)
  const revealNonceRef = useRef(0)

  const vaultsReadRef = useRef(false)
  const loadVaults = useCallback(() => (
    Promise.resolve()
      .then(() => store.listVaults())
      .then(
        (list) => {
          vaultsReadRef.current = true
          setVaults([...list].sort(byCreatedAt))
          setVaultsError(null)
        },
        (err) => {
          // While the home server is away, the vaults already read stay.
          if (isAway(err) && vaultsReadRef.current) return
          setVaults([])
          setVaultsError(errorText(err, 'Could not load vaults'))
        },
      )
  ), [store])

  useEffect(() => {
    loadVaults()
    return sharedNoteChannel().subscribeVaults(loadVaults)
  }, [loadVaults])

  // After a vault was added, renamed or deleted here.
  const vaultsChanged = () => {
    sharedNoteChannel().announceVaults()
    return loadVaults()
  }

  const openVault = vaults
    ? vaults.find((vault) => vault.id === workspace.vaultId) ?? vaults[0] ?? null
    : null
  const vaultId = openVault?.id ?? null

  useEffect(() => {
    if (vaultId && vaultId !== workspace.vaultId) dispatch({ type: 'setVault', vaultId })
  }, [vaultId, workspace.vaultId])

  // When the open vault is gone (deleted, perhaps in another tab) another one opens. A dialog left
  // open would then act on that one, e.g. save a scan among another client's notes: close them.
  const [shownVaultId, setShownVaultId] = useState(null)
  if (vaultId !== shownVaultId) {
    setShownVaultId(vaultId)
    setFindingFilters(undefined)
    if (shownVaultId && !vaults.some((item) => item.id === shownVaultId)) {
      setBackupMode(null)
      setTrashOpen(false)
      setImportOpen(false)
      setManageOpen(false)
    }
  }
  const lastVaultRef = useRef(null)
  const deletedHereRef = useRef(null)
  useEffect(() => {
    const last = lastVaultRef.current
    lastVaultRef.current = openVault
    if (!last || vaultsError || last.id === deletedHereRef.current || vaults.some((item) => item.id === last.id)) return
    showFeedback(`The vault “${last.name}” was deleted ${store.kind === 'server' ? 'on another device or tab' : 'in another tab'}.`, 'error', 8000)
  }, [openVault, vaults, vaultsError, store])

  const vault = useVault(store, vaultId)
  const { notes, loading: notesLoading, error: notesError } = vault
  const activeNoteIdRef = useRef(null)
  const saves = useNoteSaves({ store, vault, activeNoteIdRef })
  const { drafts, flushRef, keepUnsaved, settleSaves } = saves
  const { encrypted, canLock, lockMode, setLockMode, lockNow, locking, setLockHeld, lockInfoChanged } = useLock({
    store,
    initialLockMode,
    reload,
    settleSaves,
  })

  const reminder = useBackupReminder({ store, vaultId, notes, enabled: storageKind === 'indexeddb' })
  const { refused: mayBeCleared, askAfterSave } = usePersistentStorage(storageKind === 'indexeddb')

  // What other devices change on the home server.
  const onServer = storageKind === 'server'
  const [backupFailed, setBackupFailed] = useState(false)
  useEffect(() => {
    if (typeof store.watch !== 'function') return undefined
    return store.watch({
      onVault: (id) => sharedNoteChannel().receive(id),
      onVaults: loadVaults,
      onInfo: (info) => setBackupFailed(info.backupFailed),
    })
  }, [store, loadVaults])

  // Text of closed notes that could not be saved while the server was away: try again, and
  // ask before the page closes with it.
  const unsavedDrafts = Object.keys(drafts).length > 0
  const saveDraftsRef = useRef(null)
  useEffect(() => {
    saveDraftsRef.current = saves.saveDrafts
  })
  useEffect(() => {
    if (!onServer || !unsavedDrafts) return undefined
    // One round at a time: two saves of one draft could each make a conflict copy.
    let running = false
    const timer = setInterval(async () => {
      if (running) return
      running = true
      await saveDraftsRef.current().catch(() => {})
      running = false
    }, RETRY_MS)
    const warn = (event) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => {
      clearInterval(timer)
      window.removeEventListener('beforeunload', warn)
    }
  }, [onServer, unsavedDrafts])

  // Housekeeping, so a failure is left for the next start.
  useEffect(() => {
    Promise.resolve().then(() => expireKept(store)).catch(() => {})
  }, [store])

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

  // Over plain HTTP the browser cannot encrypt, so a copy of the vault is a Markdown export.
  const encrypts = canEncrypt()
  const copyVault = () => setBackupMode(encrypts ? 'backup' : 'export')

  // "Back up vault first" in the lock dialog: close it and open the backup dialog.
  const openBackupFromLock = () => {
    setLockMode(null)
    setBackupMode('backup')
  }

  useEffect(() => {
    modalOpenRef.current = Boolean(lockMode || backupMode || trashOpen || importOpen || manageOpen)
  })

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
      } else if (tab.kind === 'findings') {
        result[key] = 'Findings'
      } else {
        result[key] = VIEW_LABELS[tab.view] ?? tab.view
      }
    }
    return result
  }, [workspace.tabs, notesById])

  const activeTab = workspace.tabs.find((tab) => tabKey(tab) === workspace.activeKey) ?? null
  // Pages shown since the app started; the others wait, so a start loads only the tab it shows.
  const [shownPages, setShownPages] = useState([])
  if (isPage(activeTab) && !shownPages.includes(workspace.activeKey)) {
    setShownPages([...shownPages, workspace.activeKey])
  }
  const keptPages = workspace.tabs.filter((tab) => isPage(tab) && shownPages.includes(tabKey(tab)))
  const activeNote = activeTab?.kind === 'note' ? notesById.get(activeTab.noteId) ?? null : null
  useEffect(() => {
    activeNoteIdRef.current = activeNote?.id ?? null
  })
  const activeNoteId = activeNote?.id ?? null
  // A cursor reported for another note is stale: treat it as cleared.
  const activeCursor = cursor && cursor.noteId === activeNoteId ? cursor : null
  const reportCursor = useCallback((noteId, line, text) => setCursor((prev) => nextCursor(prev, noteId, line, text)), [])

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

  const openFindings = () => openTab({ kind: 'findings' })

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

  const goToLine = (noteId, target) => {
    const note = notesById.get(noteId)
    if (!target || !note) return
    revealNonceRef.current += 1
    // The item's text lets the note's reveal path find it again if the body has moved on since.
    const text = String(note.body ?? '').slice(target.from, target.to)
    // caret: land at the end of the item, not select it (a keystroke would overwrite the label).
    setReveal({ noteId, from: target.from, to: target.to, text, line: target.line, block: false, caret: true, nonce: revealNonceRef.current })
  }

  // A pending reveal never outlives its note being the open one.
  if (reveal && !(activeTab?.kind === 'note' && activeTab.noteId === reveal.noteId)) setReveal(null)

  const onRevealed = useCallback((nonce) => {
    setReveal((current) => (current?.nonce === nonce ? null : current))
  }, [])

  // The side menu of the narrow layout. Closing it gives focus back to its button when the focused
  // element is hidden with it.
  const closeDrawer = useCallback(() => {
    const focused = document.activeElement
    if (!focused || focused === document.body || leftRef.current?.contains(focused)) filesRef.current?.focus()
    setDrawerOpen(false)
  }, [])
  const toggleDrawer = () => {
    if (drawerOpen) {
      closeDrawer()
      return
    }
    // Shown at once, so its button can take focus.
    flushSync(() => setDrawerOpen(true))
    drawerCloseRef.current?.focus()
  }
  useEffect(() => {
    if (!drawerOpen) return undefined
    // Forms, search and dialogs use up their own Escape.
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) closeDrawer()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen, closeDrawer])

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
      if (!paletteOpenRef.current && (modalOpenRef.current || document.querySelector('[role="dialog"][aria-modal="true"]'))) return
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

  // Creates and opens a note at the vault root, adding a number when the name is taken.
  const createNamedNote = async ({ name, body }) => {
    if (!vaultId) return
    setShellError(null)
    try {
      const base = sanitizeFileName(name)
      const taken = new Set((await vault.refresh()).map((n) => n.path.toLowerCase()))
      for (let n = 1; ; n += 1) {
        const path = `${n === 1 ? base : `${base} ${n}`}.md`
        if (taken.has(path.toLowerCase())) continue
        try {
          const note = await vault.createNoteAt(path, body)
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

  // A note named after the flow, with tool blocks filled from a run on the defaults.
  const createFlowNote = async (key) => {
    if (!vaultId) return
    // Fetch the block texts first, so a failure leaves no half-made note.
    const slugs = flowToolSlugs(key)
    const texts = await Promise.all(slugs.map((slug) => blockTextFor(slug).catch(() => null)))
    const blocks = {}
    slugs.forEach((slug, i) => {
      if (typeof texts[i] === 'string') blocks[slug] = texts[i]
    })
    const template = flowTemplate(key, blocks)
    if (template) await createNamedNote(template)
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

  // A command that opens a tab can remove the element that had focus. The tab's panel takes it
  // then, not the note's text: its cursor starts above the properties, where typing would break them.
  useEffect(() => {
    if (!focusPanelRef.current) return
    focusPanelRef.current = false
    const focused = document.activeElement
    // A page kept hidden still holds the focus at this point.
    if (!focused || focused === document.body || focused.closest('[style*="display: none"]')) panelRef.current?.focus()
  }, [workspace.activeKey])

  useTabHistory({
    tabs: workspace.tabs,
    activeKey: workspace.activeKey,
    onActivate: (key) => {
      focusPanelRef.current = true
      dispatch({ type: 'activate', key })
    },
    intercept: () => {
      if (paletteOpenRef.current) {
        closePalette()
        return true
      }
      // A dialog's own steps must finish first (e.g. saving a recovery key).
      if (modalOpenRef.current || document.querySelector('[role="dialog"][aria-modal="true"]')) return true
      if (!drawerOpen) return false
      closeDrawer()
      return true
    },
  })

  const runCommand = (command) => {
    closePalette()
    focusPanelRef.current = true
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
    else if (run.type === 'findings') openFindings()
    else if (run.type === 'backup') setBackupMode('backup')
    else if (run.type === 'restore') setBackupMode('restore')
    else if (run.type === 'export') setBackupMode('export')
    else if (run.type === 'trash') setTrashOpen(true)
    else if (run.type === 'import') setImportOpen(true)
    else if (run.type === 'manageVault') setManageOpen(true)
    else if (run.type === 'unusedImages') setBackupMode('images')
    else if (run.type === 'lockNow') lockNow()
    else if (run.type === 'lock') setLockMode(encrypted ? 'manage' : 'setup')
  }

  const paletteCommands = useMemo(
    () => (palette ? buildCommands({ notes, canInsert: palette.canInsert, hasVault: Boolean(vaultId), encrypted, canLock }) : []),
    [palette, notes, vaultId, encrypted, canLock],
  )

  const renameNote = async (note, path) => {
    setShellError(null)
    const { saved, failed } = await saves.renameNote(note, path)
    if (failed > 0) setShellError(`Renamed, but links in ${failed} notes could not be updated`)
    return saved
  }

  // After an image was edited: deletes the original unless a stored note or unsaved text uses it,
  // or a note is unreadable. Resolves true once gone; a failure counts as kept, which the note
  // then says. The trash does not hold it back: covering a secret should remove it everywhere.
  const dropImage = async (vaultId, name) => {
    try {
      const left = await store.listNotes(vaultId)
      if (store.damagedCount?.(vaultId) > 0) return false
      const texts = [...left, ...Object.values(drafts)].map((item) => item.body)
      if (imageNamesIn(texts.join('\n')).has(name)) return false
      await store.deleteImages(vaultId, [name])
      return true
    } catch {
      return false
    }
  }

  // Its images stay until it leaves the trash for good.
  const deleteNote = async (note) => {
    await vault.deleteNote(note)
    saves.forgetDraft(note.id)
    dispatch({ type: 'close', key: tabKey({ kind: 'note', noteId: note.id }) })
    showFeedback(`Moved “${titleFromPath(note.path)}” to the trash.`)
  }

  const restoreFromTrash = async (entryId) => {
    const note = await vault.restoreNote(entryId)
    if (note) openNote(note.id)
    return note
  }

  const saveNote = async (note, options) => {
    const saved = await saves.saveNote(note, options)
    askAfterSave()
    return saved
  }

  // Resolves true when saved; says why not otherwise.
  const changeFindingStatus = async (finding, status) => {
    setShellError(null)
    try {
      await saves.editNote(finding.note.id, (body) => setFindingStatus(body, status))
      askAfterSave()
      return true
    } catch (err) {
      setShellError(`Could not change the status of “${finding.title}”: ${errorText(err, 'unknown error')}`)
      return false
    }
  }

  const closeBackup = () => {
    setBackupMode(null)
    reminder.reload()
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
    await vaultsChanged()
    dispatch({ type: 'setVault', vaultId: restoredId })
  }

  const renameVault = async (name) => {
    await store.renameVault(vaultId, name)
    await vaultsChanged()
  }

  const deleteVault = async () => {
    // Nothing may still be on its way into the vault; whether it saved no longer matters.
    await settleSaves()
    await store.deleteVault(vaultId)
    deletedHereRef.current = vaultId
    setManageOpen(false)
    showFeedback(`Deleted the vault “${openVault.name}”.`)
    await vaultsChanged()
  }

  const onFolderImported = async (importedId) => {
    await onRestored(importedId)
    askAfterSave()
  }

  const onScanImported = async (added) => {
    await vault.written()
    if (added.length > 0) openNote(added[0].id)
    askAfterSave()
  }

  const submitNewVault = async (event) => {
    event.preventDefault()
    const name = newVaultName.trim()
    if (!name) return
    setShellError(null)
    try {
      const created = await store.createVault({ name, kind: 'personal' })
      await vaultsChanged()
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
          <button type="button" className="rb-button rb-left__close" ref={drawerCloseRef} onClick={closeDrawer}>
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
                  if (event.key !== 'Escape') return
                  event.preventDefault()
                  setNewVaultOpen(false)
                }}
                autoFocus
              />
              <button type="submit" className="rb-button">Create</button>
              <button type="button" className="rb-button" onClick={() => setNewVaultOpen(false)}>Cancel</button>
            </form>
          )}
          <div className="rb-vault__backup">
            {vaultId && encrypts && (
              <button type="button" className="rb-button" onClick={() => setBackupMode('backup')}>Back up vault</button>
            )}
            {vaultId && (
              <button type="button" className="rb-button" onClick={() => setBackupMode('export')}>Export as Markdown</button>
            )}
            {encrypts && (
              <button type="button" className="rb-button" onClick={() => setBackupMode('restore')}>Restore backup</button>
            )}
            <button type="button" className="rb-button" onClick={() => setImportOpen(true)}>Import…</button>
            {vaultId && (
              <button type="button" className="rb-button" onClick={() => setManageOpen(true)}>Rename or delete vault</button>
            )}
            {canLock && (
              <button type="button" className="rb-button" onClick={() => setLockMode(encrypted ? 'manage' : 'setup')}>
                {encrypted ? 'Lock settings' : 'Lock notes…'}
              </button>
            )}
            {encrypted && (
              <button type="button" className="rb-button" onClick={() => lockNow()} disabled={locking} aria-busy={locking}>
                {locking ? 'Locking…' : 'Lock now'}
              </button>
            )}
          </div>
          {reminder.message && (
            <div className="rb-reminder" role="note" aria-label="Backup reminder">
              <p>{reminder.message}</p>
              <div className="rb-reminder__actions">
                <button type="button" className="rb-button" onClick={copyVault}>{encrypts ? 'Back up now' : 'Export now'}</button>
                <button type="button" className="rb-button" onClick={reminder.snooze}>Remind me in a week</button>
              </div>
            </div>
          )}
          {vaultsError && <p className="rb-error" role="alert">{vaultsError}</p>}
          <NotesPlace store={store} vault={openVault} settleSaves={settleSaves} reload={reload} onError={setShellError} />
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
                  if (event.key !== 'Escape') return
                  event.preventDefault()
                  closeForm()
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
                  if (event.key !== 'Escape') return
                  event.preventDefault()
                  closeForm()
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
          {vaultId && <button type="button" className="rb-library__item rb-trash__open" onClick={() => setTrashOpen(true)}>Trash</button>}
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
            <li>
              <button
                type="button"
                className={`rb-library__item${activeTab?.kind === 'findings' ? ' is-active' : ''}`}
                disabled={!vaultId}
                onClick={openFindings}
              >
                Findings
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
            ? !encrypts
              ? 'Notes are stored only in this browser, which may clear them. The lock and encrypted backups need HTTPS, so they are off at this address. Use Export as Markdown regularly to keep a copy.'
              : mayBeCleared
              ? 'Notes are stored in this browser, which may clear them if space runs low. Back up regularly.'
              : 'Notes are stored in this browser'
            : onServer
              ? `Notes are kept on your home server, unencrypted, with a nightly copy there.${backupFailed ? ' The last copy failed: see the server’s log.' : ''}`
              : 'Notes are kept in memory only and are lost on reload'}
        </p>
      </nav>

      {drawerOpen && <div className="rb-left__backdrop" onClick={closeDrawer} />}

      <main className="rb-main">
        <div className="rb-main__bar">
          <button
            type="button"
            className="rb-button rb-main__files"
            aria-expanded={drawerOpen}
            aria-controls="rb-left-pane"
            ref={filesRef}
            onClick={toggleDrawer}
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
          ref={panelRef}
          tabIndex={-1}
          role={activeTab ? 'tabpanel' : undefined}
          aria-label={activeTab ? titles[workspace.activeKey] : undefined}
        >
          {keptPages.map((tab) => (
            <KeptPage
              key={tabKey(tab)}
              pageKey={tabKey(tab)}
              active={tabKey(tab) === workspace.activeKey}
              tab={tab}
              onClose={(key) => dispatch({ type: 'close', key })}
              onOpenTab={openTab}
              onNewFlowNote={createFlowNote}
              onCreateNote={createNamedNote}
            />
          ))}
          {activeTab && !isPage(activeTab) ? (
            <TabErrorBoundary
              tabKey={workspace.activeKey}
              onClose={() => dispatch({ type: 'close', key: workspace.activeKey })}
            >
              {activeNote ? (
                <NotePane
                  note={activeNote}
                  store={store}
                  draft={drafts[activeNote.id]?.body}
                  draftRev={drafts[activeNote.id]?.rev}
                  onSave={saveNote}
                  onRename={renameNote}
                  onDelete={deleteNote}
                  onDropImage={dropImage}
                  onNotice={setShellError}
                  onUnsaved={keepUnsaved}
                  retryMs={onServer ? RETRY_MS : 0}
                  editorApiRef={editorApiRef}
                  flushRef={flushRef}
                  onOpenTool={openToolBySlug}
                  onOpenLink={openLink}
                  onOpenReport={(id) => openTab({ kind: 'report', engagementId: id })}
                  linkExists={linkExists}
                  linkNotes={notes}
                  reveal={reveal}
                  onRevealed={onRevealed}
                  onCursorLine={reportCursor}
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
                    <ReportView engagementNote={notesById.get(activeTab.engagementId) ?? null} notes={notes} store={store} />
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
              {activeTab.kind === 'findings' ? (
                vaults === null || notesLoading ? (
                  <p className="rb-main__placeholder" role="status">Loading findings…</p>
                ) : notesError ? (
                  <p className="rb-main__placeholder">The notes could not be loaded, so findings cannot be listed</p>
                ) : (
                  <Suspense fallback={<p className="rb-main__placeholder" role="status">Loading findings…</p>}>
                    <FindingsView
                      notes={notes}
                      filters={findingFilters}
                      onFiltersChange={setFindingFilters}
                      onOpenNote={openNote}
                      onStatusChange={changeFindingStatus}
                      onOpenReport={(engagementId) => openTab({ kind: 'report', engagementId })}
                    />
                  </Suspense>
                )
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
          <SidePane note={activeNote} notes={notes} onOpenNote={openNote} cursor={activeCursor} onGoToLine={goToLine} onNewFlowNote={createFlowNote} />
        </div>
      )}

      {backupMode && (
        <Suspense fallback={null}>
          <BackupDialog
            key={backupMode}
            mode={backupMode}
            vault={openVault}
            store={store}
            onClose={closeBackup}
            onRestored={onRestored}
            beforeChange={settleSaves}
          />
        </Suspense>
      )}

      {importOpen && (
        <Suspense fallback={null}>
          <ImportDialog
            store={store}
            vault={openVault ?? null}
            folders={engagements.map((item) => item.folder)}
            defaultFolder={(activeEngagement ?? (engagements.length === 1 ? engagements[0] : null))?.folder ?? ''}
            onFolderImported={onFolderImported}
            onScanImported={onScanImported}
            onClose={() => setImportOpen(false)}
          />
        </Suspense>
      )}

      {manageOpen && openVault && (
        <Suspense fallback={null}>
          <VaultDialog
            key={openVault.id}
            store={store}
            vault={openVault}
            onRename={renameVault}
            onDelete={deleteVault}
            onBackup={() => {
              setManageOpen(false)
              copyVault()
            }}
            onClose={() => setManageOpen(false)}
          />
        </Suspense>
      )}

      {trashOpen && openVault && (
        <Suspense fallback={null}>
          <TrashDialog
            store={store}
            vault={openVault}
            unsavedTexts={Object.values(drafts).map((draft) => draft.body)}
            onRestore={restoreFromTrash}
            onClose={() => setTrashOpen(false)}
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
            onLockInfoChange={lockInfoChanged}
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
