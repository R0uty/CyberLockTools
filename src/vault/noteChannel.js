// Tells other tabs that a vault's notes changed, so they reload the list. Only the vault id
// travels: never a note's text, title or path.

export const NOTE_CHANNEL = 'rootbook-notes'
const MESSAGE = 'notes'

/** @returns {{ announce: (vaultId: string) => void, subscribe: (fn: (vaultId: string) => void) => () => void }} */
export function createNoteChannel() {
  const Channel = typeof globalThis.BroadcastChannel === 'function' ? globalThis.BroadcastChannel : null
  const listeners = new Set()
  let channel = null
  const open = () => {
    if (!channel && Channel) {
      channel = new Channel(NOTE_CHANNEL)
      channel.onmessage = (event) => {
        const data = event?.data
        if (data?.type !== MESSAGE || typeof data.vaultId !== 'string') return
        for (const listener of [...listeners]) listener(data.vaultId)
      }
    }
    return channel
  }
  return {
    announce(vaultId) {
      open()?.postMessage({ type: MESSAGE, vaultId })
    },
    subscribe(fn) {
      open()
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}

let shared = null
/** The page's one note channel. */
export function sharedNoteChannel() {
  shared ??= createNoteChannel()
  return shared
}
