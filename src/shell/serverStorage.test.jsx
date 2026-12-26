/* @vitest-environment jsdom */
// Notes kept on the home server, with a stand-in for it. deploy/notes.test.js has the real one.
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from '../App.jsx'
import Shell from './Shell.jsx'
import NotePane from './NotePane.jsx'
import NotesPlace from './NotesPlace.jsx'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { WELCOME_BROWSER, WELCOME_SERVER } from '../vault/welcome.js'
import { notesPlace, serverKey, setNotesPlace } from '../vault/storagePlace.js'

configure({ asyncUtilTimeout: 5000 })

// jsdom has no layout, which the editor measures.
Range.prototype.getClientRects = () => []
Range.prototype.getBoundingClientRect = () => new DOMRect()

const away = (code = 'OFFLINE') => Object.assign(new Error('the home server cannot be reached.'), { code })

// A memory store that can go away, as the server can.
function fakeServer() {
  const memory = createMemoryStore()
  const listeners = new Set()
  let problem = null
  const set = (next) => {
    problem = next
    const status = { OFFLINE: 'offline', SIGNED_OUT: 'signed-out' }[next] ?? 'ok'
    for (const fn of [...listeners]) fn(status)
  }
  const store = {
    ...memory,
    kind: 'server',
    signIn: vi.fn(async (password) => {
      if (password !== 'right password') throw Object.assign(new Error('Wrong password.'), { code: 'WRONG_PASSWORD' })
      serverKey.write('key')
      set(null)
    }),
    signOut: vi.fn(async () => serverKey.clear()),
    onStatus(fn) {
      listeners.add(fn)
      fn('ok')
      return () => listeners.delete(fn)
    },
    watch: vi.fn((handlers) => {
      store.handlers = handlers
      return () => {}
    }),
  }
  for (const name of ['putNote', 'listNotes', 'listVaults', 'getNote']) {
    store[name] = async (...args) => {
      if (problem) throw away(problem)
      return memory[name](...args)
    }
  }
  return Object.assign(store, { memory, set })
}

const announce = () => {
  const meta = document.createElement('meta')
  meta.setAttribute('name', 'rootbook-server')
  meta.setAttribute('content', 'notes')
  document.head.append(meta)
}

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  cleanup()
  document.querySelector('meta[name="rootbook-server"]')?.remove()
  vi.useRealTimers()
})

const signIn = (scope, password) => {
  fireEvent.change(scope.getByLabelText('Password'), { target: { value: password } })
  fireEvent.click(scope.getByRole('button', { name: 'Sign in' }))
}

describe('signing in', () => {
  it('comes first, says when the password is wrong, and then opens the notes', async () => {
    const server = fakeServer()
    await server.memory.createVault({ name: 'From the server', kind: 'personal' })
    render(<App openStore={() => server} />)
    await screen.findByRole('heading', { name: 'Sign in to your home server' })
    signIn(screen, 'wrong password')
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong password.')
    signIn(screen, 'right password')
    await screen.findByRole('option', { name: 'From the server' })
    screen.getByText(/kept on your home server, unencrypted/)
    expect(await server.listVaults()).toHaveLength(1)
  })

  it('can be skipped for the notes in this browser', async () => {
    const reload = vi.fn()
    setNotesPlace('server')
    render(<App openStore={fakeServer} reload={reload} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Use the notes in this browser' }))
    expect(notesPlace()).toBe('browser')
    expect(reload).toHaveBeenCalled()
  })

  it('is asked for over the page when the session ends', async () => {
    const server = fakeServer()
    await server.memory.createVault({ name: 'acme', kind: 'personal' })
    render(<Shell store={server} storageKind="server" />)
    await screen.findByRole('option', { name: 'acme' })
    act(() => server.set('SIGNED_OUT'))
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to your home server' })
    signIn(within(dialog), 'right password')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    screen.getByRole('option', { name: 'acme' })
  })
})

describe('the choice', () => {
  const props = () => ({ settleSaves: vi.fn(async () => true), reload: vi.fn(), onError: vi.fn() })

  it('shows only where a server keeps notes', async () => {
    const store = createMemoryStore()
    const vault = await store.createVault({ name: 'acme', kind: 'personal' })
    const { container, unmount } = render(<NotesPlace store={store} vault={vault} {...props()} />)
    expect(container.innerHTML).toBe('')
    unmount()
    announce()
    render(<NotesPlace store={store} vault={vault} {...props()} />)
    screen.getByLabelText('Notes are kept in')
  })

  it('changes only once everything is saved', async () => {
    announce()
    const given = props()
    given.settleSaves.mockResolvedValueOnce({ unsaved: ['a'] })
    render(<NotesPlace store={createMemoryStore()} vault={null} {...given} />)
    const choice = screen.getByLabelText('Notes are kept in')
    fireEvent.change(choice, { target: { value: 'server' } })
    await waitFor(() => expect(given.onError).toHaveBeenLastCalledWith(expect.stringContaining('not saved yet')))
    expect([notesPlace(), given.reload.mock.calls.length]).toEqual(['browser', 0])
    fireEvent.change(choice, { target: { value: 'server' } })
    await waitFor(() => expect(given.reload).toHaveBeenCalled())
    expect(notesPlace()).toBe('server')
  })

  it('copies the open vault, images included, and leaves the original', async () => {
    announce()
    const store = createMemoryStore()
    const vault = await store.createVault({ name: 'acme', kind: 'engagement' })
    const name = 'img-00000000000040008000000000000000.png'
    const data = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
    await store.putImage({ vaultId: vault.id, name, type: 'image/png', data })
    await store.putNote(createNote({ vaultId: vault.id, path: 'a/b.md', body: `![x](attachments/${name})` }))
    await store.putNote(createNote({ vaultId: vault.id, path: 'Welcome.md', body: WELCOME_BROWSER }))
    const server = fakeServer()
    await server.memory.createVault({ name: 'acme', kind: 'personal' })
    render(<NotesPlace store={store} vault={vault} {...props()} openServer={() => server} />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy this vault to the server' }))
    signIn(within(await screen.findByRole('dialog')), 'right password')
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }))
    await screen.findByText(/^Copied 2 notes and 1 image to the server/)
    const copy = (await server.listVaults()).find((item) => item.name === 'acme (copy)')
    expect(await server.listNotes(copy.id)).toMatchObject([{ path: 'a/b.md' }, { path: 'Welcome.md', body: WELCOME_SERVER }])
    expect(await server.listImageNames(copy.id)).toHaveLength(1)
    expect(await store.listNotes(vault.id)).toHaveLength(2)
  })
})

describe('while the server is away', () => {
  it('keeps the text, warns before the page closes, and saves when it is back', async () => {
    const server = fakeServer()
    const vault = await server.memory.createVault({ name: 'acme', kind: 'personal' })
    const note = await server.memory.putNote(createNote({ vaultId: vault.id, path: 'a.md', body: 'one' }))
    const apiRef = { current: null }
    render(<NotePane note={note} store={server} onSave={(next) => server.putNote(next)} editorApiRef={apiRef} autosaveMs={5} retryMs={20} />)
    await waitFor(() => expect(apiRef.current).toBeTruthy())
    const leaves = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    expect(leaves()).toBe(true)
    server.set('OFFLINE')
    act(() => { apiRef.current.insertText('typed ') })
    await screen.findByText(/^Not saved/)
    expect(leaves()).toBe(false)
    server.set(null)
    await waitFor(async () => expect((await server.memory.getNote(note.id)).body).toContain('typed'))
    await waitFor(() => expect(leaves()).toBe(true))
  })

  it('sends the text of a closed note again, one save at a time', async () => {
    const server = fakeServer()
    const vault = await server.memory.createVault({ name: 'acme', kind: 'personal' })
    for (const path of ['First.md', 'Second.md']) await server.memory.putNote(createNote({ vaultId: vault.id, path }))
    let hanging = null
    let most = 0
    let now = 0
    const { putNote } = server
    server.putNote = async (...args) => {
      if (!hanging) return putNote(...args)
      now += 1
      most = Math.max(most, now)
      await hanging
      now -= 1
      return putNote(...args)
    }
    render(<Shell store={server} storageKind="server" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'First' }))
    await screen.findByLabelText('Note text')
    server.set('OFFLINE')
    const { EditorView } = await import('@codemirror/view')
    const view = EditorView.findFromDOM(document.querySelector('.cm-editor'))
    act(() => view.dispatch({ changes: { from: 0, insert: 'typed' } }))
    fireEvent.click(screen.getByRole('treeitem', { name: 'Second' }))
    await screen.findByRole('heading', { name: 'Second' }).catch(() => {})
    await act(() => new Promise((resolve) => { setTimeout(resolve, 300) }))
    let release
    hanging = new Promise((resolve) => { release = resolve })
    server.set(null)
    await act(() => new Promise((resolve) => { setTimeout(resolve, 7000) }))
    expect(most).toBe(1)
    hanging = null
    release()
    await waitFor(async () => {
      const notes = await server.memory.listNotes(vault.id)
      expect(notes.map((note) => note.body)).toEqual(['typed', ''])
    })
  }, 20000)

  it('keeps showing the notes it has, and reads them again when another device changes them', async () => {
    const server = fakeServer()
    const vault = await server.memory.createVault({ name: 'acme', kind: 'personal' })
    await server.memory.putNote(createNote({ vaultId: vault.id, path: 'First.md' }))
    render(<Shell store={server} storageKind="server" />)
    await screen.findByText('First')
    act(() => server.set('OFFLINE'))
    await act(async () => {
      server.handlers.onVault(vault.id)
      server.handlers.onVaults()
    })
    screen.getByText('First')
    screen.getByText(/The home server cannot be reached/)
    await server.memory.putNote(createNote({ vaultId: vault.id, path: 'Second.md' }))
    act(() => server.set(null))
    await act(async () => server.handlers.onVault(vault.id))
    await screen.findByText('Second')
    act(() => server.handlers.onInfo({ backupFailed: true }))
    screen.getByText(/The last copy failed/)
  })
})
