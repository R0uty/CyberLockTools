/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import UnlockScreen from './UnlockScreen.jsx'

const coded = (code, message) => Object.assign(new Error(message), { code })

function fakeHandle({ passphrase = 'right horse battery staple', recovery = 'ABCD-EFGH' } = {}) {
  const store = { kind: 'indexeddb', encrypted: true }
  return {
    store,
    handle: {
      kind: 'locked',
      locked: true,
      unlock: vi.fn(async (text, method) => {
        if (method === 'recovery') {
          if (text !== recovery) throw coded('WRONG_RECOVERY', 'Wrong recovery key.')
        } else if (text !== passphrase) throw coded('WRONG_PASSPHRASE', 'Wrong passphrase.')
        return store
      }),
    },
  }
}

describe('UnlockScreen', () => {
  afterEach(cleanup)

  it('focuses the passphrase field, a password input', () => {
    const { handle } = fakeHandle()
    render(<UnlockScreen handle={handle} onUnlocked={vi.fn()} />)
    expect(screen.getByRole('heading', { name: 'Rootbook is locked' })).toBeTruthy()
    const field = screen.getByLabelText('Passphrase')
    expect(field.getAttribute('type')).toBe('password')
    expect(document.activeElement).toBe(field)
  })

  it('shows "Wrong passphrase." for a wrong passphrase', async () => {
    const { handle } = fakeHandle()
    const onUnlocked = vi.fn()
    render(<UnlockScreen handle={handle} onUnlocked={onUnlocked} />)
    fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'nope' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong passphrase.')
    expect(handle.unlock).toHaveBeenCalledWith('nope', 'passphrase')
    expect(onUnlocked).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Unlock' }).disabled).toBe(false)
  })

  it('calls onUnlocked with the store for the right passphrase', async () => {
    const { handle, store } = fakeHandle()
    const onUnlocked = vi.fn()
    render(<UnlockScreen handle={handle} onUnlocked={onUnlocked} />)
    fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'right horse battery staple' } })
    fireEvent.submit(screen.getByLabelText('Passphrase').closest('form'))
    await waitFor(() => expect(onUnlocked).toHaveBeenCalledWith(store))
    expect(screen.queryByDisplayValue('right horse battery staple')).toBeNull()
  })

  it('shows Unlocking… while the key is derived', async () => {
    let finish
    const handle = { kind: 'locked', locked: true, unlock: vi.fn(() => new Promise((resolve) => { finish = resolve })) }
    const onUnlocked = vi.fn()
    render(<UnlockScreen handle={handle} onUnlocked={onUnlocked} />)
    fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    const busy = await screen.findByRole('button', { name: 'Unlocking…' })
    expect(busy.disabled).toBe(true)
    finish({ kind: 'indexeddb' })
    await waitFor(() => expect(onUnlocked).toHaveBeenCalled())
  })

  it('unlocks with the recovery key in recovery mode', async () => {
    const { handle, store } = fakeHandle()
    const onUnlocked = vi.fn()
    render(<UnlockScreen handle={handle} onUnlocked={onUnlocked} />)
    fireEvent.click(screen.getByRole('button', { name: 'Use recovery key instead' }))
    const field = screen.getByLabelText('Recovery key')
    expect(field.getAttribute('type')).toBe('text')
    expect(field.getAttribute('autocomplete')).toBe('off')
    expect(field.getAttribute('spellcheck')).toBe('false')
    expect(document.activeElement).toBe(field)
    fireEvent.change(field, { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong recovery key.')
    fireEvent.change(field, { target: { value: 'ABCD-EFGH' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    await waitFor(() => expect(onUnlocked).toHaveBeenCalledWith(store))
    expect(handle.unlock).toHaveBeenLastCalledWith('ABCD-EFGH', 'recovery')
  })

  it('switches back to the passphrase and clears the field and error', async () => {
    const { handle } = fakeHandle()
    render(<UnlockScreen handle={handle} onUnlocked={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Use recovery key instead' }))
    fireEvent.change(screen.getByLabelText('Recovery key'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Use passphrase instead' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('Passphrase').value).toBe('')
  })
})
