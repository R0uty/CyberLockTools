/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import App from './App.jsx'
import { createMemoryStore } from './vault/store.js'
import { LAB_NOTES_VAULT_ID, MIGRATION_KEY } from './vault/migrateLabNotes.js'

const createMemoryStoreAs = (kind) => ({ ...createMemoryStore(), kind })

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

describe('App boot', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: createStorageMock(),
      configurable: true
    })
    window.sessionStorage.clear()
  })

  afterEach(() => {
    cleanup()
  })

  it('boots into a welcome vault on first run', async () => {
    render(<App openStore={async () => createMemoryStoreAs('indexeddb')} readCases={() => []} />)
    const boot = screen.getByText('Opening your vault…')
    expect(boot.getAttribute('role')).toBe('status')
    expect(await screen.findByRole('treeitem', { name: 'Welcome' })).toBeTruthy()
  })

  it('imports Lab Notes cases on boot', async () => {
    render(
      <App
        openStore={async () => createMemoryStoreAs('indexeddb')}
        readCases={() => [{ id: 'c1', title: 'Old case', tags: [], notes: '', snapshot: {} }]}
      />
    )
    expect(await screen.findByRole('option', { name: 'Lab Notes (imported)' })).toBeTruthy()
    expect(await screen.findByText('Imported 1 Lab Notes case files')).toBeTruthy()
  })

  it('still boots into a vault when the Lab Notes import fails', async () => {
    render(
      <App
        openStore={async () => createMemoryStoreAs('indexeddb')}
        readCases={() => {
          throw new Error('bad data')
        }}
      />
    )
    expect(await screen.findByRole('treeitem', { name: 'Welcome' })).toBeTruthy()
    expect(await screen.findByText('Could not import Lab Notes: bad data')).toBeTruthy()
  })

  it('shows a boot error and no status when the store cannot open', async () => {
    render(
      <App
        openStore={async () => {
          throw new Error('disk full')
        }}
        readCases={() => []}
      />
    )
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('disk full')
    expect(screen.queryByText('Opening your vault…')).toBeNull()
  })

  it('shows not-saved banner on memory store', async () => {
    render(<App openStore={async () => createMemoryStore()} readCases={() => []} />)
    const banner = await screen.findByText(/Not saved: storage unavailable/)
    expect(banner.getAttribute('role')).toBe('alert')
  })

  it('creates My vault with Welcome alongside the Lab Notes import', async () => {
    const store = createMemoryStoreAs('indexeddb')
    render(
      <App
        openStore={async () => store}
        readCases={() => [{ id: 'c1', title: 'Old case', tags: [], notes: '', snapshot: {} }]}
      />
    )
    expect(await screen.findByRole('option', { name: 'My vault' })).toBeTruthy()
    // A first-time Lab Notes user opens on My vault and sees Welcome.
    expect(await screen.findByRole('treeitem', { name: 'Welcome' })).toBeTruthy()
    const vaults = await store.listVaults()
    expect(vaults.map((v) => v.name).sort()).toEqual(['Lab Notes (imported)', 'My vault'])
    const mine = vaults.find((v) => v.name === 'My vault')
    const [welcome] = await store.listNotes(mine.id)
    expect(welcome.path).toBe('Welcome.md')
    expect(welcome.body).toContain('were imported into "Lab Notes (imported)"')
  })

  it('creates My vault for a user who only has the Lab Notes import vault', async () => {
    const store = createMemoryStoreAs('indexeddb')
    await store.createVault({ id: LAB_NOTES_VAULT_ID, name: 'Lab Notes (imported)', kind: 'personal' })
    await store.setMeta(MIGRATION_KEY, { at: 'earlier', migrated: 1 })
    render(<App openStore={async () => store} readCases={() => []} />)
    expect(await screen.findByRole('option', { name: 'My vault' })).toBeTruthy()
    const mine = (await store.listVaults()).find((v) => v.name === 'My vault')
    const [welcome] = await store.listNotes(mine.id)
    expect(welcome.body).toContain('were imported into "Lab Notes (imported)"')
  })

  it('leaves out the import bullet when nothing was imported', async () => {
    const store = createMemoryStoreAs('indexeddb')
    render(<App openStore={async () => store} readCases={() => []} />)
    await screen.findByRole('treeitem', { name: 'Welcome' })
    const [mine] = await store.listVaults()
    const [welcome] = await store.listNotes(mine.id)
    expect(welcome.body).toContain('Your notes stay in this browser')
    expect(welcome.body).not.toContain('Lab Notes')
  })

  it('does not add My vault when another vault already exists', async () => {
    const store = createMemoryStoreAs('indexeddb')
    await store.createVault({ name: 'acme', kind: 'engagement' })
    render(<App openStore={async () => store} readCases={() => []} />)
    expect(await screen.findByRole('option', { name: 'acme' })).toBeTruthy()
    expect((await store.listVaults()).map((v) => v.name)).toEqual(['acme'])
  })

  it('creates a single My vault under StrictMode', async () => {
    const store = createMemoryStoreAs('indexeddb')
    render(
      <React.StrictMode>
        <App openStore={async () => store} readCases={() => []} />
      </React.StrictMode>
    )
    await screen.findByRole('treeitem', { name: 'Welcome' })
    expect((await store.listVaults()).length).toBe(1)
  })
})
