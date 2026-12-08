/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import Shell from './Shell.jsx'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'

vi.mock('./LegacyView.jsx', () => ({
  default: function FakeLegacyView({ tab }) {
    if (tab.kind === 'tool' && tab.title === 'Boom') throw new Error('tool exploded')
    return <p>{`legacy ${tab.kind}`}</p>
  },
}))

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
    },
  }
}

describe('TabErrorBoundary', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', { value: createStorageMock(), configurable: true })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('contains a tab that throws and lets the user close it', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: v.id, path: 'F-03.md', body: '# F-03' }))
    window.localStorage.setItem('rootbook-workspace-v1', JSON.stringify({
      vaultId: v.id,
      tabs: [{ kind: 'view', view: 'about' }, { kind: 'tool', title: 'Boom' }],
      activeKey: 'tool:Boom',
    }))

    render(<Shell store={store} storageKind="indexeddb" />)

    expect(screen.getByText('This tab could not be displayed.')).toBeTruthy()
    expect(screen.getByText('tool exploded')).toBeTruthy()
    expect(await screen.findByRole('treeitem', { name: 'F-03' })).toBeTruthy()

    // Switching tabs resets the boundary; switching back shows the error again.
    fireEvent.click(screen.getByRole('tab', { name: /About/ }))
    expect(screen.queryByText('This tab could not be displayed.')).toBeNull()
    expect(screen.getByText('legacy view')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /Boom/ }))
    expect(screen.getByText('This tab could not be displayed.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close tab' }))
    expect(screen.queryByText('This tab could not be displayed.')).toBeNull()
    expect(screen.queryByRole('tab', { name: /Boom/ })).toBeNull()
    expect(screen.getByText('legacy view')).toBeTruthy()
  })
})
