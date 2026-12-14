/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import Shell from './Shell.jsx'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { setAdapters } from '../blocks/adapters.js'
import { getEditorText, setEditorText } from '../editor/editorTestUtils.js'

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
})
