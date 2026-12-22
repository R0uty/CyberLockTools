/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from './App.jsx'
import { createMemoryStore } from './vault/store.js'
const LAB_NOTES_VAULT_ID = 'vault:lab-notes'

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
    render(<App openStore={async () => createMemoryStoreAs('indexeddb')} />)
    const boot = screen.getByText('Opening your vault…')
    expect(boot.getAttribute('role')).toBe('status')
    expect(await screen.findByRole('treeitem', { name: 'Welcome' })).toBeTruthy()
  })

  it('shows a boot error and no status when the store cannot open', async () => {
    render(
      <App
        openStore={async () => {
          throw new Error('disk full')
        }}
       
      />
    )
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('disk full')
    expect(screen.queryByText('Opening your vault…')).toBeNull()
  })

  it('shows not-saved banner on memory store', async () => {
    render(<App openStore={async () => createMemoryStore()} />)
    const banner = await screen.findByText(/Not saved: storage unavailable/)
    expect(banner.getAttribute('role')).toBe('alert')
  })

  it('creates My vault for a user who only has the Lab Notes import vault', async () => {
    const store = createMemoryStoreAs('indexeddb')
    await store.createVault({ id: LAB_NOTES_VAULT_ID, name: 'Lab Notes (imported)', kind: 'personal' })
    render(<App openStore={async () => store} />)
    expect(await screen.findByRole('option', { name: 'My vault' })).toBeTruthy()
    const mine = (await store.listVaults()).find((v) => v.name === 'My vault')
    const [welcome] = await store.listNotes(mine.id)
    expect(welcome.body).toContain('were imported into "Lab Notes (imported)"')
  })

  it('leaves out the import bullet when nothing was imported', async () => {
    const store = createMemoryStoreAs('indexeddb')
    render(<App openStore={async () => store} />)
    await screen.findByRole('treeitem', { name: 'Welcome' })
    const [mine] = await store.listVaults()
    const [welcome] = await store.listNotes(mine.id)
    expect(welcome.body).toContain('Your notes stay in this browser')
    expect(welcome.body).not.toContain('Lab Notes')
  })

  it('does not add My vault when another vault already exists', async () => {
    const store = createMemoryStoreAs('indexeddb')
    await store.createVault({ name: 'acme', kind: 'engagement' })
    render(<App openStore={async () => store} />)
    expect(await screen.findByRole('option', { name: 'acme' })).toBeTruthy()
    expect((await store.listVaults()).map((v) => v.name)).toEqual(['acme'])
  })

  it('creates a single My vault under StrictMode', async () => {
    const store = createMemoryStoreAs('indexeddb')
    render(
      <React.StrictMode>
        <App openStore={async () => store} />
      </React.StrictMode>
    )
    await screen.findByRole('treeitem', { name: 'Welcome' })
    expect((await store.listVaults()).length).toBe(1)
  })
  it('shows the unlock screen for a locked store and reads no vault before unlock', async () => {
    const store = { ...createMemoryStoreAs('indexeddb'), encrypted: true, lockInfo: async () => ({ autoLockMinutes: 0, unlockedBy: 'passphrase' }) }
    const listVaults = vi.spyOn(store, 'listVaults')
    await store.createVault({ name: 'acme', kind: 'engagement' })
    listVaults.mockClear()
    const coded = (code, message) => Object.assign(new Error(message), { code })
    const handle = {
      kind: 'locked',
      locked: true,
      unlock: vi.fn(async (text) => {
        if (text !== 'right passphrase here') throw coded('WRONG_PASSPHRASE', 'Wrong passphrase.')
        return store
      }),
    }
    render(<App openStore={async () => handle} />)
    const field = await screen.findByLabelText('Passphrase')
    expect(screen.getByRole('heading', { name: 'Rootbook is locked' })).toBeTruthy()
    expect(listVaults).not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: 'nope' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong passphrase.')
    expect(listVaults).not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: 'right passphrase here' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect(await screen.findByRole('option', { name: 'acme' })).toBeTruthy()
    expect(screen.queryByLabelText('Passphrase')).toBeNull()
    expect(await screen.findByRole('button', { name: 'Lock now' })).toBeTruthy()
  })

  it('reloads the unlock screen when another tab changes the lock', async () => {
    const open = new Set()
    class FakeChannel {
      constructor(name) {
        this.name = name
        this.onmessage = null
        open.add(this)
      }
      postMessage(data) {
        for (const other of open) if (other !== this && other.name === this.name) other.onmessage?.({ data })
      }
      close() {
        open.delete(this)
      }
    }
    vi.stubGlobal('BroadcastChannel', FakeChannel)
    try {
      const handle = { kind: 'locked', locked: true, unlock: vi.fn() }
      const reload = vi.fn()
      render(<App openStore={async () => handle} reload={reload} />)
      await screen.findByLabelText('Passphrase')
      // The subscription is made in an effect after the screen renders.
      await waitFor(() => expect(open.size).toBe(1))
      const otherTab = new FakeChannel('rootbook-lock')
      otherTab.postMessage({ type: 'lock-change' })
      expect(reload).toHaveBeenCalledTimes(1)
      otherTab.close()
      cleanup()
      expect(open.size).toBe(0)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('asks for a new passphrase after a recovery-key unlock', async () => {
    const store = { ...createMemoryStoreAs('indexeddb'), encrypted: true, lockInfo: async () => ({ autoLockMinutes: 0, unlockedBy: 'recovery' }) }
    const handle = { kind: 'locked', locked: true, unlock: vi.fn(async () => store) }
    const { container } = render(<App openStore={async () => handle} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Use recovery key instead' }))
    fireEvent.change(screen.getByLabelText('Recovery key'), { target: { value: 'KEY' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    await screen.findByRole('treeitem', { name: 'Welcome' })
    expect(handle.unlock).toHaveBeenCalledWith('KEY', 'recovery')
    expect(container.querySelector('.rb-shell').getAttribute('data-lock-mode')).toBe('change')
  })

  it('offers no Lock now for a plain store', async () => {
    render(<App openStore={async () => createMemoryStoreAs('indexeddb')} />)
    await screen.findByRole('treeitem', { name: 'Welcome' })
    expect(screen.queryByRole('button', { name: 'Lock now' })).toBeNull()
  })

  it('shows the blocked message when another tab blocks the upgrade', async () => {
    const message = 'Rootbook is open in another tab with an older version. Close it and reload.'
    render(
      <App
        openStore={async () => {
          throw Object.assign(new Error(message), { code: 'DB_BLOCKED' })
        }}
       
      />
    )
    expect((await screen.findByRole('alert')).textContent).toBe(message)
  })
})
