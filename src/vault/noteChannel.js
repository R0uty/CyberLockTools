// Tells other tabs that a vault's notes changed, or that the list of vaults did (one was added,
// renamed or deleted), so they reload it. Only the vault id travels: never a note's text, title or path.

export const NOTE_CHANNEL = 'rootbook-notes'
const MESSAGE = 'notes'
const VAULTS_MESSAGE = 'vaults'

/** @returns {{ announce: (vaultId: string) => void, subscribe: (fn: (vaultId: string) => void) => () => void,
 *   receive: (vaultId: string) => void, announceVaults: () => void, subscribeVaults: (fn: () => void) => () => void }} */
export function createNoteChannel() {
  const Channel = typeof globalThis.BroadcastChannel === 'function' ? globalThis.BroadcastChannel : null
  const listeners = new Set()
  const vaultListeners = new Set()
  let channel = null
  const open = () => {
    if (!channel && Channel) {
      channel = new Channel(NOTE_CHANNEL)
      channel.onmessage = (event) => {
        const data = event?.data
        if (data?.type === VAULTS_MESSAGE) for (const listener of [...vaultListeners]) listener()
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
    /** Another device changed the vault: tells this tab only. Each tab watches the server itself. */
    receive(vaultId) {
      for (const listener of [...listeners]) listener(vaultId)
    },
    announceVaults() {
      open()?.postMessage({ type: VAULTS_MESSAGE })
    },
    subscribeVaults(fn) {
      open()
      vaultListeners.add(fn)
      return () => vaultListeners.delete(fn)
    },
  }
}

let shared = null
/** The page's one note channel. */
export function sharedNoteChannel() {
  shared ??= createNoteChannel()
  return shared
}
