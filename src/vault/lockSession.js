// The vault lock while the app runs: auto-lock on idle, telling other tabs, and a flag for old pages.

const ACTIVITY = ['pointerdown', 'keydown', 'focus']
const CHANNEL = 'rootbook-lock'
const LOCK_CHANGE = 'lock-change'
const ACTIVITY_MESSAGE = 'activity'
// Activity is shared with other tabs at most this often.
const SHARE_EVERY_MS = 10000

// One channel per tab, shared by lock-change and activity listeners. A channel never receives
// its own messages, so what this tab posts reaches only other tabs.
let channel = null
const lockListeners = new Set()
const activityListeners = new Set()

function channelClass() {
  return typeof globalThis.BroadcastChannel === 'function' ? globalThis.BroadcastChannel : null
}

function openChannel() {
  if (channel) return channel
  const Channel = channelClass()
  if (!Channel) return null
  channel = new Channel(CHANNEL)
  channel.onmessage = (event) => {
    const type = event?.data?.type
    const listeners = type === LOCK_CHANGE ? lockListeners : type === ACTIVITY_MESSAGE ? activityListeners : null
    if (listeners) for (const listener of [...listeners]) listener()
  }
  return channel
}

function releaseChannel() {
  if (channel && lockListeners.size === 0 && activityListeners.size === 0) {
    channel.close()
    channel = null
  }
}

function subscribe(listeners, callback) {
  if (!openChannel()) return () => {}
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
    releaseChannel()
  }
}

function post(message) {
  if (channel) {
    channel.postMessage(message)
    return
  }
  const Channel = channelClass()
  if (!Channel) return
  const once = new Channel(CHANNEL)
  once.postMessage(message)
  once.close()
}

/**
 * Calls `onIdle` once after `minutes` with no pointer, key or focus activity in any Rootbook tab,
 * so an idle background tab never locks the one in use. Elapsed time is read from `now()`, on an
 * interval and whenever the page becomes visible again, so a laptop that slept past the limit
 * locks as soon as it wakes. 0 minutes means never.
 *
 * @returns {() => void} stop
 */
export function startAutoLock({ minutes, onIdle, target = window, now = Date.now, checkEveryMs = 30000 } = {}) {
  if (!(minutes > 0)) return () => {}
  const limit = minutes * 60000
  const doc = target.document ?? target
  let last = now()
  let lastShared = -Infinity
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
    if (expired()) {
      fire()
      return
    }
    last = now()
    if (last - lastShared >= SHARE_EVERY_MS) {
      lastShared = last
      post({ type: ACTIVITY_MESSAGE })
    }
  }
  const onVisibility = () => {
    if (doc.visibilityState !== 'hidden') check()
  }

  // Capture, so focus on any element counts (it does not bubble).
  for (const type of ACTIVITY) target.addEventListener(type, onActivity, true)
  doc.addEventListener('visibilitychange', onVisibility)
  const unsubscribe = subscribe(activityListeners, () => {
    if (!stopped) last = now()
  })
  const timer = setInterval(check, checkEveryMs)

  function stop() {
    if (stopped) return
    stopped = true
    clearInterval(timer)
    for (const type of ACTIVITY) target.removeEventListener(type, onActivity, true)
    doc.removeEventListener('visibilitychange', onVisibility)
    unsubscribe()
  }
  return stop
}

/** Tells every other Rootbook tab that the lock changed (locked, turned on or off, rekeyed). */
export function announceLockChange() {
  post({ type: LOCK_CHANGE })
}

/** Calls back when another tab announces a lock change. Returns unsubscribe. */
export function onLockChange(callback) {
  return subscribe(lockListeners, callback)
}

// Set once the open store is encrypted, so pages outside the vault (Lab Notes) stop writing plain text.
let notesLocked = false

export function isNotesLocked() {
  return notesLocked
}

export function setNotesLocked(value) {
  notesLocked = Boolean(value)
}
