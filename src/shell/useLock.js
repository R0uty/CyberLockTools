import { useEffect, useRef, useState } from 'react'
import { announceLockChange, notSavedMessage, onLockChange, onLockSettings, startAutoLock } from '../vault/lockSession.js'
import { showFeedback } from '../utils/feedback'
import { canEncrypt } from '../utils/browserCrypto.js'

const NOT_LOCKED = 'Could not save your changes, so Rootbook did not lock. Try again.'
const KEY_UNSAVED = 'Save your new recovery key first, so Rootbook did not lock.'

// Locking from this tab and following lock changes made in others. Every path that leaves the
// page first runs `settleSaves` (see useNoteSaves), then calls `reload`.
export function useLock({ store, initialLockMode = null, reload, settleSaves }) {
  const encrypted = Boolean(store.encrypted)
  // Only the IndexedDB store can be locked; the memory store has no lockInfo. Needs HTTPS too.
  const canLock = typeof store.lockInfo === 'function' && canEncrypt()
  // Which lock dialog is open: null, 'setup', 'manage', or 'change' (after a recovery-key
  // unlock, so the dialog opens at once and asks for a new passphrase).
  const [lockMode, setLockMode] = useState(canLock ? initialLockMode : null)
  // Bumped when this tab or another changes a lock setting, so the auto-lock timer restarts with it.
  const [lockInfoNonce, setLockInfoNonce] = useState(0)
  const lockingRef = useRef(false)
  // Shown on the Lock now button while saves settle; stays on until the reload on success.
  const [locking, setLocking] = useState(false)
  // True while the lock dialog shows a new recovery key not yet marked saved (the old key no
  // longer works): auto-lock pauses and Lock now refuses, so a reload cannot lose it.
  const [lockHeld, setLockHeld] = useState(false)
  const lockHeldRef = useRef(false)

  // Saves what was just typed, tells other tabs, then reloads into the unlock screen.
  // Lock now stays open when a save fails or takes too long, so no text is dropped;
  // auto-lock (`force`) locks after the bounded wait whatever happened.
  const lockNow = async ({ force = false } = {}) => {
    if (lockingRef.current) return
    if (lockHeldRef.current) {
      if (!force) showFeedback(KEY_UNSAVED, 'error')
      return
    }
    lockingRef.current = true
    setLocking(true)
    const saved = await settleSaves()
    if (saved !== true && !force) {
      lockingRef.current = false
      setLocking(false)
      showFeedback(saved?.unsaved ? notSavedMessage(saved.unsaved, 'lock') : NOT_LOCKED, 'error')
      return
    }
    announceLockChange()
    reload()
  }

  const reloadRef = useRef(reload)
  const lockNowRef = useRef(null)
  useEffect(() => {
    reloadRef.current = reload
    lockNowRef.current = lockNow
    lockHeldRef.current = lockHeld
  })

  // Another tab locked, or turned the lock on or off: reload so this tab never writes in the old
  // mode. Its own pending saves get the bounded wait first; it reloads whatever happened, and
  // never announces again (that would bounce between tabs).
  // While a new recovery key is unsaved the reload waits (pendingFollowRef) until it is released:
  // the old key no longer works, so reloading now would lose the only copy of the new one.
  const followRef = useRef(null)
  const followingRef = useRef(false)
  const pendingFollowRef = useRef(false)
  useEffect(() => {
    followRef.current = async () => {
      if (lockHeldRef.current) {
        pendingFollowRef.current = true
        return
      }
      if (followingRef.current) return
      followingRef.current = true
      lockingRef.current = true
      try {
        await settleSaves()
      } catch {
        // Reload anyway: the lock changed under this tab.
      }
      reloadRef.current()
    }
  })
  useEffect(() => onLockChange(() => followRef.current?.()), [])
  useEffect(() => {
    if (lockHeld || !pendingFollowRef.current) return
    pendingFollowRef.current = false
    followRef.current?.()
  }, [lockHeld])
  // Another tab changed the passphrase, recovery key or auto-lock time: the vault secret is the
  // same, so keep running and only restart the auto-lock timer with the stored time.
  useEffect(() => onLockSettings(() => setLockInfoNonce((n) => n + 1)), [])

  useEffect(() => {
    // Paused while a new recovery key is unsaved; a fresh timer starts once it is released.
    if (!encrypted || !canLock || lockHeld) return undefined
    let live = true
    let stop = () => {}
    store.lockInfo().then(
      (info) => {
        if (!live) return
        stop = startAutoLock({
          minutes: info?.autoLockMinutes ?? 0,
          onIdle: () => {
            if (!lockHeldRef.current) lockNowRef.current?.({ force: true })
          },
        })
      },
      () => {},
    )
    return () => {
      live = false
      stop()
    }
  }, [store, encrypted, canLock, lockInfoNonce, lockHeld])

  // For the lock dialog after it changed a lock setting in this tab.
  const lockInfoChanged = () => setLockInfoNonce((n) => n + 1)

  return { encrypted, canLock, lockMode, setLockMode, lockNow, locking, setLockHeld, lockInfoChanged }
}
