/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import Shell from './Shell.jsx'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { getEditorText } from '../editor/editorTestUtils.js'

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

  it('closing a tab removes it', async () => {
    await setup()
    fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close F-03' }))
    expect(screen.queryByRole('tab', { name: /F-03/ })).toBeNull()
    expect(screen.getByText('Open a note or a tool from the left')).toBeTruthy()
  })
})
