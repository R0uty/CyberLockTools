import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announceLockChange, isNotesLocked, onLockChange, setNotesLocked, startAutoLock } from './lockSession.js'

// An in-memory BroadcastChannel, so tests never reach other test workers.
function fakeChannels() {
  const open = new Set()
  class FakeChannel {
    constructor(name) {
      this.name = name
      this.onmessage = null
      open.add(this)
    }
    postMessage(data) {
      for (const other of open) {
        if (other !== this && other.name === this.name) other.onmessage?.({ data })
      }
    }
    close() {
      open.delete(this)
    }
  }
  return { FakeChannel, open }
}

describe('startAutoLock', () => {
  let target
  beforeEach(() => {
    vi.useFakeTimers()
    target = new EventTarget()
  })
  afterEach(() => vi.useRealTimers())

  it('calls onIdle once after the given minutes without activity', () => {
    const onIdle = vi.fn()
    const stop = startAutoLock({ minutes: 5, onIdle, target, checkEveryMs: 1000 })
    vi.advanceTimersByTime(5 * 60000 - 1000)
    expect(onIdle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(onIdle).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(10 * 60000)
    expect(onIdle).toHaveBeenCalledTimes(1)
    stop()
  })

  it('does not call onIdle when a keydown happens in between', () => {
    const onIdle = vi.fn()
    const stop = startAutoLock({ minutes: 5, onIdle, target, checkEveryMs: 1000 })
    vi.advanceTimersByTime(4 * 60000)
    target.dispatchEvent(new Event('keydown'))
    vi.advanceTimersByTime(4 * 60000)
    expect(onIdle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60000)
    expect(onIdle).toHaveBeenCalledTimes(1)
    stop()
  })

  it('treats pointerdown and focus as activity', () => {
    const onIdle = vi.fn()
    const stop = startAutoLock({ minutes: 1, onIdle, target, checkEveryMs: 1000 })
    vi.advanceTimersByTime(50000)
    target.dispatchEvent(new Event('pointerdown'))
    vi.advanceTimersByTime(50000)
    target.dispatchEvent(new Event('focus'))
    vi.advanceTimersByTime(50000)
    expect(onIdle).not.toHaveBeenCalled()
    stop()
  })

  it('never calls onIdle when minutes is 0', () => {
    const onIdle = vi.fn()
    const add = vi.spyOn(target, 'addEventListener')
    const stop = startAutoLock({ minutes: 0, onIdle, target, checkEveryMs: 1000 })
    vi.advanceTimersByTime(24 * 60 * 60000)
    expect(onIdle).not.toHaveBeenCalled()
    expect(add).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    stop()
  })

  it('stops listening once stopped', () => {
    const onIdle = vi.fn()
    const stop = startAutoLock({ minutes: 1, onIdle, target, checkEveryMs: 1000 })
    stop()
    vi.advanceTimersByTime(5 * 60000)
    expect(onIdle).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('locks at once when the page becomes visible after a long sleep', () => {
    // The clock jumps while timers did not run, as on a laptop waking up.
    let clock = 0
    const onIdle = vi.fn()
    const stop = startAutoLock({ minutes: 15, onIdle, target, now: () => clock, checkEveryMs: 30000 })
    clock = 60 * 60000
    target.dispatchEvent(new Event('visibilitychange'))
    expect(onIdle).toHaveBeenCalledTimes(1)
    stop()
  })

  it('locks instead of resetting when the first activity after a sleep arrives', () => {
    let clock = 0
    const onIdle = vi.fn()
    const stop = startAutoLock({ minutes: 15, onIdle, target, now: () => clock, checkEveryMs: 30000 })
    clock = 20 * 60000
    target.dispatchEvent(new Event('focus'))
    expect(onIdle).toHaveBeenCalledTimes(1)
    stop()
  })
})

describe('lock change channel', () => {
  let channels
  beforeEach(() => {
    channels = fakeChannels()
    vi.stubGlobal('BroadcastChannel', channels.FakeChannel)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('tells other tabs, not this one', () => {
    const mine = vi.fn()
    const unsubscribe = onLockChange(mine)
    const otherTab = new channels.FakeChannel('rootbook-lock')
    const other = vi.fn()
    otherTab.onmessage = other
    announceLockChange()
    expect(other).toHaveBeenCalledTimes(1)
    expect(mine).not.toHaveBeenCalled()
    unsubscribe()
    otherTab.close()
  })

  it('calls back when another tab announces, until unsubscribed', () => {
    const callback = vi.fn()
    const unsubscribe = onLockChange(callback)
    const otherTab = new channels.FakeChannel('rootbook-lock')
    otherTab.postMessage({ type: 'lock-change' })
    expect(callback).toHaveBeenCalledTimes(1)
    unsubscribe()
    otherTab.postMessage({ type: 'lock-change' })
    expect(callback).toHaveBeenCalledTimes(1)
    otherTab.close()
    expect(channels.open.size).toBe(0)
  })

  it('announces without leaving a channel open', () => {
    const otherTab = new channels.FakeChannel('rootbook-lock')
    const other = vi.fn()
    otherTab.onmessage = other
    announceLockChange()
    expect(other).toHaveBeenCalledTimes(1)
    otherTab.close()
    expect(channels.open.size).toBe(0)
  })

  it('does nothing without BroadcastChannel', () => {
    vi.stubGlobal('BroadcastChannel', undefined)
    const unsubscribe = onLockChange(vi.fn())
    expect(() => announceLockChange()).not.toThrow()
    expect(() => unsubscribe()).not.toThrow()
  })
})

describe('notes locked flag', () => {
  it('reads back what was set', () => {
    expect(isNotesLocked()).toBe(false)
    setNotesLocked(true)
    expect(isNotesLocked()).toBe(true)
    setNotesLocked(false)
    expect(isNotesLocked()).toBe(false)
  })
})
