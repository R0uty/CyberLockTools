// The vault lock while the app runs: auto-lock on idle, telling other tabs, and a flag for old pages.

const ACTIVITY = ['pointerdown', 'keydown', 'focus']
const CHANNEL = 'rootbook-lock'
const MESSAGE = 'lock-change'

/**
 * Calls `onIdle` once after `minutes` with no pointer, key or focus activity. Elapsed time is
 * read from `now()`, on an interval and whenever the page becomes visible again, so a laptop
 * that slept past the limit locks as soon as it wakes. 0 minutes means never.
 *
 * @returns {() => void} stop
 */
export function startAutoLock({ minutes, onIdle, target = window, now = Date.now, checkEveryMs = 30000 } = {}) {
  if (!(minutes > 0)) return () => {}
  const limit = minutes * 60000
  const doc = target.document ?? target
  let last = now()
  let stopped = false

  const expired = () => now() - last >= limit
  const fire = () => {
    stop()
    onIdle()
  }
  const check = () => {
    if (!stopped && expired()) fire()
  }
  // The first event after a long sleep (often focus) must lock, not reset the clock.
  const onActivity = () => {
    if (stopped) return
    if (expired()) fire()
    else last = now()
  }
  const onVisibility = () => {
    if (doc.visibilityState !== 'hidden') check()
  }

  // Capture, so focus on any element counts (it does not bubble).
  for (const type of ACTIVITY) target.addEventListener(type, onActivity, true)
  doc.addEventListener('visibilitychange', onVisibility)
  const timer = setInterval(check, checkEveryMs)

  function stop() {
    if (stopped) return
    stopped = true
    clearInterval(timer)
    for (const type of ACTIVITY) target.removeEventListener(type, onActivity, true)
    doc.removeEventListener('visibilitychange', onVisibility)
  }
  return stop
}

// One channel per tab for listening; a channel never receives its own messages, so this tab's
// announcements reach only other tabs.
let channel = null
const listeners = new Set()

function channelClass() {
  return typeof globalThis.BroadcastChannel === 'function' ? globalThis.BroadcastChannel : null
}

/** Tells every other Rootbook tab that the lock changed (locked, turned on or off, rekeyed). */
export function announceLockChange() {
  if (channel) {
    channel.postMessage({ type: MESSAGE })
    return
  }
  const Channel = channelClass()
  if (!Channel) return
  const once = new Channel(CHANNEL)
  once.postMessage({ type: MESSAGE })
  once.close()
}

/** Calls back when another tab announces a lock change. Returns unsubscribe. */
export function onLockChange(callback) {
  const Channel = channelClass()
  if (!Channel) return () => {}
  if (!channel) {
    channel = new Channel(CHANNEL)
    channel.onmessage = (event) => {
      if (event?.data?.type !== MESSAGE) return
      for (const listener of [...listeners]) listener()
    }
  }
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
    if (listeners.size === 0 && channel) {
      channel.close()
      channel = null
    }
  }
}

// Set once the open store is encrypted, so pages outside the vault (Lab Notes) stop writing plain text.
let notesLocked = false

export function isNotesLocked() {
  return notesLocked
}

export function setNotesLocked(value) {
  notesLocked = Boolean(value)
}
