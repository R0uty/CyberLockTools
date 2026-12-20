/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useLock } from './useLock.js'
import { fakeChannels } from '../test/fakeChannels.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const lockable = (extra = {}) => ({ encrypted: true, lockInfo: async () => ({ autoLockMinutes: 0 }), ...extra })

describe('useLock', () => {
  it('Lock now reloads once every save has settled', async () => {
    const reload = vi.fn()
    const settleSaves = vi.fn(async () => true)
    const { result } = renderHook(() => useLock({ store: lockable(), reload, settleSaves }))
    await act(() => result.current.lockNow())
    expect(settleSaves).toHaveBeenCalledOnce()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('Lock now stays open when a save fails, and can be tried again', async () => {
    const reload = vi.fn()
    const settleSaves = vi.fn(async () => false)
    const { result } = renderHook(() => useLock({ store: lockable(), reload, settleSaves }))
    await act(() => result.current.lockNow())
    expect(reload).not.toHaveBeenCalled()
    settleSaves.mockResolvedValue(true)
    await act(() => result.current.lockNow())
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reports locking while saves settle, and stops when a save fails', async () => {
    let finish
    const settleSaves = vi.fn(() => new Promise((resolve) => { finish = resolve }))
    const { result } = renderHook(() => useLock({ store: lockable(), reload: vi.fn(), settleSaves }))
    expect(result.current.locking).toBe(false)
    let pending
    act(() => { pending = result.current.lockNow() })
    expect(result.current.locking).toBe(true)
    await act(async () => { finish(false); await pending })
    expect(result.current.locking).toBe(false)
  })

  it('auto-lock (force) reloads even when a save failed', async () => {
    const reload = vi.fn()
    const { result } = renderHook(() => useLock({ store: lockable(), reload, settleSaves: async () => false }))
    await act(() => result.current.lockNow({ force: true }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('refuses to lock while a new recovery key is unsaved', async () => {
    const reload = vi.fn()
    const settleSaves = vi.fn(async () => true)
    const { result } = renderHook(() => useLock({ store: lockable(), reload, settleSaves }))
    act(() => result.current.setLockHeld(true))
    await act(() => result.current.lockNow())
    expect(settleSaves).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('a store without lockInfo cannot lock and opens no lock dialog', () => {
    const { result } = renderHook(() => useLock({ store: {}, initialLockMode: 'change', reload: vi.fn(), settleSaves: vi.fn() }))
    expect(result.current.canLock).toBe(false)
    expect(result.current.encrypted).toBe(false)
    expect(result.current.lockMode).toBe(null)
  })

  describe('when another tab locks', () => {
    function otherTab() {
      const channels = fakeChannels()
      vi.stubGlobal('BroadcastChannel', channels.FakeChannel)
      return new channels.FakeChannel('rootbook-lock')
    }

    it('settles its saves, then reloads', async () => {
      const tab = otherTab()
      const reload = vi.fn()
      const settleSaves = vi.fn(async () => true)
      renderHook(() => useLock({ store: lockable(), reload, settleSaves }))
      tab.postMessage({ type: 'lock-change' })
      await waitFor(() => expect(reload).toHaveBeenCalledOnce())
      expect(settleSaves).toHaveBeenCalledOnce()
      tab.close()
    })

    it('waits while a new recovery key is unsaved, then reloads once it is released', async () => {
      const tab = otherTab()
      const reload = vi.fn()
      const { result } = renderHook(() => useLock({ store: lockable(), reload, settleSaves: async () => true }))
      act(() => result.current.setLockHeld(true))
      tab.postMessage({ type: 'lock-change' })
      await new Promise((r) => setTimeout(r, 0))
      expect(reload).not.toHaveBeenCalled()
      act(() => result.current.setLockHeld(false))
      await waitFor(() => expect(reload).toHaveBeenCalledOnce())
      tab.close()
    })
  })
})
