/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import LockDialog from './LockDialog.jsx'
import { createIndexedDbStore, openVaultStore } from './indexedDbStore.js'
import { createNote } from './note.js'
import * as lifecycle from './lockLifecycle.js'

vi.mock('./lockLifecycle.js', async (importOriginal) => {
  const original = await importOriginal()
  return { ...original, prepareLock: vi.fn(original.prepareLock) }
})

configure({ asyncUtilTimeout: 5000 })

const PW = 'correct horse battery staple'
const PW2 = 'another long passphrase here'
const ITER = 1000
const WARNING = 'If you lose both your passphrase and your recovery key, every note in this browser is gone for good. Rootbook cannot recover it.'
const noCases = () => []

async function plainStore() {
  const factory = new IDBFactory()
  const dbName = `d-${crypto.randomUUID()}`
  const store = await createIndexedDbStore({ dbName, indexedDB: factory })
  const vault = await store.createVault({ name: 'acme', kind: 'engagement' })
  await store.putNote(createNote({ vaultId: vault.id, path: 'alpha.md', body: 'alpha body' }))
  return { factory, dbName, store, vault }
}

async function lockedStore(method = 'passphrase') {
  const ctx = await plainStore()
  const prepared = await lifecycle.prepareLock(ctx.store, PW, { iterations: ITER, readCases: noCases })
  await prepared.commit()
  const handle = await openVaultStore({ dbName: ctx.dbName, indexedDB: ctx.factory })
  const store = await handle.unlock(method === 'recovery' ? prepared.recoveryKey : PW, method)
  return { ...ctx, store, recoveryKey: prepared.recoveryKey }
}

const reopen = ({ dbName, factory }) => openVaultStore({ dbName, indexedDB: factory })

// Flips the end of a sealed record's blob in `name` so it no longer opens.
async function damageFirst(db, name) {
  const all = await new Promise((resolve) => {
    const req = db.transaction(name, 'readonly').objectStore(name).getAll()
    req.onsuccess = () => resolve(req.result)
  })
  const rec = all[0]
  await new Promise((resolve) => {
    const tx = db.transaction(name, 'readwrite')
    tx.objectStore(name).put({ ...rec, blob: rec.blob.slice(0, -4) + (rec.blob.endsWith('AAAA') ? 'BBBB' : 'AAAA') })
    tx.oncomplete = resolve
  })
  return rec
}

function fill(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function listen() {
  const channel = new BroadcastChannel('rootbook-lock')
  const heard = vi.fn()
  channel.onmessage = (event) => heard(event.data)
  return { heard, close: () => channel.close() }
}

function renderDialog(props) {
  const all = { onClose: vi.fn(), onBackup: vi.fn(), reload: vi.fn(), iterations: ITER, readCases: noCases, ...props }
  render(<LockDialog {...all} />)
  return all
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  lifecycle.prepareLock.mockClear()
})

describe('LockDialog, setup', () => {
  it('shows the warning, the hint and Back up vault first', async () => {
    const { store } = await plainStore()
    const { onBackup } = renderDialog({ mode: 'setup', store })
    expect(screen.getByRole('dialog', { name: 'Lock notes with a passphrase' })).toBeTruthy()
    expect(screen.getByText(WARNING)).toBeTruthy()
    const hint = screen.getByText('Use four or more random words. Longer is stronger.')
    expect(screen.getByLabelText('Passphrase').getAttribute('aria-describedby')).toContain(hint.id)
    fireEvent.click(screen.getByRole('button', { name: 'Back up vault first' }))
    expect(onBackup).toHaveBeenCalledTimes(1)
  })

  it('hides Back up vault first without onBackup', async () => {
    const { store } = await plainStore()
    renderDialog({ mode: 'setup', store, onBackup: undefined })
    expect(screen.queryByRole('button', { name: 'Back up vault first' })).toBeNull()
  })

  it('shows "Passphrases do not match." and a short-passphrase error', async () => {
    const { store } = await plainStore()
    renderDialog({ mode: 'setup', store })
    fill('Passphrase', PW)
    fill('Repeat passphrase', PW + 'x')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Passphrases do not match.')
    fill('Passphrase', 'short')
    fill('Repeat passphrase', 'short')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Use at least 12 characters.'))
    expect(lifecycle.prepareLock).not.toHaveBeenCalled()
  })

  it('cannot turn on before the checkbox is ticked; then turns on, announces and reloads', async () => {
    const ctx = await plainStore()
    const tab = listen()
    try {
      const { reload } = renderDialog({ mode: 'setup', store: ctx.store })
      fill('Passphrase', PW)
      fill('Repeat passphrase', PW)
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
      const key = await screen.findByLabelText('Recovery key')
      expect(key.value).toMatch(/\S{8,}/)
      // The passphrase fields are gone once the key is shown.
      expect(screen.queryByLabelText('Passphrase')).toBeNull()
      const turnOn = screen.getByRole('button', { name: 'Turn on lock' })
      expect(turnOn.disabled).toBe(true)
      fireEvent.click(turnOn)
      expect(reload).not.toHaveBeenCalled()
      expect((await reopen(ctx)).kind).toBe('indexeddb')

      fireEvent.click(screen.getByLabelText('I have saved my recovery key somewhere safe'))
      expect(turnOn.disabled).toBe(false)
      fireEvent.click(turnOn)
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(tab.heard).toHaveBeenCalledWith({ type: 'lock-change' }))
      const handle = await reopen(ctx)
      expect(handle.locked).toBe(true)
      const byKey = await handle.unlock(key.value, 'recovery')
      expect((await byKey.listVaults()).map((v) => v.name)).toEqual(['acme'])
    } finally {
      tab.close()
    }
  })

  it('on DATA_CHANGED shows the message, keeps the same key, and turns on when retried', async () => {
    const ctx = await plainStore()
    const real = lifecycle.prepareLock.getMockImplementation()
    lifecycle.prepareLock.mockImplementationOnce(async (...args) => {
      const prepared = await real(...args)
      let first = true
      return {
        recoveryKey: prepared.recoveryKey,
        commit: () => {
          if (!first) return prepared.commit()
          first = false
          return prepared.commit({
            beforeWrite: () => ctx.store.putNote(createNote({ vaultId: ctx.vault.id, path: 'late.md', body: 'late edit' })),
          })
        },
      }
    })
    const { reload } = renderDialog({ mode: 'setup', store: ctx.store })
    fill('Passphrase', PW)
    fill('Repeat passphrase', PW)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    const key = (await screen.findByLabelText('Recovery key')).value
    fireEvent.click(screen.getByLabelText('I have saved my recovery key somewhere safe'))
    fireEvent.click(screen.getByRole('button', { name: 'Turn on lock' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Your notes changed while the lock was being set up. Try again.')
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Recovery key').value).toBe(key)
    fireEvent.click(screen.getByRole('button', { name: 'Turn on lock' }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(lifecycle.prepareLock).toHaveBeenCalledTimes(1)
    const unlocked = await (await reopen(ctx)).unlock(key, 'recovery')
    expect((await unlocked.listNotes(ctx.vault.id)).map((n) => n.body).sort()).toEqual(['alpha body', 'late edit'])
  })

  it('does not turn on while a save is unsettled, and keeps the key to retry', async () => {
    const ctx = await plainStore()
    const beforeChange = vi.fn(async () => false)
    const { reload } = renderDialog({ mode: 'setup', store: ctx.store, beforeChange })
    fill('Passphrase', PW)
    fill('Repeat passphrase', PW)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    const key = (await screen.findByLabelText('Recovery key')).value
    fireEvent.click(screen.getByLabelText('I have saved my recovery key somewhere safe'))
    fireEvent.click(screen.getByRole('button', { name: 'Turn on lock' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save your changes, so Rootbook did not turn on the lock. Try again.')
    expect(reload).not.toHaveBeenCalled()
    expect((await reopen(ctx)).kind).toBe('indexeddb')
    expect(screen.getByLabelText('Recovery key').value).toBe(key)
    beforeChange.mockResolvedValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Turn on lock' }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect((await reopen(ctx)).locked).toBe(true)
  })

  it('names the note that would not save when turning on is stopped', async () => {
    const ctx = await plainStore()
    const { reload } = renderDialog({ mode: 'setup', store: ctx.store, beforeChange: async () => ({ unsaved: ['F-03'] }) })
    fill('Passphrase', PW)
    fill('Repeat passphrase', PW)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByLabelText('Recovery key')
    fireEvent.click(screen.getByLabelText('I have saved my recovery key somewhere safe'))
    fireEvent.click(screen.getByRole('button', { name: 'Turn on lock' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save “F-03”, so Rootbook did not turn on the lock. Try again.')
    expect(reload).not.toHaveBeenCalled()
    expect((await reopen(ctx)).kind).toBe('indexeddb')
  })

  it('Copy writes the key to the clipboard and says Copied.', async () => {
    const { store } = await plainStore()
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    renderDialog({ mode: 'setup', store })
    fill('Passphrase', PW)
    fill('Repeat passphrase', PW)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    const key = await screen.findByLabelText('Recovery key')
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByText('Copied.')).toBeTruthy()
    expect(writeText).toHaveBeenCalledWith(key.value)
  })

  it('Copy without a clipboard selects the key', async () => {
    const { store } = await plainStore()
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined })
    renderDialog({ mode: 'setup', store })
    fill('Passphrase', PW)
    fill('Repeat passphrase', PW)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    const key = await screen.findByLabelText('Recovery key')
    const select = vi.spyOn(key, 'select')
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(select).toHaveBeenCalled())
    expect(screen.queryByText('Copied.')).toBeNull()
  })
})

describe('LockDialog, manage', () => {
  it('Turn off with the wrong passphrase shows "Wrong passphrase." and keeps the lock', async () => {
    const ctx = await lockedStore()
    const { reload } = renderDialog({ mode: 'manage', store: ctx.store })
    expect(screen.getByRole('dialog', { name: 'Lock settings' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    fill('Passphrase', PW2)
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong passphrase.')
    expect(screen.getByLabelText('Passphrase').value).toBe('')
    expect(reload).not.toHaveBeenCalled()
    expect((await reopen(ctx)).locked).toBe(true)
  })

  it('does not turn off while a save is unsettled', async () => {
    const ctx = await lockedStore()
    const { reload } = renderDialog({ mode: 'manage', store: ctx.store, beforeChange: async () => false })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    fill('Passphrase', PW)
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save your changes, so Rootbook did not turn off the lock. Try again.')
    expect(reload).not.toHaveBeenCalled()
    expect((await reopen(ctx)).locked).toBe(true)
  })

  it('names the notes that would not save when turning off is stopped', async () => {
    const ctx = await lockedStore()
    const { reload } = renderDialog({ mode: 'manage', store: ctx.store, beforeChange: async () => ({ unsaved: ['F-03', 'Plan'] }) })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    fill('Passphrase', PW)
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save “F-03” and “Plan”, so Rootbook did not turn off the lock. Try again.')
    expect(reload).not.toHaveBeenCalled()
    expect((await reopen(ctx)).locked).toBe(true)
  })

  it('Turn off with the right passphrase announces and reloads into a plain store', async () => {
    const ctx = await lockedStore()
    const tab = listen()
    try {
      const { reload } = renderDialog({ mode: 'manage', store: ctx.store })
      fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
      fill('Passphrase', PW)
      fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(tab.heard).toHaveBeenCalledWith({ type: 'lock-change' }))
      expect((await reopen(ctx)).kind).toBe('indexeddb')
    } finally {
      tab.close()
    }
  })

  it('Auto-lock change persists to lockInfo() and is announced', async () => {
    const ctx = await lockedStore()
    const tab = listen()
    try {
      const onLockInfoChange = vi.fn()
      renderDialog({ mode: 'manage', store: ctx.store, onLockInfoChange })
      const select = screen.getByLabelText('Auto-lock')
      await waitFor(() => expect(select.disabled).toBe(false))
      expect(select.value).toBe('15')
      fireEvent.change(select, { target: { value: '60' } })
      expect(await screen.findByText('Auto-lock set to 60 minutes.')).toBeTruthy()
      expect((await ctx.store.lockInfo()).autoLockMinutes).toBe(60)
      fireEvent.change(select, { target: { value: '0' } })
      expect(await screen.findByText('Auto-lock is off.')).toBeTruthy()
      expect((await ctx.store.lockInfo()).autoLockMinutes).toBe(0)
      expect(onLockInfoChange).toHaveBeenCalledTimes(2)
      await waitFor(() => expect(tab.heard.mock.calls).toEqual([[{ type: 'lock-settings' }], [{ type: 'lock-settings' }]]))
    } finally {
      tab.close()
    }
  })

  it('changes the passphrase and stays open', async () => {
    const ctx = await lockedStore()
    const { reload, onClose } = renderDialog({ mode: 'manage', store: ctx.store })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change passphrase' }).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Change passphrase' }))
    fill('Current passphrase', PW2)
    fill('New passphrase', PW2)
    fill('Repeat new passphrase', PW2)
    fireEvent.click(screen.getByRole('button', { name: 'Change passphrase' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong passphrase.')
    fill('Current passphrase', PW)
    fill('New passphrase', PW2)
    fill('Repeat new passphrase', PW2)
    fireEvent.click(screen.getByRole('button', { name: 'Change passphrase' }))
    expect(await screen.findByText('Passphrase changed.')).toBeTruthy()
    expect(screen.queryByLabelText('Current passphrase')).toBeNull()
    expect(reload).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    const handle = await reopen(ctx)
    await expect(handle.unlock(PW, 'passphrase')).rejects.toMatchObject({ message: 'Wrong passphrase.' })
    expect((await handle.unlock(PW2, 'passphrase')).encrypted).toBe(true)
  })

  it('cannot be dismissed with Escape or the backdrop until the new recovery key is saved', async () => {
    const ctx = await lockedStore()
    const tab = listen()
    try {
      const { onClose } = renderDialog({ mode: 'manage', store: ctx.store })
      await waitFor(() => expect(screen.getByRole('button', { name: 'New recovery key' }).disabled).toBe(false))
      fireEvent.click(screen.getByRole('button', { name: 'New recovery key' }))
      fill('Current passphrase', PW)
      fireEvent.click(screen.getByRole('button', { name: 'Make new recovery key' }))
      const key = await screen.findByLabelText('Recovery key')
      // Focus stays in the dialog when the key replaces the form, so Escape and Tab still reach it.
      const dialog = screen.getByRole('dialog', { name: 'Lock settings' })
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
      expect(tab.heard.mock.calls).toEqual([[{ type: 'lock-settings' }]])
      fireEvent.keyDown(dialog, { key: 'Escape' })
      fireEvent.mouseDown(dialog.parentElement)
      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByLabelText('Recovery key').value).toBe(key.value)
      fireEvent.click(screen.getByLabelText('I have saved my recovery key somewhere safe'))
      fireEvent.keyDown(dialog, { key: 'Escape' })
      expect(onClose).toHaveBeenCalledTimes(1)
    } finally {
      tab.close()
    }
  })

  it('brings focus back into the dialog when the busy step ends', async () => {
    const ctx = await lockedStore()
    renderDialog({ mode: 'manage', store: ctx.store })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change passphrase' }).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    fill('Passphrase', PW2)
    const dialog = screen.getByRole('dialog', { name: 'Lock settings' })
    // A browser drops focus to the body when the focused button is disabled while busy; jsdom
    // keeps it there, so report the body as focused from the click on.
    const realActive = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement').get
    let dropped = false
    const active = vi.spyOn(document, 'activeElement', 'get').mockImplementation(function () {
      return dropped ? document.body : realActive.call(this)
    })
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
      dropped = true
      focus.mockClear()
      expect((await screen.findByRole('alert')).textContent).toBe('Wrong passphrase.')
      await waitFor(() => expect(focus.mock.contexts.some((el) => dialog.contains(el))).toBe(true))
    } finally {
      active.mockRestore()
      focus.mockRestore()
    }
  })

  it('holds the lock while a new recovery key is made and shown unsaved', async () => {
    const ctx = await lockedStore()
    const onHoldLock = vi.fn()
    renderDialog({ mode: 'manage', store: ctx.store, onHoldLock })
    await waitFor(() => expect(screen.getByRole('button', { name: 'New recovery key' }).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'New recovery key' }))
    fill('Current passphrase', PW)
    expect(onHoldLock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Make new recovery key' }))
    await screen.findByLabelText('Recovery key')
    expect(onHoldLock.mock.calls).toEqual([[true]])
    fireEvent.click(screen.getByLabelText('I have saved my recovery key somewhere safe'))
    await waitFor(() => expect(onHoldLock.mock.calls).toEqual([[true], [false]]))
  })

  it('shows a new recovery key once; Done needs the checkbox', async () => {
    const ctx = await lockedStore()
    const { onClose } = renderDialog({ mode: 'manage', store: ctx.store })
    await waitFor(() => expect(screen.getByRole('button', { name: 'New recovery key' }).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'New recovery key' }))
    fill('Current passphrase', PW)
    fireEvent.click(screen.getByRole('button', { name: 'Make new recovery key' }))
    const key = (await screen.findByLabelText('Recovery key')).value
    expect(key).not.toBe(ctx.recoveryKey)
    const done = screen.getByRole('button', { name: 'Done' })
    expect(done.disabled).toBe(true)
    fireEvent.click(screen.getByLabelText('I have saved my recovery key somewhere safe'))
    fireEvent.click(done)
    expect(onClose).toHaveBeenCalledTimes(1)
    const handle = await reopen(ctx)
    await expect(handle.unlock(ctx.recoveryKey, 'recovery')).rejects.toMatchObject({ message: 'Wrong recovery key.' })
    expect((await handle.unlock(key, 'recovery')).encrypted).toBe(true)
  })

  it('after a recovery unlock asks for no current passphrase', async () => {
    const ctx = await lockedStore('recovery')
    renderDialog({ mode: 'manage', store: ctx.store })
    // Until lockInfo() says how the store was unlocked, the change buttons wait.
    expect(screen.getByRole('button', { name: 'Change passphrase' }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'New recovery key' }).disabled).toBe(true)
    await waitFor(() => expect(screen.getByLabelText('Auto-lock').disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Change passphrase' }))
    expect(screen.queryByLabelText('Current passphrase')).toBeNull()
  })
})

describe('LockDialog, change after a recovery unlock', () => {
  it('sets a new passphrase from two fields', async () => {
    const ctx = await lockedStore('recovery')
    const tab = listen()
    try {
      renderDialog({ mode: 'change', store: ctx.store })
      expect(screen.queryByLabelText('Current passphrase')).toBeNull()
      fill('New passphrase', PW2)
      fill('Repeat new passphrase', PW2 + 'x')
      fireEvent.click(screen.getByRole('button', { name: 'Set passphrase' }))
      expect((await screen.findByRole('alert')).textContent).toBe('Passphrases do not match.')
      fill('New passphrase', PW2)
      fill('Repeat new passphrase', PW2)
      fireEvent.click(screen.getByRole('button', { name: 'Set passphrase' }))
      expect(await screen.findByText('Passphrase changed.')).toBeTruthy()
      await waitFor(() => expect(tab.heard.mock.calls).toEqual([[{ type: 'lock-settings' }]]))
      expect((await (await reopen(ctx)).unlock(PW2, 'passphrase')).encrypted).toBe(true)
    } finally {
      tab.close()
    }
  })
})

describe('LockDialog, damaged records', () => {
  it('says nothing about damage when every record opens', async () => {
    const ctx = await lockedStore()
    renderDialog({ mode: 'manage', store: ctx.store })
    await waitFor(() => expect(screen.getByLabelText('Auto-lock').disabled).toBe(false))
    expect(screen.queryByText(/cannot be decrypted/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear damaged records' })).toBeNull()
  })

  it('turning off with a damaged note says to remove it first', async () => {
    const ctx = await lockedStore()
    await damageFirst(ctx.store._db, 'notes')
    const { reload } = renderDialog({ mode: 'manage', store: ctx.store })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    fill('Passphrase', PW)
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Some notes cannot be decrypted. Remove them in Lock settings, then turn the lock off.')
    expect(reload).not.toHaveBeenCalled()
  })

  it('removes a damaged note after confirming, then the lock turns off', async () => {
    const ctx = await lockedStore()
    await damageFirst(ctx.store._db, 'notes')
    const onRecordsRemoved = vi.fn()
    const { reload } = renderDialog({ mode: 'manage', store: ctx.store, onRecordsRemoved })
    expect(await screen.findByText('1 note cannot be decrypted.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear damaged records' }))
    expect(screen.getByText(/Rootbook cannot read it with this lock, so what it holds is already lost\./)).toBeTruthy()
    expect(screen.getByText(/This cannot be undone\./).textContent).not.toContain('Recovered notes')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Clear damaged records' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(await screen.findByText('Removed 1 note.')).toBeTruthy()
    expect(onRecordsRemoved).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/cannot be decrypted/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    fill('Passphrase', PW)
    fireEvent.click(screen.getByRole('button', { name: 'Turn off lock' }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect((await reopen(ctx)).kind).toBe('indexeddb')
  })

  it('a tab whose lock was replaced elsewhere says to reload instead of counting damage', async () => {
    const ctx = await lockedStore()
    const other = await (await reopen(ctx)).unlock(PW, 'passphrase')
    await lifecycle.disableLock(other, PW)
    const plain = await reopen(ctx)
    await (await lifecycle.prepareLock(plain, PW2, { iterations: ITER, readCases: noCases })).commit()
    renderDialog({ mode: 'manage', store: ctx.store })
    expect((await screen.findByRole('alert')).textContent).toBe('The vault lock was changed in another tab. Reload to continue.')
    expect(screen.queryByText(/cannot be decrypted/)).toBeNull()
  })

  it('a damaged vault name with readable notes becomes "Recovered notes"', async () => {
    const ctx = await lockedStore()
    await damageFirst(ctx.store._db, 'vaults')
    renderDialog({ mode: 'manage', store: ctx.store })
    expect(await screen.findByText('1 vault cannot be decrypted.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear damaged records' }))
    expect(screen.getByText(/This cannot be undone\./).textContent).toContain('renamed “Recovered notes”')
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(await screen.findByText('Renamed 1 vault to “Recovered notes”.')).toBeTruthy()
    expect((await ctx.store.listVaults()).map((v) => v.name)).toEqual(['Recovered notes'])
  })
})
