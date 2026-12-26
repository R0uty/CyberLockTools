/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Shell from './Shell.jsx'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { NOTE_CHANNEL, sharedNoteChannel } from '../vault/noteChannel.js'
import { recordBackup } from '../backup/reminder.js'
import { fakeChannels } from '../test/fakeChannels.js'
import { getEditorView } from '../editor/editorTestUtils.js'

configure({ asyncUtilTimeout: 4000 })
// The page keeps one channel, opened by the first test here.
const channels = fakeChannels()
vi.stubGlobal('BroadcastChannel', channels.FakeChannel)
const otherTabChangedVaults = () => act(async () => { new channels.FakeChannel(NOTE_CHANNEL).postMessage({ type: 'vaults' }) })

let messages = []
const listen = (event) => messages.push(event.detail.message)
beforeEach(() => {
  window.localStorage?.clear?.()
  messages = []
  window.addEventListener('app-feedback', listen)
})
afterEach(() => {
  cleanup()
  window.removeEventListener('app-feedback', listen)
  vi.restoreAllMocks()
})

async function open() {
  const store = createMemoryStore()
  const first = await store.createVault({ name: 'Acme  Ltd', kind: 'personal' })
  await new Promise((resolve) => { setTimeout(resolve, 3) })
  const second = await store.createVault({ name: 'Other', kind: 'personal' })
  await store.putNote(createNote({ vaultId: first.id, path: 'Plan.md', body: 'x' }))
  await store.putNote(createNote({ vaultId: second.id, path: 'Rest.md', body: 'y' }))
  render(<Shell store={store} storageKind="indexeddb" />)
  fireEvent.click(await screen.findByRole('treeitem', { name: 'Plan' }))
  await screen.findByLabelText('Note text')
  const show = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Rename or delete vault' }))
    return screen.findByRole('dialog', { name: 'Rename or delete vault' })
  }
  return { store, first, second, show }
}

it('renames the open vault', async () => {
  const { store, show } = await open()
  const announce = vi.spyOn(sharedNoteChannel(), 'announceVaults')
  await show()
  expect(screen.getByRole('button', { name: 'Save name' }).disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Vault name'), { target: { value: ' Client A ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
  await screen.findByText('Renamed.')
  expect((await store.listVaults())[0].name).toBe('Client A')
  expect(screen.getByRole('option', { name: 'Client A' }).selected).toBe(true)
  expect(announce).toHaveBeenCalled()
  screen.getByLabelText('Type Client A to confirm')
})

it('deletes only once the name is typed, with text still being typed, and opens another vault', async () => {
  const { store, first, show } = await open()
  act(() => { getEditorView('Note text').dispatch({ changes: { from: 0, insert: 'late ' } }) })
  const dialog = await show()
  await screen.findByText(/It holds 1 note, 0 images and 0 notes in the trash.*no backup recorded/)
  const remove = within(dialog).getByRole('button', { name: 'Delete vault' })
  expect(remove.disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Type Acme Ltd to confirm'), { target: { value: 'acme' } })
  expect(remove.disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Type Acme Ltd to confirm'), { target: { value: 'Acme Ltd' } })
  fireEvent.click(remove)
  await screen.findByRole('treeitem', { name: 'Rest' })
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(() => new Promise((resolve) => { setTimeout(resolve, 900) }))
  expect((await store.listVaults()).map((v) => v.name)).toEqual(['Other'])
  expect(await store.listNotes(first.id)).toEqual([])
  expect(messages).toEqual(['Deleted the vault “Acme  Ltd”.'])
})

it('deleting the last vault leaves room for a new one', async () => {
  const { store, second, show } = await open()
  await store.deleteVault(second.id)
  await show()
  const field = screen.getByLabelText('Type Acme Ltd to confirm')
  fireEvent.change(field, { target: { value: 'Acme Ltd' } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Delete vault' }).disabled).toBe(false))
  fireEvent.submit(field.closest('form'))
  await screen.findByText('Create a vault to start writing notes')
  expect(screen.queryByRole('button', { name: 'Rename or delete vault' })).toBeNull()
})

it('says why a delete failed and keeps the vault', async () => {
  const { store, show } = await open()
  store.deleteVault = async () => { throw new Error('disk error') }
  await show()
  const field = screen.getByLabelText('Type Acme Ltd to confirm')
  fireEvent.change(field, { target: { value: 'Acme Ltd' } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Delete vault' }).disabled).toBe(false))
  fireEvent.submit(field.closest('form'))
  await screen.findByText('Could not delete: disk error')
  expect(screen.getByRole('treeitem', { name: 'Plan' })).toBeTruthy()
})

it('shows when the vault was last backed up', async () => {
  const { store, first, show } = await open()
  const at = Date.UTC(2026, 5, 15, 12)
  await recordBackup(store, first.id, at)
  await show()
  await screen.findByText(new RegExp(`Its last backup was on ${new Date(at).toLocaleDateString()}`))
})

it.each([
  ['Import…', /Import/],
  ['Trash', /Trash/],
  ['Back up vault', /Back up/],
  ['Rename or delete vault', /Rename or delete/],
])('closes the dialog of “%s” when another tab deletes the open vault', async (button, title) => {
  const { store, first } = await open()
  fireEvent.click(screen.getByRole('button', { name: button }))
  await screen.findByRole('dialog', { name: title })
  // A new name leaves it alone.
  await store.renameVault(first.id, 'Acme')
  await otherTabChangedVaults()
  await screen.findByRole('option', { name: 'Acme' })
  expect(screen.getByRole('dialog', { name: title })).toBeTruthy()
  await store.deleteVault(first.id)
  await otherTabChangedVaults()
  await screen.findByRole('treeitem', { name: 'Rest' })
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() => expect(messages).toEqual(['The vault “Acme” was deleted in another tab.']))
})
