/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, configure, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Shell from './Shell.jsx'
import { layoutGraph } from '../graph/layout.js'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { setAdapters } from '../blocks/adapters.js'
import { buildBackupPayload } from '../backup/vaultBackup.js'
import { encryptBackup } from '../backup/backupFile.js'
import { getEditorText, getEditorView, setEditorText } from '../editor/editorTestUtils.js'
import { IDBFactory } from 'fake-indexeddb'
import { createIndexedDbStore, openVaultStore } from '../vault/indexedDbStore.js'
import { prepareLock } from '../vault/lockLifecycle.js'

vi.mock('../graph/layout.js', async (importOriginal) => {
  const original = await importOriginal()
  return { ...original, layoutGraph: vi.fn(original.layoutGraph) }
})

// The full shell is a large tree, and role queries over it can take more than
// the default 1s when the suite runs cold.
configure({ asyncUtilTimeout: 5000 })

function createStorageMock() {
  let store = {}

  return {
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, value) => {
      store[key] = String(value)
    },
    removeItem: (key) => {
      delete store[key]
    },
    clear: () => {
      store = {}
    }
  }
}

async function setup() {
  const store = createMemoryStore()
  const v = await store.createVault({ name: 'acme', kind: 'engagement' })
  await store.putNote(createNote({ vaultId: v.id, path: 'Findings/F-03.md', body: '# F-03' }))
  render(<Shell store={store} storageKind="indexeddb" />)
  return { store, v }
}

describe('Shell', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: createStorageMock(),
      configurable: true
    })
    window.sessionStorage.clear()
    window.localStorage.clear()
  })

  afterEach(cleanup)

  it('opens a note from the tree into a tab', async () => {
    await setup()
    fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
    expect(screen.getByRole('tab', { name: /F-03/, selected: true })).toBeTruthy()
    await screen.findByLabelText('Note text')
    expect(getEditorText('Note text')).toBe('# F-03')
  })

  it('creates engagements and findings, and opens the report', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    render(<Shell store={store} storageKind="indexeddb" />)
    const paths = async () => (await store.listNotes(v.id)).map(n => n.path)
    const newFinding = async () => fireEvent.click(await screen.findByRole('button', { name: 'New finding' }))
    const newEngagement = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'New engagement' }))
      const field = await screen.findByLabelText('Client name')
      fireEvent.change(field, { target: { value: 'Acme' } })
      fireEvent.submit(field.closest('form'))
    }

    await newFinding()
    expect((await screen.findByRole('alert')).textContent).toContain('Create an engagement first: New engagement')

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 14, 12))
    await newEngagement()
    await waitFor(async () => expect(await paths()).toContain('Acme 2026-12/Engagement.md'))
    expect(await screen.findByRole('tab', { name: /Engagement/, selected: true })).toBeTruthy()
    await newEngagement()
    await waitFor(async () => expect(await paths()).toContain('Acme 2026-12 2/Engagement.md'))

    // The open note is in the second engagement, so the finding goes there.
    await screen.findByRole('button', { name: 'Open report' })
    await newFinding()
    await waitFor(async () => expect(await paths()).toContain('Acme 2026-12 2/New finding.md'))
    const finding = (await store.listNotes(v.id)).find(n => n.path === 'Acme 2026-12 2/New finding.md')
    expect(finding.body).toContain('type: finding')
    vi.useRealTimers()

    fireEvent.click((await screen.findAllByRole('tab', { name: /Engagement/ }))[0])
    fireEvent.click(await screen.findByRole('button', { name: 'Open report' }))
    expect(await screen.findByRole('tab', { name: 'Report: Acme', selected: true })).toBeTruthy()
  })

  describe('engagement chooser', () => {
    const eng = (client, folder) => createNote({ vaultId: 'x', path: `${folder}/Engagement.md`, body: `---\ntype: engagement\nclient: ${client}\n---\n` })
    async function setupTwo() {
      const store = createMemoryStore()
      const v = await store.createVault({ name: 'acme', kind: 'engagement' })
      await store.putNote({ ...eng('Acme', 'Acme 2026-12'), vaultId: v.id })
      await store.putNote({ ...eng('Beta', 'Beta 2026-12'), vaultId: v.id })
      await store.createVault({ name: 'other', kind: 'personal' })
      render(<Shell store={store} storageKind="indexeddb" />)
      const button = async (name) => {
        const el = await screen.findByRole('button', { name })
        el.focus()
        return el
      }
      await screen.findByRole('button', { name: 'New finding' })
      await waitFor(async () => expect((await store.listNotes(v.id)).length).toBe(2))
      return { store, v, button }
    }

    it('creates a finding in the chosen engagement and opens it', async () => {
      const { store, v, button } = await setupTwo()
      const opener = await button('New finding')
      fireEvent.click(opener)
      const select = await screen.findByLabelText('Engagement')
      fireEvent.change(select, { target: { value: select.options[1].value } })
      fireEvent.submit(select.closest('form'))
      await waitFor(async () => expect((await store.listNotes(v.id)).map(n => n.path)).toContain('Beta 2026-12/New finding.md'))
      expect(screen.queryByLabelText('Engagement')).toBeNull()
      expect(document.activeElement).toBe(opener)
    })

    it('opens the chosen engagement report', async () => {
      await setupTwo()
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      const box = await screen.findByRole('combobox', { name: 'Search commands' })
      fireEvent.change(box, { target: { value: 'Open report' } })
      fireEvent.keyDown(box, { key: 'Enter' })
      const select = await screen.findByLabelText('Engagement')
      fireEvent.change(select, { target: { value: select.options[1].value } })
      fireEvent.submit(select.closest('form'))
      expect(await screen.findByRole('tab', { name: 'Report: Beta', selected: true })).toBeTruthy()
      expect(screen.queryByLabelText('Engagement')).toBeNull()
    })

    it('closes on Escape from the select and on Cancel, creating nothing and restoring focus', async () => {
      const { store, v, button } = await setupTwo()
      const opener = await button('New finding')
      fireEvent.click(opener)
      const select = await screen.findByLabelText('Engagement')
      fireEvent.keyDown(select, { key: 'Escape' })
      expect(screen.queryByLabelText('Engagement')).toBeNull()
      expect(document.activeElement).toBe(opener)
      fireEvent.click(opener)
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
      expect(screen.queryByLabelText('Engagement')).toBeNull()
      expect(document.activeElement).toBe(opener)
      expect((await store.listNotes(v.id)).length).toBe(2)
    })

    it('sends New finding from a Report tab to that engagement', async () => {
      const { store, v } = await setupTwo()
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      const box = await screen.findByRole('combobox', { name: 'Search commands' })
      fireEvent.change(box, { target: { value: 'Open report' } })
      fireEvent.keyDown(box, { key: 'Enter' })
      const select = await screen.findByLabelText('Engagement')
      fireEvent.change(select, { target: { value: select.options[1].value } })
      fireEvent.submit(select.closest('form'))
      await screen.findByRole('tab', { name: 'Report: Beta', selected: true })
      fireEvent.click(await screen.findByRole('button', { name: 'New finding' }))
      await waitFor(async () => expect((await store.listNotes(v.id)).map(n => n.path)).toContain('Beta 2026-12/New finding.md'))
      expect(screen.queryByLabelText('Engagement')).toBeNull()
    })

    it('closes the inline form when the vault switches', async () => {
      await setupTwo()
      fireEvent.click(await screen.findByRole('button', { name: 'New engagement' }))
      await screen.findByLabelText('Client name')
      const picker = screen.getByLabelText('Vault')
      fireEvent.change(picker, { target: { value: picker.options[1].value } })
      await waitFor(() => expect(screen.queryByLabelText('Client name')).toBeNull())
    })
  })

  describe('graph tab', () => {
    async function setupGraph() {
      const store = createMemoryStore()
      const v = await store.createVault({ name: 'acme', kind: 'engagement' })
      await store.putNote(createNote({ vaultId: v.id, path: 'Alpha.md', body: '# Alpha\n[[Beta]]' }))
      await store.putNote(createNote({ vaultId: v.id, path: 'Beta.md', body: '# Beta' }))
      render(<Shell store={store} storageKind="indexeddb" />)
      fireEvent.click(await screen.findByRole('treeitem', { name: 'Alpha' }))
      await screen.findByRole('tab', { name: /Alpha/, selected: true })
    }

    it('puts Graph before Tools in the library and opens it around the active note', async () => {
      await setupGraph()
      const names = within(screen.getByRole('region', { name: 'Library' })).getAllByRole('button').map((b) => b.textContent)
      expect(names.indexOf('Graph')).toBeGreaterThan(-1)
      expect(names.indexOf('Graph')).toBeLessThan(names.indexOf('Tools'))
      fireEvent.click(screen.getByRole('button', { name: 'Graph' }))
      expect(await screen.findByRole('tab', { name: 'Graph', selected: true })).toBeTruthy()
      expect(await screen.findByText('Around this note')).toBeTruthy()
    })

    it('opens from the palette', async () => {
      await setupGraph()
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      const box = await screen.findByRole('combobox', { name: 'Search commands' })
      fireEvent.change(box, { target: { value: 'Open graph' } })
      fireEvent.keyDown(box, { key: 'Enter' })
      expect(await screen.findByRole('tab', { name: 'Graph', selected: true })).toBeTruthy()
      expect(await screen.findByText('Around this note')).toBeTruthy()
    })

    it('re-centres on the current note when reopened from Whole vault', async () => {
      const store = createMemoryStore()
      const v = await store.createVault({ name: 'acme', kind: 'engagement' })
      await store.putNote(createNote({ vaultId: v.id, path: 'Alpha.md', body: '# Alpha\n[[Beta]]' }))
      await store.putNote(createNote({ vaultId: v.id, path: 'Beta.md', body: '# Beta' }))
      render(<Shell store={store} storageKind="indexeddb" />)
      fireEvent.click(await screen.findByRole('button', { name: 'Graph' }))
      await screen.findByText('Around this note')
      expect(screen.getByRole('radio', { name: 'Whole vault' }).checked).toBe(true)
      fireEvent.click(await screen.findByRole('treeitem', { name: 'Alpha' }))
      await screen.findByRole('tab', { name: /Alpha/, selected: true })
      fireEvent.click(screen.getByRole('button', { name: 'Graph' }))
      await waitFor(() => expect(screen.getByRole('radio', { name: 'Around this note' }).checked).toBe(true))
    })

    it('reopens a saved Graph tab around its focus note after a reload', async () => {
      const store = createMemoryStore()
      const v = await store.createVault({ name: 'acme', kind: 'engagement' })
      const alpha = createNote({ vaultId: v.id, path: 'Alpha.md', body: '# Alpha\n[[Beta]]' })
      await store.putNote(alpha)
      await store.putNote(createNote({ vaultId: v.id, path: 'Beta.md', body: '# Beta' }))
      window.localStorage.setItem('rootbook-workspace-v1', JSON.stringify({
        vaultId: v.id,
        tabs: [{ kind: 'graph', focusId: alpha.id }],
        activeKey: 'graph',
      }))
      render(<Shell store={store} storageKind="indexeddb" />)
      const around = await screen.findByRole('radio', { name: 'Around this note' })
      expect(around.checked).toBe(true)
    })

    it('keeps the scope and the layout when leaving and returning to the Graph tab', async () => {
      await setupGraph()
      fireEvent.click(screen.getByRole('button', { name: 'Graph' }))
      fireEvent.click(await screen.findByRole('radio', { name: 'Whole vault' }))
      const panel = screen.getByRole('tabpanel', { name: 'Graph' })
      fireEvent.click(await within(panel).findByRole('button', { name: /Beta/ }))
      await screen.findByRole('tab', { name: /Beta/, selected: true })
      const calls = vi.mocked(layoutGraph).mock.calls.length
      fireEvent.click(screen.getByRole('tab', { name: 'Graph' }))
      await waitFor(() => expect(screen.getByRole('radio', { name: 'Whole vault' }).checked).toBe(true))
      expect(vi.mocked(layoutGraph).mock.calls.length).toBe(calls)
    })

    it('keeps the focus when Graph is pressed on the Graph tab', async () => {
      await setupGraph()
      fireEvent.click(screen.getByRole('button', { name: 'Graph' }))
      await waitFor(() => expect(screen.getByRole('radio', { name: 'Around this note' }).checked).toBe(true))
      fireEvent.click(screen.getByRole('button', { name: 'Graph' }))
      expect(screen.getByRole('radio', { name: 'Around this note' }).checked).toBe(true)
      expect(screen.getByRole('radio', { name: 'Around this note' }).disabled).toBe(false)
    })

    it('opens a note from the graph list', async () => {
      await setupGraph()
      fireEvent.click(screen.getByRole('button', { name: 'Graph' }))
      await screen.findByText('Around this note')
      const panel = screen.getByRole('tabpanel', { name: 'Graph' })
      fireEvent.click(await within(panel).findByRole('button', { name: /Beta/ }))
      expect(await screen.findByRole('tab', { name: /Beta/, selected: true })).toBeTruthy()
    })

    it('disables the Graph button without a vault', async () => {
      render(<Shell store={createMemoryStore()} storageKind="indexeddb" />)
      const button = await screen.findByRole('button', { name: 'Graph' })
      expect(button.disabled).toBe(true)
    })
  })

  it('opens a legacy tool as a tab from the library', async () => {
    await setup()
    fireEvent.click(await screen.findByRole('button', { name: 'Tools' }))
    expect(await screen.findByRole('tab', { name: /Tools/, selected: true })).toBeTruthy()
  })

  it('creates a new note in a folder', async () => {
    const { store, v } = await setup()
    fireEvent.click(await screen.findByRole('button', { name: 'New note in Findings' }))
    await waitFor(async () => expect((await store.listNotes(v.id)).map(n => n.path)).toContain('Findings/Untitled.md'))
  })

  it('shows the loading text for a persisted note tab while vaults load', () => {
    window.localStorage.setItem('rootbook-workspace-v1', JSON.stringify({
      vaultId: 'v1',
      tabs: [{ kind: 'note', noteId: 'n1' }],
      activeKey: 'note:n1',
    }))
    const store = { ...createMemoryStore(), listVaults: () => new Promise(() => {}) }
    render(<Shell store={store} storageKind="indexeddb" />)
    expect(screen.getByText('Loading note…')).toBeTruthy()
  })

  it('shows the loading text for a persisted report tab while vaults load', async () => {
    window.localStorage.setItem('rootbook-workspace-v1', JSON.stringify({
      vaultId: 'v1',
      tabs: [{ kind: 'report', engagementId: 'e1' }],
      activeKey: 'report:e1',
    }))
    const store = { ...createMemoryStore(), listVaults: () => new Promise(() => {}) }
    render(<Shell store={store} storageKind="indexeddb" />)
    // Long enough for the lazy report view to have loaded.
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(screen.getByText('Loading report…')).toBeTruthy()
    expect(screen.queryByText('This engagement no longer exists')).toBeNull()
  })

  it('restores text whose save failed on close, and forgets it once saved', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    const note = await store.putNote(createNote({ vaultId: v.id, path: 'Findings/F-03.md', body: '# F-03' }))
    const putNote = store.putNote
    let failing = false
    store.putNote = (n) => (failing ? Promise.reject(new Error('disk full')) : putNote(n))
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
    await screen.findByLabelText('Note text')
    failing = true
    setEditorText('Note text', 'kept on failure')
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
    await screen.findByRole('tab', { name: /Tools/, selected: true })
    failing = false
    fireEvent.click(screen.getByRole('tab', { name: /F-03/ }))
    await screen.findByLabelText('Note text')
    expect(getEditorText('Note text')).toBe('kept on failure')
    expect(screen.getByText('Unsaved changes restored')).toBeTruthy()
    await waitFor(async () => expect((await store.getNote(note.id)).body).toBe('kept on failure'))
    await waitFor(() => expect(screen.getByText('Saved')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
    fireEvent.click(screen.getByRole('tab', { name: /F-03/ }))
    await screen.findByLabelText('Note text')
    expect(screen.getByText('Saved')).toBeTruthy()
  })

  it('a tool card Open in tab opens the tool tab', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: v.id, path: 'Blocks.md', body: 'intro\n\n```tool:jwt\n```\n\nend' }))
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Blocks' }))
    await screen.findByLabelText('Note text')
    fireEvent.click(await screen.findByRole('button', { name: 'Open in tab' }))
    expect(await screen.findByRole('tab', { name: /JWT Debugger/, selected: true })).toBeTruthy()
  })

  it('says how many notes kept old links when a rename could not update them', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: v.id, path: 'Recon.md', body: 'recon' }))
    const other = await store.putNote(createNote({ vaultId: v.id, path: 'Other.md', body: 'see [[Recon]]' }))
    const putNote = store.putNote
    store.putNote = (n) => (n.id === other.id ? Promise.reject(new Error('disk full')) : putNote(n))
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Recon' }))
    const name = await screen.findByLabelText('Note name')
    fireEvent.change(name, { target: { value: 'Scope' } })
    fireEvent.blur(name)
    expect((await screen.findByRole('alert')).textContent).toBe('Renamed, but links in 1 notes could not be updated')
    await waitFor(async () => expect((await store.listNotes(v.id)).map((n) => n.path)).toContain('Scope.md'))
  })

  it('closing a tab removes it', async () => {
    await setup()
    fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close F-03' }))
    expect(screen.queryByRole('tab', { name: /F-03/ })).toBeNull()
    expect(screen.getByText('Open a note or a tool from the left')).toBeTruthy()
  })

  async function openPreview(store, body) {
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: v.id, path: 'Index.md', body }))
    return v
  }

  it('clicking a preview link to an existing note opens its tab', async () => {
    const store = createMemoryStore()
    const v = await openPreview(store, 'see [[F-03]]')
    await store.putNote(createNote({ vaultId: v.id, path: 'Findings/F-03.md', body: '# F-03' }))
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Index' }))
    await screen.findByLabelText('Note text')
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    fireEvent.click(await screen.findByRole('link', { name: 'F-03' }))
    expect(await screen.findByRole('tab', { name: /F-03/, selected: true })).toBeTruthy()
  })

  it('clicking a backlink opens the source note', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: v.id, path: 'Target.md', body: '# Target' }))
    await store.putNote(createNote({ vaultId: v.id, path: 'Source.md', body: 'points at [[Target]]' }))
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Target' }))
    await screen.findByLabelText('Note text')
    fireEvent.click(await screen.findByRole('button', { name: /Source/ }))
    expect(await screen.findByRole('tab', { name: /Source/, selected: true })).toBeTruthy()
  })

  it('clicking a preview link to a missing note creates it and opens it', async () => {
    const store = createMemoryStore()
    const v = await openPreview(store, 'see [[Ghost]]')
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Index' }))
    await screen.findByLabelText('Note text')
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    fireEvent.click(await screen.findByRole('link', { name: 'Ghost' }))
    expect(await screen.findByRole('tab', { name: /Ghost/, selected: true })).toBeTruthy()
    const notes = await store.listNotes(v.id)
    expect(notes.map((n) => n.path).sort()).toEqual(['Ghost.md', 'Index.md'])
  })

  it('a link to a deleted note shows as missing and recreates an empty note on click', async () => {
    const store = createMemoryStore()
    const v = await openPreview(store, 'see [[Ghost]]')
    const ghost = await store.putNote(createNote({ vaultId: v.id, path: 'Ghost.md', body: 'old text' }))
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Ghost' }))
    await screen.findByLabelText('Note text')
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('treeitem', { name: 'Ghost' })).toBeNull())
    fireEvent.click(screen.getByRole('treeitem', { name: 'Index' }))
    await screen.findByLabelText('Note text')
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    const link = await screen.findByRole('link', { name: 'Ghost' })
    expect(link.classList.contains('rb-wikilink--missing')).toBe(true)
    fireEvent.click(link)
    expect(await screen.findByRole('tab', { name: /Ghost/, selected: true })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    const notes = await store.listNotes(v.id)
    const recreated = notes.find((n) => n.path === 'Ghost.md')
    expect(recreated.id).not.toBe(ghost.id)
    expect(recreated.body).toBe('')
    expect(notes).toHaveLength(2)
  })

  it('shows the create failure when the store rejects', async () => {
    const store = createMemoryStore()
    await openPreview(store, 'see [[Ghost]]')
    const putNote = store.putNote
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Index' }))
    await screen.findByLabelText('Note text')
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    const link = await screen.findByRole('link', { name: 'Ghost' })
    store.putNote = () => Promise.reject(new Error('disk full'))
    fireEvent.click(link)
    expect((await screen.findByRole('alert')).textContent).toBe('Could not create note: disk full')
    store.putNote = putNote
  })

  it('a link whose target is sanitized reopens the same note on the second click', async () => {
    const store = createMemoryStore()
    const v = await openPreview(store, 'see [[10.10.10.5:8080]]')
    render(<Shell store={store} storageKind="indexeddb" />)
    const openIndexPreview = async () => {
      fireEvent.click(screen.getByRole('treeitem', { name: 'Index' }))
      await screen.findByLabelText('Note text')
      fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
      return screen.findByRole('link', { name: '10.10.10.5:8080' })
    }
    await screen.findByRole('treeitem', { name: 'Index' })
    fireEvent.click(await openIndexPreview())
    expect(await screen.findByRole('tab', { name: /10\.10\.10\.5-8080/, selected: true })).toBeTruthy()
    fireEvent.click(await openIndexPreview())
    expect(await screen.findByRole('tab', { name: /10\.10\.10\.5-8080/, selected: true })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect((await store.listNotes(v.id)).map((n) => n.path).sort()).toEqual(['10.10.10.5-8080.md', 'Index.md'])
  })

  describe('new note from flow', () => {
    afterEach(() => setAdapters(null))

    const stub = (run = () => Promise.resolve({ output: 'out' })) => ({ slug: 'x', fields: [], defaults: {}, run })

    async function runFlow(label) {
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      const box = await screen.findByRole('combobox', { name: 'Search commands' })
      fireEvent.change(box, { target: { value: `New note from flow: ${label}` } })
      fireEvent.keyDown(box, { key: 'Enter' })
    }

    const bodies = async (store, v) => Object.fromEntries((await store.listNotes(v.id)).map((n) => [n.path, n.body]))

    it('creates and opens a note, then numbers a repeat', async () => {
      setAdapters({})
      const { store, v } = await setup()
      await runFlow('Login Entry Flow')
      await screen.findByRole('tab', { name: /Login Entry Flow/, selected: true })
      let all = await bodies(store, v)
      expect(all['Login Entry Flow.md'].startsWith('---\n')).toBe(true)
      expect(all['Login Entry Flow.md']).toContain('- [ ] Login Page')
      await runFlow('Login Entry Flow')
      await waitFor(async () => expect(Object.keys(await bodies(store, v))).toContain('Login Entry Flow 2.md'))
      all = await bodies(store, v)
      expect(Object.keys(all).filter((p) => p.startsWith('Login Entry Flow'))).toHaveLength(2)
    })

    it('treats taken names case-insensitively', async () => {
      setAdapters({})
      const store = createMemoryStore()
      const v = await store.createVault({ name: 'acme', kind: 'engagement' })
      await store.putNote(createNote({ vaultId: v.id, path: 'login entry flow.md', body: 'mine' }))
      render(<Shell store={store} storageKind="indexeddb" />)
      await screen.findByRole('treeitem', { name: 'login entry flow' })
      await runFlow('Login Entry Flow')
      await waitFor(async () => expect(Object.keys(await bodies(store, v))).toContain('Login Entry Flow 2.md'))
      expect((await bodies(store, v))['login entry flow.md']).toBe('mine')
    })

    it('fills tool blocks for a flow with tools', async () => {
      setAdapters({ base64: stub(), url: stub() })
      const { store, v } = await setup()
      await runFlow('Decode Flow')
      await screen.findByRole('tab', { name: /Decode Flow/, selected: true })
      expect((await bodies(store, v))['Decode Flow.md']).toContain('```tool:base64')
    })

    it('keeps an empty fence for a slug whose block text fails', async () => {
      const { store, v } = await setup()
      // A getter that throws makes blockTextFor itself reject.
      setAdapters({ base64: { get fields() { throw new Error('boom') } }, url: stub() })
      await runFlow('Decode Flow')
      await screen.findByRole('tab', { name: /Decode Flow/, selected: true })
      const body = (await bodies(store, v))['Decode Flow.md']
      expect(body).toContain('```tool:base64\n```')
    })

    it('shows an alert when the store rejects', async () => {
      setAdapters({})
      const { store } = await setup()
      store.putNote = () => Promise.reject(new Error('disk full'))
      await runFlow('Decode Flow')
      expect((await screen.findByRole('alert')).textContent).toContain('Could not create note: disk full')
    })
  })

  describe('search', () => {
    const rects = { getClientRects: Range.prototype.getClientRects, getBoundingClientRect: Range.prototype.getBoundingClientRect }
    const field = () => screen.findByRole('textbox', { name: 'Search notes' })
    const type = async (text) => {
      fireEvent.change(await field(), { target: { value: text } })
    }

    async function setupSearch() {
      const store = createMemoryStore()
      const v = await store.createVault({ name: 'acme', kind: 'engagement' })
      await store.putNote(createNote({ vaultId: v.id, path: 'Findings/F-03.md', body: '# F-03\nfirst needle here\nsecond needle there' }))
      await store.putNote(createNote({ vaultId: v.id, path: 'Welcome.md', body: 'welcome\na needle in Welcome' }))
      const other = await store.createVault({ name: 'beta', kind: 'personal' })
      await store.putNote(createNote({ vaultId: other.id, path: 'Beta.md', body: 'beta needle' }))
      render(<Shell store={store} storageKind="indexeddb" />)
      await screen.findByRole('treeitem', { name: 'F-03' })
      return { store, v, other }
    }

    const selected = (label = 'Note text') => {
      const view = getEditorView(label)
      const { from, to } = view.state.selection.main
      return { text: view.state.sliceDoc(from, to), line: view.state.doc.lineAt(from).number }
    }

    beforeEach(() => {
      Range.prototype.getClientRects = () => []
      Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 })
    })

    afterEach(() => {
      for (const [name, original] of Object.entries(rects)) {
        if (original) Range.prototype[name] = original
        else delete Range.prototype[name]
      }
      delete window.matchMedia
    })

    it.each([[{ ctrlKey: true }], [{ metaKey: true }]])('opens with Ctrl/Cmd+Shift+F, focused, tree hidden (%o)', async (modifier) => {
      await setupSearch()
      const event = createEvent.keyDown(window, { key: 'F', shiftKey: true, ...modifier })
      fireEvent(window, event)
      expect(event.defaultPrevented).toBe(true)
      const input = await field()
      await waitFor(() => expect(document.activeElement).toBe(input))
      expect(screen.queryByRole('treeitem')).toBeNull()
    })

    it('leaves Ctrl+Shift+K alone', async () => {
      await setupSearch()
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true, shiftKey: true })
      expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
      expect(screen.queryByRole('textbox', { name: 'Search notes' })).toBeNull()
    })

    it('opens from the palette command', async () => {
      await setupSearch()
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      fireEvent.change(await screen.findByRole('combobox', { name: 'Search commands' }), { target: { value: 'Search notes' } })
      fireEvent.click(await screen.findByRole('option', { name: /Search notes/ }))
      await field()
      expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
    })

    it('the Search button toggles; Escape returns focus to it and brings the tree back', async () => {
      await setupSearch()
      const button = screen.getByRole('button', { name: 'Search' })
      button.focus()
      fireEvent.click(button)
      const input = await field()
      await waitFor(() => expect(document.activeElement).toBe(input))
      fireEvent.keyDown(input, { key: 'Escape' })
      expect(screen.queryByRole('textbox', { name: 'Search notes' })).toBeNull()
      expect(screen.getByRole('treeitem', { name: 'F-03' })).toBeTruthy()
      expect(document.activeElement).toBe(button)
      fireEvent.click(button)
      await field()
      fireEvent.click(button)
      expect(screen.queryByRole('textbox', { name: 'Search notes' })).toBeNull()
    })

    it('Escape is handled by search alone', async () => {
      await setupSearch()
      fireEvent.click(screen.getByRole('button', { name: 'Search' }))
      const seen = vi.fn()
      window.addEventListener('keydown', seen)
      fireEvent.keyDown(await field(), { key: 'Escape' })
      window.removeEventListener('keydown', seen)
      expect(seen).not.toHaveBeenCalled()
    })

    it('opening a hit opens the note and selects the match', async () => {
      await setupSearch()
      fireEvent.click(screen.getByRole('button', { name: 'Search' }))
      await type('needle')
      fireEvent.click(await screen.findByRole('button', { name: /second .*there/ }))
      await screen.findByRole('tab', { name: /F-03/, selected: true })
      await screen.findByLabelText('Note text')
      await waitFor(() => expect(selected()).toEqual({ text: 'needle', line: 3 }))
      // A second hit on the same note selects the new match.
      fireEvent.click(screen.getByRole('button', { name: /first .*here/ }))
      await waitFor(() => expect(selected()).toEqual({ text: 'needle', line: 2 }))
    })

    it('a hit in another note opens it and selects there', async () => {
      await setupSearch()
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      fireEvent.click(screen.getByRole('button', { name: 'Search' }))
      await type('needle')
      fireEvent.click(await screen.findByRole('button', { name: /a .*in Welcome/ }))
      await screen.findByRole('tab', { name: /Welcome/, selected: true })
      await waitFor(() => expect(getEditorText('Note text')).toContain('a needle in Welcome'))
      await waitFor(() => expect(selected()).toEqual({ text: 'needle', line: 2 }))
    })

    it('does not re-fire a reveal when its note is opened again later', async () => {
      await setupSearch()
      fireEvent.click(screen.getByRole('button', { name: 'Search' }))
      await type('needle')
      fireEvent.click(await screen.findByRole('button', { name: /second .*there/ }))
      await waitFor(() => expect(selected().line).toBe(3))
      // Open the other note by other means, then come back and move the caret.
      fireEvent.click(screen.getByRole('button', { name: /a .*in Welcome/ }))
      await waitFor(() => expect(getEditorText('Note text')).toContain('a needle in Welcome'))
      fireEvent.click(screen.getByRole('tab', { name: /F-03/ }))
      await waitFor(() => expect(getEditorText('Note text')).toContain('second needle there'))
      const view = getEditorView('Note text')
      act(() => { view.dispatch({ selection: { anchor: 0 } }) })
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(selected()).toEqual({ text: '', line: 1 })
    })

    it('a one-line editor selection seeds the query', async () => {
      await setupSearch()
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      const view = getEditorView('Note text')
      act(() => { view.dispatch({ selection: { anchor: 7, head: 12 } }) })
      expect(view.state.sliceDoc(7, 12)).toBe('first')
      view.focus()
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true, shiftKey: true })
      expect((await field()).value).toBe('first')
    })

    it('does not reseed from an unfocused editor, a retyped query, or a reopen', async () => {
      await setupSearch()
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      const view = getEditorView('Note text')
      act(() => { view.dispatch({ selection: { anchor: 7, head: 12 } }) })
      // Editor not focused (focus on the tree item): no seed.
      screen.getByRole('treeitem', { name: 'F-03' }).focus()
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true, shiftKey: true })
      const input = await field()
      expect(input.value).toBe('')
      // Typed text survives Ctrl+Shift+F (focus in the field) and a close/reopen via the button.
      fireEvent.change(input, { target: { value: 'bar' } })
      input.focus()
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true, shiftKey: true })
      expect((await field()).value).toBe('bar')
      const button = screen.getByRole('button', { name: 'Search' })
      fireEvent.click(button)
      fireEvent.click(button)
      expect((await field()).value).toBe('bar')
    })

    it('reseeds an open search from a focused one-line editor selection, and keeps the query otherwise', async () => {
      await setupSearch()
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      const view = getEditorView('Note text')
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true, shiftKey: true })
      fireEvent.change(await field(), { target: { value: 'bar' } })
      act(() => { view.dispatch({ selection: { anchor: 7, head: 12 } }) })
      view.focus()
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true, shiftKey: true })
      await waitFor(() => expect((screen.getByRole('textbox', { name: 'Search notes' })).value).toBe('first'))
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Search notes' })))
    })

    it('Escape returns focus to the palette return target; Ctrl+Shift+F leaves an open palette alone', async () => {
      await setupSearch()
      const button = screen.getByRole('button', { name: 'New finding' })
      button.focus()
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      const box = await screen.findByRole('combobox', { name: 'Search commands' })
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true, shiftKey: true })
      expect(screen.getByRole('dialog', { name: 'Command palette' })).toBeTruthy()
      expect(screen.queryByRole('textbox', { name: 'Search notes' })).toBeNull()
      fireEvent.change(box, { target: { value: 'Search notes' } })
      fireEvent.click(await screen.findByRole('option', { name: /Search notes/ }))
      fireEvent.keyDown(await field(), { key: 'Escape' })
      expect(document.activeElement).toBe(button)
    })

    it('keeps the query across a vault switch and shows Loading notes… until the new notes arrive', async () => {
      const { store, other } = await setupSearch()
      const original = store.listNotes
      let release
      fireEvent.click(screen.getByRole('button', { name: 'Search' }))
      await type('needle')
      await screen.findByText('3 matches in 2 notes')
      store.listNotes = (id) => (id === other.id
        ? new Promise((resolve) => { release = () => resolve(original(id)) })
        : original(id))
      fireEvent.change(screen.getByLabelText('Vault'), { target: { value: other.id } })
      await screen.findByText('Loading notes…')
      expect((await field()).value).toBe('needle')
      await waitFor(() => expect(release).toBeTypeOf('function'))
      await act(async () => { release() })
      await screen.findByText('1 match in 1 note')
    })

    it('a deleted note disappears from the results', async () => {
      await setupSearch()
      fireEvent.click(await screen.findByRole('treeitem', { name: 'Welcome' }))
      await screen.findByLabelText('Note text')
      fireEvent.click(screen.getByRole('button', { name: 'Search' }))
      await type('needle')
      await screen.findByText('3 matches in 2 notes')
      fireEvent.click(screen.getByRole('button', { name: 'Delete note' }))
      fireEvent.click(within(screen.getByRole('group', { name: 'Confirm delete' })).getByRole('button', { name: 'Delete' }))
      await screen.findByText('2 matches in 1 note')
      expect(screen.queryByRole('button', { name: /a .*in Welcome/ })).toBeNull()
    })

    it('refocuses the field in the narrow layout after a hit closed the drawer', async () => {
      window.matchMedia = (query) => ({ matches: query.includes('699px'), media: query, addEventListener() {}, removeEventListener() {} })
      await setupSearch()
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true, shiftKey: true })
      await type('needle')
      fireEvent.click(await screen.findByRole('button', { name: /second .*there/ }))
      await screen.findByLabelText('Note text')
      const toggle = screen.getByRole('button', { name: 'Files' })
      await waitFor(() => expect(toggle.getAttribute('aria-expanded')).toBe('false'))
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true, shiftKey: true })
      await waitFor(() => expect(toggle.getAttribute('aria-expanded')).toBe('true'))
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Search notes' })))
    })

    it('opens the drawer in the narrow layout', async () => {
      window.matchMedia = (query) => ({ matches: query.includes('699px'), media: query, addEventListener() {}, removeEventListener() {} })
      await setupSearch()
      const toggle = screen.getByRole('button', { name: 'Files' })
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true, shiftKey: true })
      await field()
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
    })
  })
  describe('pages kept while another tab is shown', () => {
    const openPage = async (title) => {
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      const box = await screen.findByRole('combobox', { name: 'Search commands' })
      fireEvent.change(box, { target: { value: title } })
      fireEvent.click(await screen.findByRole('option', { name: new RegExp(`^${title}`) }))
    }

    it('keeps the text of a tool until its tab is closed', async () => {
      await setup()
      await openPage('Base64')
      fireEvent.change(await screen.findByRole('textbox', { name: 'Input Text' }), { target: { value: 'draft' } })
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      expect(screen.queryByRole('textbox', { name: 'Input Text' })).toBeNull()

      fireEvent.click(screen.getByRole('tab', { name: 'Base64' }))
      expect((await screen.findByRole('textbox', { name: 'Input Text' })).value).toBe('draft')

      fireEvent.click(screen.getByRole('button', { name: 'Close Base64' }))
      await openPage('Base64')
      expect((await screen.findByRole('textbox', { name: 'Input Text' })).value).toBe('')
    })

    it('never writes the text to browser storage', async () => {
      await setup()
      await openPage('Base64')
      fireEvent.change(await screen.findByRole('textbox', { name: 'Input Text' }), { target: { value: 'hunter2-secret' } })
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      expect(window.localStorage.getItem('rootbook-workspace-v1')).toContain('Base64')
      expect(window.localStorage.getItem('rootbook-workspace-v1')).not.toContain('hunter2')
      expect(JSON.stringify(window.history.state)).not.toContain('hunter2')
    })

    it('moves focus to the tab shown when the focused page gets hidden', async () => {
      await setup()
      await openPage('Base64')
      const input = await screen.findByRole('textbox', { name: 'Input Text' })
      input.focus()
      await openPage('F-03')
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('tabpanel')))
    })
  })

  describe('the menu on a phone', () => {
    const files = () => screen.getByRole('button', { name: 'Files' })
    const isOpen = () => files().getAttribute('aria-expanded') === 'true'
    const open = () => {
      fireEvent.click(files())
      expect(isOpen()).toBe(true)
    }

    it('takes focus when opened, and Escape closes it and gives focus back', async () => {
      await setup()
      open()
      const close = screen.getByRole('button', { name: 'Close' })
      expect(document.activeElement).toBe(close)
      fireEvent.keyDown(close, { key: 'Escape' })
      expect(isOpen()).toBe(false)
      expect(document.activeElement).toBe(files())
    })

    it('closes on a tap beside it', async () => {
      await setup()
      expect(document.querySelector('.rb-left__backdrop')).toBeNull()
      open()
      fireEvent.click(document.querySelector('.rb-left__backdrop'))
      expect(isOpen()).toBe(false)
      expect(document.querySelector('.rb-left__backdrop')).toBeNull()
    })

    it('Escape in a form or dialog closes only that', async () => {
      await setup()
      open()
      fireEvent.change(screen.getByLabelText('Vault'), { target: { value: '__new_vault__' } })
      fireEvent.keyDown(screen.getByLabelText('Vault name'), { key: 'Escape' })
      expect(screen.queryByLabelText('Vault name')).toBeNull()
      expect(isOpen()).toBe(true)
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search commands' }), { key: 'Escape' })
      expect(isOpen()).toBe(true)
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(isOpen()).toBe(false)
    })
  })

  describe('backup and restore', () => {
    const PASS = 'correct horse battery'

    it('offers both buttons with a vault open', async () => {
      await setup()
      expect((await screen.findByRole('button', { name: 'Back up vault' })).disabled).toBe(false)
      expect(screen.getByRole('button', { name: 'Restore backup' })).toBeTruthy()
    })

    it('offers only Restore backup without a vault', async () => {
      render(<Shell store={createMemoryStore()} storageKind="indexeddb" />)
      const restore = await screen.findByRole('button', { name: 'Restore backup' })
      expect(restore.disabled).toBe(false)
      expect(screen.queryByRole('button', { name: 'Back up vault' })).toBeNull()
    })

    it('restores a backup into a new vault and switches to it', async () => {
      const { store, v } = await setup()
      const notes = await store.listNotes(v.id)
      const text = await encryptBackup(buildBackupPayload(v, notes), PASS, { iterations: 100000 })
      fireEvent.click(await screen.findByRole('button', { name: 'Restore backup' }))
      const dialog = await screen.findByRole('dialog', { name: 'Restore backup' })
      fireEvent.change(within(dialog).getByLabelText('Backup file'), { target: { files: [new File([text], 'a.rootbook')] } })
      fireEvent.change(within(dialog).getByLabelText('Passphrase'), { target: { value: PASS } })
      fireEvent.submit(within(dialog).getByLabelText('Passphrase').closest('form'))
      await within(dialog).findByText('Restored 1 note.')
      const select = screen.getByLabelText('Vault')
      await waitFor(() => expect(select.options.length).toBeGreaterThanOrEqual(3))
      const names = [...select.options].map((o) => o.textContent)
      expect(names).toContain('acme (restored)')
      const restored = (await store.listVaults()).find((x) => x.name === 'acme (restored)')
      await waitFor(() => expect(select.value).toBe(restored.id))
    })

    it('keeps the palette closed over the backup dialog; Restore backup then starts with an empty passphrase', async () => {
      await setup()
      fireEvent.click(await screen.findByRole('button', { name: 'Back up vault' }))
      const first = await screen.findByRole('dialog', { name: 'Back up vault' })
      fireEvent.change(within(first).getByLabelText('Passphrase'), { target: { value: PASS } })
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      expect(screen.queryByRole('combobox', { name: 'Search commands' })).toBeNull()
      fireEvent.click(within(first).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Back up vault' })).toBeNull())
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      const box = await screen.findByRole('combobox', { name: 'Search commands' })
      fireEvent.change(box, { target: { value: 'Restore backup' } })
      fireEvent.keyDown(box, { key: 'Enter' })
      const second = await screen.findByRole('dialog', { name: 'Restore backup' })
      expect(within(second).getByLabelText('Passphrase').value).toBe('')
    })

    it('opens Export as Markdown from its button and the palette', async () => {
      await setup()
      fireEvent.click(await screen.findByRole('button', { name: 'Export as Markdown' }))
      const dialog = await screen.findByRole('dialog', { name: 'Export as Markdown' })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Export as Markdown' })).toBeNull())
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      const box = await screen.findByRole('combobox', { name: 'Search commands' })
      fireEvent.change(box, { target: { value: 'Export as Markdown' } })
      fireEvent.keyDown(box, { key: 'Enter' })
      expect(await screen.findByRole('dialog', { name: 'Export as Markdown' })).toBeTruthy()
    })

    it('opens Restore backup from the palette', async () => {
      await setup()
      await screen.findByRole('treeitem', { name: 'F-03' })
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
      const box = await screen.findByRole('combobox', { name: 'Search commands' })
      fireEvent.change(box, { target: { value: 'Restore backup' } })
      fireEvent.keyDown(box, { key: 'Enter' })
      expect(await screen.findByRole('dialog', { name: 'Restore backup' })).toBeTruthy()
    })
  })
})

describe('Shell lock', () => {
  // An in-memory BroadcastChannel, so a test never reaches Shells in other test workers.
  let channels
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', { value: createStorageMock(), configurable: true })
    window.sessionStorage.clear()
    channels = new Set()
    class FakeChannel {
      constructor(name) {
        this.name = name
        this.onmessage = null
        channels.add(this)
      }
      postMessage(data) {
        for (const other of channels) if (other !== this && other.name === this.name) other.onmessage?.({ data })
      }
      close() {
        channels.delete(this)
      }
    }
    vi.stubGlobal('BroadcastChannel', FakeChannel)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  const encryptedStore = (autoLockMinutes = 0) => ({
    ...createMemoryStore(),
    kind: 'indexeddb',
    encrypted: true,
    lockInfo: async () => ({ autoLockMinutes, unlockedBy: 'passphrase' }),
  })

  it('shows Lock now only for an encrypted store', async () => {
    const plain = createMemoryStore()
    await plain.createVault({ name: 'acme', kind: 'engagement' })
    render(<Shell store={plain} storageKind="indexeddb" reload={vi.fn()} />)
    await screen.findByRole('option', { name: 'acme' })
    expect(screen.queryByRole('button', { name: 'Lock now' })).toBeNull()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    fireEvent.change(await screen.findByRole('combobox', { name: /command/i }), { target: { value: 'Lock now' } })
    expect(screen.queryByRole('option', { name: /Lock now/ })).toBeNull()
  })

  it('lockNow awaits pending saves', async () => {
    const store = encryptedStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    const note = await store.putNote(createNote({ vaultId: v.id, path: 'F-03.md', body: '# F-03' }))
    const putNote = store.putNote
    const saves = []
    let release
    const gate = new Promise((resolve) => { release = resolve })
    store.putNote = async (n) => {
      await gate
      const saved = await putNote(n)
      saves.push(saved.body)
      return saved
    }
    const reload = vi.fn()
    const otherTab = new BroadcastChannel('rootbook-lock')
    const heard = vi.fn()
    otherTab.onmessage = heard
    render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'typed just before locking')
    // Well inside the 400 ms autosave window.
    fireEvent.click(screen.getByRole('button', { name: 'Lock now' }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(reload).not.toHaveBeenCalled()
    release()
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(saves).toEqual(['typed just before locking'])
    expect((await store.getNote(note.id)).body).toBe('typed just before locking')
    expect(heard).toHaveBeenCalledTimes(1)
    otherTab.close()
  })

  const NOT_LOCKED = 'Could not save your changes, so Rootbook did not lock. Try again.'
  const listenFeedback = () => {
    const seen = []
    const onFeedback = (event) => seen.push(event.detail)
    window.addEventListener('app-feedback', onFeedback)
    return { seen, stop: () => window.removeEventListener('app-feedback', onFeedback) }
  }

  it('says once that some notes are hidden when the store skipped damaged records', async () => {
    const store = encryptedStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: v.id, path: 'F-03.md', body: '# F-03' }))
    let damaged = 0
    store.damagedCount = () => damaged
    const listNotes = store.listNotes
    store.listNotes = async (id) => {
      damaged = 1
      return listNotes(id)
    }
    const feedback = listenFeedback()
    try {
      render(<Shell store={store} storageKind="indexeddb" reload={vi.fn()} />)
      await screen.findByRole('treeitem', { name: 'F-03' })
      await waitFor(() => expect(feedback.seen).toEqual([
        expect.objectContaining({ message: 'Some notes could not be decrypted and are hidden.', type: 'error' }),
      ]))
      // A later listing does not say it again.
      await store.createVault({ name: 'second', kind: 'personal' })
      fireEvent.click(screen.getByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      expect(feedback.seen).toHaveLength(1)
    } finally {
      feedback.stop()
    }
  })

  it('Lock now keeps the vault open and says so when a pending save fails', async () => {
    const store = encryptedStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    const note = await store.putNote(createNote({ vaultId: v.id, path: 'F-03.md', body: '# F-03' }))
    const putNote = store.putNote
    let failing = true
    store.putNote = (n) => (failing ? Promise.reject(new Error('disk full')) : putNote(n))
    const reload = vi.fn()
    const feedback = listenFeedback()
    try {
      render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      setEditorText('Note text', 'must not be lost')
      fireEvent.click(screen.getByRole('button', { name: 'Lock now' }))
      await waitFor(() => expect(feedback.seen).toEqual([expect.objectContaining({ message: NOT_LOCKED, type: 'error' })]))
      expect(reload).not.toHaveBeenCalled()
      expect(getEditorText('Note text')).toBe('must not be lost')
      // Once saving works again, Lock now saves the text and locks.
      failing = false
      fireEvent.click(screen.getByRole('button', { name: 'Lock now' }))
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
      expect((await store.getNote(note.id)).body).toBe('must not be lost')
    } finally {
      feedback.stop()
    }
  })

  // F-03's save fails after it is closed (F-04 opened), leaving a draft in Shell.
  async function closedNoteWithFailedDraft(store, reload) {
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    const note = await store.putNote(createNote({ vaultId: v.id, path: 'F-03.md', body: '# F-03' }))
    await store.putNote(createNote({ vaultId: v.id, path: 'F-04.md', body: '# F-04' }))
    const putNote = store.putNote
    const control = { failing: true }
    store.putNote = (n) => (control.failing ? Promise.reject(new Error('disk full')) : putNote(n))
    render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'closed draft text')
    fireEvent.click(screen.getByRole('treeitem', { name: 'F-04' }))
    await waitFor(() => expect(getEditorText('Note text')).toBe('# F-04'))
    // Let the failed save of F-03 land as a draft.
    await new Promise((resolve) => setTimeout(resolve, 20))
    return { note, control }
  }

  it('Lock now refuses and names a closed note whose draft will not save, then saves it once it can', async () => {
    const store = encryptedStore()
    const reload = vi.fn()
    const feedback = listenFeedback()
    try {
      const { note, control } = await closedNoteWithFailedDraft(store, reload)
      fireEvent.click(screen.getByRole('button', { name: 'Lock now' }))
      await waitFor(() => expect(feedback.seen).toEqual([
        expect.objectContaining({ message: 'Could not save “F-03”, so Rootbook did not lock. Try again.', type: 'error' }),
      ]))
      expect(reload).not.toHaveBeenCalled()
      control.failing = false
      fireEvent.click(screen.getByRole('button', { name: 'Lock now' }))
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
      expect((await store.getNote(note.id)).body).toBe('closed draft text')
    } finally {
      feedback.stop()
    }
  })

  it('a closed note’s draft that another tab overtook is kept as a conflict copy on Lock now', async () => {
    const store = encryptedStore()
    const reload = vi.fn()
    const { note, control } = await closedNoteWithFailedDraft(store, reload)
    control.failing = false
    const stored = await store.getNote(note.id)
    await store.putNote({ ...stored, body: '# F-03 from the other tab' })
    fireEvent.click(screen.getByRole('button', { name: 'Lock now' }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect((await store.getNote(note.id)).body).toBe('# F-03 from the other tab')
    const copy = (await store.listNotes(note.vaultId)).find((n) => n.path.startsWith('F-03 (conflict '))
    expect(copy.body).toBe('closed draft text')
  })

  it('auto-lock still locks when a closed note’s draft will not save', async () => {
    const store = encryptedStore(1)
    const reload = vi.fn()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await closedNoteWithFailedDraft(store, reload)
      await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60000) })
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    } finally {
      vi.useRealTimers()
    }
  })

  it('Lock now gives up after 5 seconds on a save that never settles, without locking', async () => {
    const store = encryptedStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: v.id, path: 'F-03.md', body: '# F-03' }))
    store.putNote = () => new Promise(() => {})
    const reload = vi.fn()
    const feedback = listenFeedback()
    render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'stuck')
    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Lock now' }))
      await act(async () => { await vi.advanceTimersByTimeAsync(4900) })
      expect(feedback.seen).toEqual([])
      await act(async () => { await vi.advanceTimersByTimeAsync(200) })
      expect(feedback.seen).toEqual([expect.objectContaining({ message: NOT_LOCKED, type: 'error' })])
      expect(reload).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      feedback.stop()
    }
  })

  it('auto-lock still locks when the pending save fails', async () => {
    const store = encryptedStore(1)
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: v.id, path: 'F-03.md', body: '# F-03' }))
    store.putNote = () => Promise.reject(new Error('disk full'))
    const reload = vi.fn()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      setEditorText('Note text', 'unsaved at idle')
      await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60000) })
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    } finally {
      vi.useRealTimers()
    }
  })

  it('locks from the palette', async () => {
    const store = encryptedStore()
    await store.createVault({ name: 'acme', kind: 'engagement' })
    const reload = vi.fn()
    render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
    await screen.findByRole('option', { name: 'acme' })
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const box = await screen.findByRole('combobox', { name: /command/i })
    fireEvent.change(box, { target: { value: 'Lock now' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })

  it('reloads when another tab changes the lock, without announcing again', async () => {
    const store = createMemoryStore()
    await store.createVault({ name: 'acme', kind: 'engagement' })
    const reload = vi.fn()
    render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
    await screen.findByRole('option', { name: 'acme' })
    const otherTab = new BroadcastChannel('rootbook-lock')
    const heard = vi.fn()
    otherTab.onmessage = heard
    otherTab.postMessage({ type: 'lock-change' })
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(heard).not.toHaveBeenCalled()
    otherTab.close()
  })

  it('saves what was just typed before reloading for another tab’s lock change', async () => {
    const store = encryptedStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    const note = await store.putNote(createNote({ vaultId: v.id, path: 'F-03.md', body: '# F-03' }))
    const reload = vi.fn()
    const order = []
    const putNote = store.putNote
    store.putNote = async (n) => {
      const saved = await putNote(n)
      order.push('saved')
      return saved
    }
    reload.mockImplementation(() => order.push('reload'))
    render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'typed in this tab')
    const otherTab = new BroadcastChannel('rootbook-lock')
    otherTab.postMessage({ type: 'lock-change' })
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(order).toEqual(['saved', 'reload'])
    expect((await store.getNote(note.id)).body).toBe('typed in this tab')
    otherTab.close()
  })

  it('still reloads for another tab’s lock change when a save fails', async () => {
    const store = encryptedStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: v.id, path: 'F-03.md', body: '# F-03' }))
    store.putNote = () => Promise.reject(new Error('LOCKED_ELSEWHERE'))
    const reload = vi.fn()
    render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'cannot be saved')
    const otherTab = new BroadcastChannel('rootbook-lock')
    otherTab.postMessage({ type: 'lock-change' })
    otherTab.postMessage({ type: 'lock-change' })
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(reload).toHaveBeenCalledTimes(1)
    otherTab.close()
  })

  it('re-reads the auto-lock time, without reloading, when another tab changes a lock setting', async () => {
    let minutes = 60
    const store = { ...encryptedStore(), lockInfo: vi.fn(async () => ({ autoLockMinutes: minutes, unlockedBy: 'passphrase' })) }
    await store.createVault({ name: 'acme', kind: 'engagement' })
    const reload = vi.fn()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
      await screen.findByRole('option', { name: 'acme' })
      await waitFor(() => expect(store.lockInfo).toHaveBeenCalledTimes(1))
      const otherTab = new BroadcastChannel('rootbook-lock')
      minutes = 5
      otherTab.postMessage({ type: 'lock-settings' })
      await waitFor(() => expect(store.lockInfo).toHaveBeenCalledTimes(2))
      expect(reload).not.toHaveBeenCalled()
      // The new 5-minute timer runs, not the old 60-minute one.
      await act(async () => { await vi.advanceTimersByTimeAsync(6 * 60000) })
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
      otherTab.close()
    } finally {
      vi.useRealTimers()
    }
  })

  it('locks itself after the auto-lock time with no activity', async () => {
    const store = encryptedStore(5)
    await store.createVault({ name: 'acme', kind: 'engagement' })
    const reload = vi.fn()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
      await screen.findByRole('option', { name: 'acme' })
      await act(async () => { await vi.advanceTimersByTimeAsync(4 * 60000) })
      expect(reload).not.toHaveBeenCalled()
      await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60000) })
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    } finally {
      vi.useRealTimers()
    }
  })

  it('has no lock settings for the memory store', async () => {
    const plain = createMemoryStore()
    await plain.createVault({ name: 'acme', kind: 'engagement' })
    render(<Shell store={plain} storageKind="indexeddb" reload={vi.fn()} />)
    await screen.findByRole('option', { name: 'acme' })
    expect(screen.queryByRole('button', { name: /^Lock/ })).toBeNull()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    fireEvent.change(await screen.findByRole('combobox', { name: /command/i }), { target: { value: 'Lock' } })
    expect(screen.queryByRole('option', { name: /Lock notes with a passphrase|Lock settings/ })).toBeNull()
  })

  it('opens the setup dialog from "Lock notes…" and the palette for a plain IndexedDB store', async () => {
    const store = { ...createMemoryStore(), kind: 'indexeddb', encrypted: false, lockInfo: async () => null }
    await store.createVault({ name: 'acme', kind: 'engagement' })
    render(<Shell store={store} storageKind="indexeddb" reload={vi.fn()} />)
    await screen.findByRole('option', { name: 'acme' })
    fireEvent.click(screen.getByRole('button', { name: 'Lock notes…' }))
    expect(await screen.findByRole('dialog', { name: 'Lock notes with a passphrase' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Lock notes with a passphrase' })).toBeNull())
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    fireEvent.change(await screen.findByRole('combobox', { name: /command/i }), { target: { value: 'Lock notes with' } })
    fireEvent.click(await screen.findByRole('option', { name: /Lock notes with a passphrase/ }))
    expect(await screen.findByRole('dialog', { name: 'Lock notes with a passphrase' })).toBeTruthy()
  })

  it('"Back up vault first" closes the lock dialog and opens the backup dialog', async () => {
    const store = { ...createMemoryStore(), kind: 'indexeddb', encrypted: false, lockInfo: async () => null }
    await store.createVault({ name: 'acme', kind: 'engagement' })
    render(<Shell store={store} storageKind="indexeddb" reload={vi.fn()} />)
    await screen.findByRole('option', { name: 'acme' })
    fireEvent.click(screen.getByRole('button', { name: 'Lock notes…' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Back up vault first' }))
    expect(await screen.findByRole('dialog', { name: 'Back up vault' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Lock notes with a passphrase' })).toBeNull()
  })

  it('shows Lock settings for an encrypted store', async () => {
    const store = encryptedStore()
    await store.createVault({ name: 'acme', kind: 'engagement' })
    render(<Shell store={store} storageKind="indexeddb" reload={vi.fn()} />)
    await screen.findByRole('option', { name: 'acme' })
    fireEvent.click(screen.getByRole('button', { name: 'Lock settings' }))
    expect(await screen.findByRole('dialog', { name: 'Lock settings' })).toBeTruthy()
  })

  it('opens the new-passphrase dialog at once after a recovery-key unlock', async () => {
    const store = { ...encryptedStore(), lockInfo: async () => ({ autoLockMinutes: 0, unlockedBy: 'recovery' }) }
    await store.createVault({ name: 'acme', kind: 'engagement' })
    render(<Shell store={store} storageKind="indexeddb" reload={vi.fn()} initialLockMode="change" />)
    expect(await screen.findByRole('dialog', { name: 'Set a new passphrase' })).toBeTruthy()
    expect(screen.getByLabelText('New passphrase')).toBeTruthy()
  })

  it('restarts its own auto-lock timer when the dialog changes the time', async () => {
    const factory = new IDBFactory()
    const dbName = `s-${crypto.randomUUID()}`
    const plain = await createIndexedDbStore({ dbName, indexedDB: factory })
    await plain.createVault({ name: 'acme', kind: 'engagement' })
    const prepared = await prepareLock(plain, 'correct horse battery staple', { iterations: 1000 })
    await prepared.commit()
    const handle = await openVaultStore({ dbName, indexedDB: factory })
    const store = await handle.unlock('correct horse battery staple', 'passphrase')
    const lockInfo = vi.spyOn(store, 'lockInfo')
    render(<Shell store={store} storageKind="indexeddb" reload={vi.fn()} />)
    await screen.findByRole('option', { name: 'acme' })
    await waitFor(() => expect(lockInfo).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Lock settings' }))
    const select = await screen.findByLabelText('Auto-lock')
    await waitFor(() => expect(select.disabled).toBe(false))
    const before = lockInfo.mock.calls.length
    fireEvent.change(select, { target: { value: '0' } })
    await screen.findByText('Auto-lock is off.')
    await waitFor(() => expect(lockInfo.mock.calls.length).toBeGreaterThan(before))
    expect((await lockInfo.mock.results.at(-1).value).autoLockMinutes).toBe(0)
  })

  const LOCK_PW = 'correct horse battery staple'
  async function realLockedStore(autoLockMinutes) {
    const factory = new IDBFactory()
    const dbName = `s-${crypto.randomUUID()}`
    const plain = await createIndexedDbStore({ dbName, indexedDB: factory })
    await plain.createVault({ name: 'acme', kind: 'engagement' })
    const prepared = await prepareLock(plain, LOCK_PW, { iterations: 1000, autoLockMinutes })
    await prepared.commit()
    return (await openVaultStore({ dbName, indexedDB: factory })).unlock(LOCK_PW, 'passphrase')
  }

  // Opens Lock settings and makes a new recovery key, which stays on screen until saved.
  async function showNewRecoveryKey() {
    fireEvent.click(screen.getByRole('button', { name: 'Lock settings' }))
    const button = await screen.findByRole('button', { name: 'New recovery key' })
    await waitFor(() => expect(button.disabled).toBe(false))
    fireEvent.click(button)
    fireEvent.change(screen.getByLabelText('Current passphrase'), { target: { value: LOCK_PW } })
    fireEvent.click(screen.getByRole('button', { name: 'Make new recovery key' }))
    await screen.findByLabelText('Recovery key')
  }

  it('auto-lock waits while a new recovery key is unsaved, then starts a fresh timer', async () => {
    const store = await realLockedStore(1)
    const reload = vi.fn()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
      await screen.findByRole('option', { name: 'acme' })
      await showNewRecoveryKey()
      await act(async () => { await vi.advanceTimersByTimeAsync(3 * 60000) })
      expect(reload).not.toHaveBeenCalled()
      expect(screen.getByLabelText('Recovery key').value).not.toBe('')
      fireEvent.click(screen.getByLabelText('I have saved my recovery key somewhere safe'))
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      // A fresh timer: not locked well inside the minute, locked after it.
      await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
      expect(reload).not.toHaveBeenCalled()
      await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60000) })
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    } finally {
      vi.useRealTimers()
    }
  })

  it('Lock now refuses while a new recovery key is unsaved', async () => {
    const store = await realLockedStore(0)
    const reload = vi.fn()
    const feedback = listenFeedback()
    try {
      render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
      await screen.findByRole('option', { name: 'acme' })
      await showNewRecoveryKey()
      fireEvent.click(screen.getByRole('button', { name: 'Lock now', hidden: true }))
      await waitFor(() => expect(feedback.seen).toEqual([
        expect.objectContaining({ message: 'Save your new recovery key first, so Rootbook did not lock.', type: 'error' }),
      ]))
      expect(reload).not.toHaveBeenCalled()
      expect(screen.getByLabelText('Recovery key').value).not.toBe('')
    } finally {
      feedback.stop()
    }
  })

  it('waits to follow another tab’s lock change until a new recovery key is saved', async () => {
    const store = await realLockedStore(0)
    const reload = vi.fn()
    render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
    await screen.findByRole('option', { name: 'acme' })
    await showNewRecoveryKey()
    const otherTab = new BroadcastChannel('rootbook-lock')
    otherTab.postMessage({ type: 'lock-change' })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Recovery key').value).not.toBe('')
    fireEvent.click(screen.getByLabelText('I have saved my recovery key somewhere safe'))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    otherTab.close()
  })

  it('Ctrl/Cmd+K does not open the palette over the lock or backup dialog', async () => {
    const store = await realLockedStore(0)
    const reload = vi.fn()
    render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
    await screen.findByRole('option', { name: 'acme' })
    await showNewRecoveryKey()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    fireEvent.keyDown(window, { key: 'k', metaKey: true })
    expect(screen.queryByRole('combobox', { name: /command/i })).toBeNull()
    fireEvent.click(screen.getByLabelText('I have saved my recovery key somewhere safe'))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Back up vault' }))
    await screen.findByRole('dialog', { name: 'Back up vault' })
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(screen.queryByRole('combobox', { name: /command/i })).toBeNull()
    expect(reload).not.toHaveBeenCalled()
  })

  it('does not turn the lock off while a pending save fails', async () => {
    const factory = new IDBFactory()
    const dbName = `s-${crypto.randomUUID()}`
    const plain = await createIndexedDbStore({ dbName, indexedDB: factory })
    const v = await plain.createVault({ name: 'acme', kind: 'engagement' })
    await plain.putNote(createNote({ vaultId: v.id, path: 'F-03.md', body: '# F-03' }))
    const prepared = await prepareLock(plain, 'correct horse battery staple', { iterations: 1000 })
    await prepared.commit()
    const store = await (await openVaultStore({ dbName, indexedDB: factory })).unlock('correct horse battery staple', 'passphrase')
    store.putNote = () => Promise.reject(new Error('disk full'))
    const reload = vi.fn()
    render(<Shell store={store} storageKind="indexeddb" reload={reload} />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'must not be lost')
    fireEvent.click(screen.getByRole('button', { name: 'Lock settings' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off lock' }))
    fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'correct horse battery staple' } })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    expect(await screen.findByText('Could not save your changes, so Rootbook did not turn off the lock. Try again.')).toBeTruthy()
    expect(reload).not.toHaveBeenCalled()
    expect((await openVaultStore({ dbName, indexedDB: factory })).locked).toBe(true)
    expect(getEditorText('Note text')).toBe('must not be lost')
  })

  describe('another tab changed the open note', () => {
    function feedbackMessages() {
      const seen = []
      const onFeedback = (event) => seen.push(event.detail.message)
      window.addEventListener('app-feedback', onFeedback)
      return { seen, stop: () => window.removeEventListener('app-feedback', onFeedback) }
    }

    it('keeps the clashing text as a conflict copy and shows the newer version', async () => {
      const { store, v } = await setup()
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      const [stored] = await store.listNotes(v.id)
      await store.putNote({ ...stored, body: '# F-03 from the other tab' })
      const feedback = feedbackMessages()
      setEditorText('Note text', 'my unsaved text')
      await waitFor(async () => expect((await store.listNotes(v.id)).length).toBe(2))
      const notes = await store.listNotes(v.id)
      const copy = notes.find((n) => n.id !== stored.id)
      expect(copy.path).toMatch(/^Findings\/F-03 \(conflict \d{4}-\d\d-\d\d \d{4}\)\.md$/)
      expect(copy.body).toBe('my unsaved text')
      expect((await store.getNote(stored.id)).body).toBe('# F-03 from the other tab')
      await waitFor(() => expect(getEditorText('Note text')).toBe('# F-03 from the other tab'))
      expect(feedback.seen[0]).toMatch(/^“F-03” was changed in another tab\. Your version was saved as “F-03 \(conflict /)
      feedback.stop()
    })

    it('typing on through a clash updates the one conflict copy instead of making more', async () => {
      const { store, v } = await setup()
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      const [stored] = await store.listNotes(v.id)
      await store.putNote({ ...stored, body: '# F-03 from the other tab' })
      // Hold this tab's first save of F-03, so more text is typed while it runs.
      const putNote = store.putNote
      let release
      const gate = new Promise((resolve) => { release = resolve })
      let held = false
      store.putNote = async (n) => {
        if (n.id === stored.id && !held) {
          held = true
          await gate
        }
        return putNote(n)
      }
      const feedback = feedbackMessages()
      setEditorText('Note text', 'one')
      await waitFor(() => expect(held).toBe(true))
      setEditorText('Note text', 'one two')
      release()
      await waitFor(async () => {
        const copies = (await store.listNotes(v.id)).filter((n) => n.id !== stored.id)
        expect(copies.map((n) => n.body)).toEqual(['one two'])
      })
      await waitFor(() => expect(getEditorText('Note text')).toBe('# F-03 from the other tab'))
      expect(feedback.seen).toHaveLength(1)
      feedback.stop()
    })

    it('keeps text typed into a note deleted in another tab', async () => {
      const { store, v } = await setup()
      fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
      await screen.findByLabelText('Note text')
      const [stored] = await store.listNotes(v.id)
      await store.deleteNote(stored.id)
      const feedback = feedbackMessages()
      setEditorText('Note text', 'still mine')
      await waitFor(async () => expect((await store.listNotes(v.id)).length).toBe(1))
      const [copy] = await store.listNotes(v.id)
      expect(copy.id).not.toBe(stored.id)
      expect(copy.body).toBe('still mine')
      expect(feedback.seen[0]).toMatch(/^“F-03” was deleted in another tab\./)
      feedback.stop()
    })
  })
})
