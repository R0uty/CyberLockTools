import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeChannels } from '../test/fakeChannels.js'
import { createNoteChannel, NOTE_CHANNEL } from './noteChannel.js'

afterEach(() => vi.unstubAllGlobals())

describe('createNoteChannel', () => {
  it('tells other tabs which vault changed, and nothing else', () => {
    const channels = fakeChannels()
    vi.stubGlobal('BroadcastChannel', channels.FakeChannel)
    const tabA = createNoteChannel()
    const tabB = createNoteChannel()
    const seenA = vi.fn()
    const seenB = vi.fn()
    tabA.subscribe(seenA)
    tabB.subscribe(seenB)
    tabA.announce('v1')
    expect(seenB).toHaveBeenCalledWith('v1')
    expect(seenA).not.toHaveBeenCalled()
    expect([...channels.open].map((c) => c.name)).toEqual([NOTE_CHANNEL, NOTE_CHANNEL])
  })

  it('sends only { type, vaultId }', () => {
    const channels = fakeChannels()
    vi.stubGlobal('BroadcastChannel', channels.FakeChannel)
    const tab = createNoteChannel()
    const spy = vi.spyOn(channels.FakeChannel.prototype, 'postMessage')
    tab.announce('v1')
    expect(spy).toHaveBeenCalledWith({ type: 'notes', vaultId: 'v1' })
  })

  it('tells other tabs that the list of vaults changed', () => {
    const channels = fakeChannels()
    vi.stubGlobal('BroadcastChannel', channels.FakeChannel)
    const [tabA, tabB] = [createNoteChannel(), createNoteChannel()]
    const [vaults, notes] = [vi.fn(), vi.fn()]
    const off = tabB.subscribeVaults(vaults)
    tabB.subscribe(notes)
    tabA.announceVaults()
    off()
    tabA.announceVaults()
    expect(vaults).toHaveBeenCalledTimes(1)
    expect(notes).not.toHaveBeenCalled()
  })

  it('ignores other messages and stops after unsubscribe', () => {
    const channels = fakeChannels()
    vi.stubGlobal('BroadcastChannel', channels.FakeChannel)
    const tabA = createNoteChannel()
    const tabB = createNoteChannel()
    const seen = vi.fn()
    const off = tabB.subscribe(seen)
    new channels.FakeChannel(NOTE_CHANNEL).postMessage({ type: 'other', vaultId: 'v1' })
    new channels.FakeChannel(NOTE_CHANNEL).postMessage({ type: 'notes' })
    off()
    tabA.announce('v1')
    expect(seen).not.toHaveBeenCalled()
  })

  it('does nothing without BroadcastChannel', () => {
    vi.stubGlobal('BroadcastChannel', undefined)
    const tab = createNoteChannel()
    expect(() => tab.announce('v1')).not.toThrow()
    expect(typeof tab.subscribe(() => {})).toBe('function')
  })
})
