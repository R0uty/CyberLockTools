/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Shell from './Shell.jsx'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'

configure({ asyncUtilTimeout: 5000 })

let props = null
vi.mock('./SearchPanel.jsx', () => ({
  default: (p) => {
    props = p
    return <div>search stub</div>
  },
}))

function storageMock() {
  let store = {}
  return {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v) },
    removeItem: (k) => { delete store[k] },
    clear: () => { store = {} },
  }
}

describe('Shell search with a stale hit', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', { value: storageMock(), configurable: true })
    window.sessionStorage.clear()
    props = null
  })
  afterEach(cleanup)

  it('opening a hit for a deleted note opens nothing and does not throw', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    const note = createNote({ vaultId: v.id, path: 'Gone.md', body: 'x' })
    await store.putNote(note)
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Gone' }))
    await screen.findByLabelText('Note text')
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(props).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Confirm delete' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryAllByRole('tab')).toHaveLength(0))
    expect(() => act(() => props.onOpenHit(note.id, { from: 0, to: 1, text: 'x', line: 1 }))).not.toThrow()
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
  })
})
